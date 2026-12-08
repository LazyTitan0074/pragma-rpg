import { buildPrompt, validateCampaign, maturityLabel } from "../../lib/prompt";
import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall, extractJson } from "../../lib/aiWaterfall";

// Cascade tier 1 (Gemini, only for 13+/16+). For adult content (18+/21+)
// Gemini e omis; continuarea: Groq → Mistral → Ollama local,
// handled transparently by lib/aiWaterfall.js.
// Order is measured, not guessed (benchmark 2026-08-24).
// lite models deliver valid JSON in ~4-6s; gemini-3.7-flash burned a full 30s timeout
// and stays last resort, after flash-latest.
const CANDIDATE_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-flash-latest",
  "gemini-3.7-flash",
];

const RATE_LIMIT_PER_MINUTE = 5;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "generate", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many generation requests. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  const { character, variant, length, maturity, npcMode, protagonist, worldBible } = req.body || {};
  if (!character) {
    return res.status(400).json({ error: "Missing character (character JSON)." });
  }

  const prompt = buildPrompt(character, variant, length, maturity, {
    npcMode: Boolean(npcMode),
    protagonist: protagonist && typeof protagonist === "object" ? protagonist : null,
    worldBible: worldBible && typeof worldBible === "object" ? worldBible : undefined,
  });

  console.log("=== GENERARE CAMPANIE NOUA ===");
  // No character name in logs: only config params.
  console.log("Varianta:", variant, "| Lungime:", length, "| Maturitate:", maturityLabel(maturity), "| Mod NPC:", npcMode ? "da" : "nu");
  console.log("===============================");

  // Campaniile lungi produc JSON peste plafonul de 4096 tokeni al lui Groq
  // (measured live 23 aug: Groq attempt always fails and only wastes time) —
  // for "long" the provider with large ceiling (Mistral, 8192) tries first.
  const preferProvider = length === "lunga" ? "mistral" : undefined;
  if (preferProvider) console.log("Long length -> cascade with", preferProvider, "first");

  // Without Gemini key configured the request does NOT die with 500: cascade
  // automatically proceeds to next tiers (Groq / local Ollama).
  const result = await runAiWaterfall({
    logRoute: "generate",
    label: "Generare",
    turns: [{ role: "user", text: prompt }],
    jsonMode: true,
    maxTokens: 8192,
    temperature: 0.7,
    // Total ceiling: legitimate long campaigns may take time, but chain hanging is cut.
    maxAttemptMs: 120000,
    budgetMs: 280000,
    geminiModels: CANDIDATE_MODELS,
    maturity,
    preferProvider,
    processText(raw) {
      const campaign = validateCampaign(JSON.parse(extractJson(raw)));
      // Fix: central character must not also appear in secondary NPC list
      // otherwise DM gets the sheet twice with divergent instructions.
      if (npcMode && (campaign.npcs as any[] | undefined)?.length && character?.name) {
        const central = String(character.name).trim().toLowerCase();
        campaign.npcs = (campaign.npcs as any[]).filter(
          (n) => String(n?.name || "").trim().toLowerCase() !== central
        );
      }
      // Displayed rating respects the user's choice from the visual selector.
      campaign.maturity_rating = maturityLabel(maturity);
      return campaign;
    },
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Nu s-a putut genera campania cu niciun furnizor disponibil. Ultimele erori: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  return res.status(200).json({ campaign: result.value, usedModel: result.provider });
}
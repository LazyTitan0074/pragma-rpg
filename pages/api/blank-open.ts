import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall } from "../../lib/aiWaterfall";
import { buildBlankOpenerSystemText } from "../../lib/prompt";

// BLANK / ZERO-LORE — mesaj de deschidere 2-4 propoziții din DOAR fișă.
// Fără /api/generate, fără biblie, fără DB. Text simplu, fără JSON.
// Maturitatea e folosită DOAR pentru rutarea cascadei (whitelist Gemini).
const CANDIDATE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
];

const RATE_LIMIT_PER_MINUTE = 20;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "blank-open", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many openings. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  const { character, maturity } = req.body || {};
  if (!character || typeof character !== "object") {
    return res.status(400).json({ error: "Missing character sheet." });
  }

  const systemText = buildBlankOpenerSystemText({ character });

  const result = await runAiWaterfall({
    logRoute: "blank-open",
    label: "BlankOpener",
    systemText,
    turns: [{ role: "user", text: "Place me into the scene." }],
    jsonMode: false,
    maxTokens: 300,
    temperature: 0.85,
    maxAttemptMs: 45000,
    budgetMs: 170000,
    geminiModels: CANDIDATE_MODELS,
    maturity,
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Nu s-a putut genera deschiderea. Ultimele erori: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  return res.status(200).json({ reply: result.value, model: result.provider });
}

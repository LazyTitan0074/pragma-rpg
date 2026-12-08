import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall } from "../../lib/aiWaterfall";
import { buildGameMasterSystemText } from "../../lib/prompt";

// Cascade tier 1 (Gemini, only for 13+/16+). For adult content (18+/21+)
// Gemini e omis; continuarea: Groq → Mistral → Ollama local,
// handled transparently by lib/aiWaterfall.js.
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

  const rl = await checkRateLimitDb(req, "play", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many messages sent to Game Master. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  const { character, campaign, messages, summary, bible, maturity, npcMode, protagonist, worldBible, chapters } = req.body || {};
  if (!campaign) {
    return res.status(400).json({ error: "Missing campaign / generated setting." });
  }

  const systemInstruction = buildGameMasterSystemText({
    campaign,
    character,
    protagonist: protagonist && typeof protagonist === "object" ? protagonist : null,
    npcMode: Boolean(npcMode),
    summary,
    bible: bible && typeof bible === "object" ? bible : null,
    maturity,
    worldBible: worldBible && typeof worldBible === "object" ? worldBible : undefined,
    chapters: Array.isArray(chapters) ? chapters : undefined,
  });

  const isSandbox = campaign.mode === "sandbox" || (campaign.locations && campaign.locations.length > 0);

  // Conversation history; no messages -> story opening reply.
  // BLANK: not normally reached here (opening comes from /api/blank-open),
  // but keep a fallback without missions/lore.
  const isBlank =
    (campaign as any)?.blank === true || (campaign as any)?.mode === "blank";
  const turns =
    Array.isArray(messages) && messages.length > 0
      ? messages.map((m) => ({
          role: m.role === "user" || m.role === "player" ? "user" : "model",
          text: m.text,
        }))
      : isBlank
        ? [
            {
              role: "user",
              text: `I am playing ${character?.name || "my character"} — place me into the scene using ONLY my character sheet.`,
            },
          ]
        : [
          {
            role: "user",
            // Fix 24 august 2026 (seara): ancora de identitate la deschidere — DM-ul
            // must show the scene from the played character's perspective, not theirs.
            text: isSandbox
              ? `Begin the free story "${campaign.title}". I am playing ${character?.name || "my character"} — put me straight into the opening scene AS that character.`
              : `Begin the campaign "${campaign.title}". I am playing ${character?.name || "my character"} — put me into the opening scene of Mission 1 AS that character.`,
          },
        ];

  const result = await runAiWaterfall({
    logRoute: "play",
    label: "DM",
    systemText: systemInstruction,
    turns,
    jsonMode: false,
    maxTokens: 2048,
    temperature: 0.85,
    // Time ceilings (26 aug incident ~6 min; 27 aug: cut
    // from 75s to 45s based on Mistral avg 36s — 75s hang no longer blocks 150s).
    maxAttemptMs: 45000,
    budgetMs: 170000,
    geminiModels: CANDIDATE_MODELS,
    maturity,
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Could not get response from Game Master. Recent errors: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  return res.status(200).json({ reply: result.value, model: result.provider });
}
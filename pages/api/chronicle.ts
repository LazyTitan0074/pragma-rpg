import type { NextApiRequest, NextApiResponse } from "next";
import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall } from "../../lib/aiWaterfall";
import {
  buildChronicleSystemText,
  buildChronicleBeatsSystemText,
  buildChronicleFusionSystemText,
  parseChronicle,
} from "../../lib/prompt";
import { formatTranscript, splitMessagesIntoChunks } from "../../lib/storyMemory";

// Campaign chronicle: AI chronicler transforms the session transcript
// into a literary narrative, exportable .md/PDF. Simple prose (no
// JSON), same cascade + rate-limit as any AI route; maturity is passed
// to cascade (Gemini whitelist applies). Content EN.

const RATE_LIMIT_PER_MINUTE = 6;
const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 8000;

// Chunked chronicle v2: 40+ messages = ~20k tokens in a single
// call -> Groq 413 + Mistral 429/403 + OpenRouter empty. We split the transcript
// into ~10k char chunks (~2500 tok) that fit on Groq 1-2s. Unlike v1
// (mini-prose/chunk + prose-from-prose merge), v2 extracts dense BEATS per
// chunk (numbered raw facts, with 1 message overlap for continuity) and
// styles once at merge — much better fidelity.
// Pure helper in lib/storyMemory.ts (testable); re-exported here for compat.
export { CHRONICLE_CHUNK_CHARS, CHRONICLE_MAX_CHUNKS, splitMessagesIntoChunks } from "../../lib/storyMemory";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "chronicle", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many chronicle requests. Try again in ${rl.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }

  const {
    campaign,
    characterName,
    centralName,
    npcMode,
    messages,
    maturity,
  } = (req.body || {}) as Record<string, unknown>;

  const rawMessages = Array.isArray(messages) ? messages : [];
  const cleanMessages = rawMessages
    .map((m) => {
      const msg = m as { role?: unknown; text?: unknown };
      return {
        role: String(msg?.role || ""),
        text: String(msg?.text || "").slice(0, MAX_MESSAGE_CHARS),
      };
    })
    .filter((m) => m.text.trim());
  if (cleanMessages.length < 2) {
    return res.status(400).json({
      error: "Too few messages for a chronicle — play at least one exchange.",
    });
  }
  const playerLabel =
    String(characterName || "").trim() || "the protagonist";
  const centralLabel = npcMode ? String(centralName || "").trim() : "";

  const baseSystem = buildChronicleSystemText({
    campaign: campaign as Record<string, unknown> | null,
    playerLabel,
    centralLabel,
  });

  const chunks = splitMessagesIntoChunks(cleanMessages.slice(-MAX_MESSAGES));
  // P3: how many messages dropped at sampling (huge sessions) — shown in UI.
  const inChunks = chunks.reduce((n, ch) => n + ch.length, 0);
  const omittedMessages = Math.max(0, Math.min(cleanMessages.length, cleanMessages.slice(-MAX_MESSAGES).length) - inChunks);
  const geminiModels = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-latest",
  ];

  // Short session: single call as before.
  if (chunks.length <= 1) {
    const transcript = formatTranscript(cleanMessages.slice(-MAX_MESSAGES));
    if (!transcript.trim()) {
      return res.status(400).json({ error: "Transcriptul sesiunii e gol." });
    }
    const result = await runAiWaterfall({
      logRoute: "chronicle",
      label: "Chronicle",
      systemText: `${baseSystem}\n\nTHE TRANSCRIPT:\n${transcript}`,
      turns: [{ role: "user", text: "Write the session chronicle now." }],
      jsonMode: false,
      maxTokens: 4096,
      temperature: 0.7,
      // Chronicle can be slow (long prose) but not infinite.
      maxAttemptMs: 115000,
      budgetMs: 250000,
      geminiModels,
      maturity,
      processText(raw) {
        return parseChronicle(raw);
      },
    });

    if (!result.value) {
      return res.status(502).json({
        error: `Nu s-a putut scrie cronica. Ultimele erori: ${result.failures.slice(-2).join(" | ")}`,
      });
    }

    return res.status(200).json({
      chronicle: result.value,
      model: result.provider,
      omittedMessages,
      partsUsed: 1,
    });
  }

  // Long session: dense beats per chunk (with continuity overlap),
  // then a single stylistic pass at merge.
  // Each chunk ~2500 tok -> fits on Groq 1-2s, no more 413.
  const partials: string[] = [];
  const partFailures: string[] = [];
  let partProvider = "";
  for (let i = 0; i < chunks.length; i++) {
    const partTranscript = formatTranscript(chunks[i]);
    // Overlap: last message of previous chunk as context (not re-listed).
    const overlapTail =
      i > 0 && chunks[i - 1].length > 0
        ? formatTranscript([chunks[i - 1][chunks[i - 1].length - 1]])
        : "";
    const partResult = await runAiWaterfall({
      logRoute: "chronicle",
      label: `Chronicle beats ${i + 1}/${chunks.length}`,
      systemText:
        buildChronicleBeatsSystemText({
          campaign: campaign as Record<string, unknown> | null,
          playerLabel,
          centralLabel,
          partIndex: i,
          partCount: chunks.length,
          overlapTail: overlapTail || undefined,
        }) + `\n\nTHE PART TRANSCRIPT:\n${partTranscript}`,
      turns: [{ role: "user", text: `Extract the event beats for part ${i + 1} now.` }],
      jsonMode: false,
      maxTokens: 1024,
      temperature: 0.5,
      maxAttemptMs: 45000,
      budgetMs: 170000,
      geminiModels,
      maturity,
    });
    if (!partResult.value || typeof partResult.value !== "string") {
      partFailures.push(`partea ${i + 1}: ${partResult.failures.slice(-1).join(" | ")}`);
      continue;
    }
    partials.push(partResult.value as string);
    partProvider = partResult.provider || partProvider;
  }

  if (!partials.length) {
    return res.status(502).json({
      error: `Could not write chronicle (long session, ${chunks.length} parts). Recent errors: ${partFailures.slice(-2).join(" | ")}`,
    });
  }

  const fused = await runAiWaterfall({
    logRoute: "chronicle",
    label: "Chronicle final",
    systemText: buildChronicleFusionSystemText({ baseSystem, partials }),
    turns: [{ role: "user", text: "Fuse the beats into the final chronicle now." }],
    jsonMode: false,
    maxTokens: 4096,
    temperature: 0.7,
    maxAttemptMs: 115000,
    budgetMs: 250000,
    geminiModels,
    maturity,
    processText(raw) {
      return parseChronicle(raw);
    },
  });

  if (!fused.value) {
    return res.status(502).json({
      error: `Could not merge chronicle (${partials.length}/${chunks.length} parts with beats). Recent errors: ${fused.failures.slice(-2).join(" | ")}`,
    });
  }

  return res.status(200).json({
    chronicle: fused.value,
    model: fused.provider || partProvider,
    omittedMessages,
    partsUsed: partials.length,
  });
}

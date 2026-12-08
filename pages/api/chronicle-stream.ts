import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall } from "../../lib/aiWaterfall";
import {
  buildChronicleSystemText,
  buildChronicleBeatsSystemText,
  buildChronicleFusionSystemText,
} from "../../lib/prompt";
import { formatTranscript, splitMessagesIntoChunks } from "../../lib/storyMemory";

// Chronicle with SSE streaming: same content as
// /api/chronicle, but final merge (or single call for short sessions)
// comes token by token — no minute-long spinner. Mini-beats per chunk
// are fast (1-2s) and stay non-stream; only the final stylistic pass
// is streamed. Protocol identical to /api/play-stream:
// `data: {"token"}` … `data: {"done":true,"provider","text"}` / `{"error"}`.
// Client falls back to /api/chronicle if SSE fails.

const RATE_LIMIT_PER_MINUTE = 6;
const MAX_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 8000;

const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
];

export default async function handler(req: any, res: any) {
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

  const { campaign, characterName, centralName, npcMode, messages, maturity } =
    (req.body || {}) as Record<string, unknown>;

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
  const playerLabel = String(characterName || "").trim() || "the protagonist";
  const centralLabel = npcMode ? String(centralName || "").trim() : "";

  const baseSystem = buildChronicleSystemText({
    campaign: campaign as Record<string, unknown> | null,
    playerLabel,
    centralLabel,
  });
  const chunks = splitMessagesIntoChunks(cleanMessages.slice(-MAX_MESSAGES));

  // SSE headers
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  let fullText = "";
  let providerUsed: string | null = null;
  let omittedMessages = 0;

  const onToken = (token: string) => {
    fullText += token;
    res.write(`data: ${JSON.stringify({ token })}\n\n`);
    // @ts-ignore
    if (typeof res.flush === "function") res.flush();
  };

  try {
    if (chunks.length <= 1) {
      const transcript = formatTranscript(cleanMessages.slice(-MAX_MESSAGES));
      if (!transcript.trim()) throw new Error("Transcriptul sesiunii e gol.");
      const result = await runAiWaterfall({
        logRoute: "chronicle",
        label: "Chronicle-stream",
        systemText: `${baseSystem}\n\nTHE TRANSCRIPT:\n${transcript}`,
        turns: [{ role: "user", text: "Write the session chronicle now." }],
        jsonMode: false,
        maxTokens: 4096,
        temperature: 0.7,
        maxAttemptMs: 115000,
        budgetMs: 250000,
        geminiModels: GEMINI_MODELS,
        maturity,
        stream: true,
        onToken,
      });
      if (!result.value) {
        throw new Error(`Nu s-a putut scrie cronica. Ultimele erori: ${result.failures.slice(-2).join(" | ")}`);
      }
      providerUsed = result.provider;
      if (!fullText && typeof result.value === "string" && result.value.trim()) {
        fullText = result.value as string;
        for (let i = 0; i < fullText.length; i += 20) {
          res.write(`data: ${JSON.stringify({ token: fullText.slice(i, i + 20) })}\n\n`);
        }
      }
    } else {
      // Long session: non-stream beats per chunk, then streamed merge.
      const inChunks = chunks.reduce((n, ch) => n + ch.length, 0);
      omittedMessages = Math.max(0, cleanMessages.slice(-MAX_MESSAGES).length - inChunks);
      const partials: string[] = [];
      const partFailures: string[] = [];
      for (let i = 0; i < chunks.length; i++) {
        const partTranscript = formatTranscript(chunks[i]);
        const overlapTail =
          i > 0 && chunks[i - 1].length > 0
            ? formatTranscript([chunks[i - 1][chunks[i - 1].length - 1]])
            : "";
        // @ts-ignore
        if (typeof res.flush === "function") res.flush();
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
          geminiModels: GEMINI_MODELS,
          maturity,
        });
        if (!partResult.value || typeof partResult.value !== "string") {
          partFailures.push(`partea ${i + 1}: ${partResult.failures.slice(-1).join(" | ")}`);
          continue;
        }
        partials.push(partResult.value as string);
        providerUsed = partResult.provider || providerUsed;
        res.write(`data: ${JSON.stringify({ progress: `beats ${partials.length}/${chunks.length}` })}\n\n`);
      }
      if (!partials.length) {
        throw new Error(`Could not write chronicle (long session, ${chunks.length} parts). Recent errors: ${partFailures.slice(-2).join(" | ")}`);
      }
      const fused = await runAiWaterfall({
        logRoute: "chronicle",
        label: "Chronicle final-stream",
        systemText: buildChronicleFusionSystemText({ baseSystem, partials }),
        turns: [{ role: "user", text: "Fuse the beats into the final chronicle now." }],
        jsonMode: false,
        maxTokens: 4096,
        temperature: 0.7,
        maxAttemptMs: 115000,
        budgetMs: 250000,
        geminiModels: GEMINI_MODELS,
        maturity,
        stream: true,
        onToken,
      });
      if (!fused.value) {
        throw new Error(`Could not merge chronicle (${partials.length}/${chunks.length} parts with beats). Recent errors: ${fused.failures.slice(-2).join(" | ")}`);
      }
      providerUsed = fused.provider || providerUsed;
      if (!fullText && typeof fused.value === "string" && fused.value.trim()) {
        fullText = fused.value as string;
        for (let i = 0; i < fullText.length; i += 20) {
          res.write(`data: ${JSON.stringify({ token: fullText.slice(i, i + 20) })}\n\n`);
        }
      }
    }
  } catch (e) {
    res.write(`data: ${JSON.stringify({ error: (e as Error).message })}\n\n`);
  }

  res.write(`data: ${JSON.stringify({ done: true, provider: providerUsed, text: fullText, omittedMessages })}\n\n`);
  res.end();
}

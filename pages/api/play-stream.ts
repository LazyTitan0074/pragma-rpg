import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall } from "../../lib/aiWaterfall";
import { buildGameMasterSystemText } from "../../lib/prompt";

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
    return res.status(429).json({ error: `Too many messages. Try again in ${rl.retryAfterSeconds}s.` });
  }

  const { character, campaign, messages, summary, bible, maturity, npcMode, protagonist, worldBible, chapters } = req.body || {};
  if (!campaign) return res.status(400).json({ error: "Missing campaign." });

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
  // BLANK: plasă fără misiuni/lore (deschiderea reală vine din /api/blank-open).
  const isBlank = (campaign as any)?.blank === true || (campaign as any)?.mode === "blank";
  const turns =
    Array.isArray(messages) && messages.length > 0
      ? messages.map((m: any) => ({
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
            text: isSandbox
              ? `Begin the free story "${campaign.title}". I am playing ${character?.name || "my character"} — put me straight into the opening scene AS that character.`
              : `Begin the campaign "${campaign.title}". I am playing ${character?.name || "my character"} — put me into the opening scene of Mission 1 AS that character.`,
          },
        ];

  // SSE headers
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  let fullText = "";
  let providerUsed: string | null = null;

  const onToken = (token: string) => {
    fullText += token;
    res.write(`data: ${JSON.stringify({ token })}\n\n`);
    // @ts-ignore
    if (typeof res.flush === "function") res.flush();
  };

  try {
    const result = await runAiWaterfall({
      logRoute: "play",
      label: "DM-stream",
      systemText: systemInstruction,
      turns,
      jsonMode: false,
      maxTokens: 2048,
      temperature: 0.85,
      maxAttemptMs: 45000,
      budgetMs: 170000,
      geminiModels: CANDIDATE_MODELS,
      maturity,
      stream: true,
      onToken,
    });

    if (!result.value) {
      // fallback error as SSE
      res.write(`data: ${JSON.stringify({ error: `Could not get the response: ${result.failures.slice(-2).join(" | ")}` })}\n\n`);
    } else {
      providerUsed = result.provider;
      // if streaming didn't happen (e.g., Gemini/Ollama fallback non-stream), we need to send full text now
      if (!fullText && typeof result.value === "string" && result.value.trim()) {
        // non-stream fallback: send as tokens chunks
        const text = result.value as string;
        fullText = text;
        // chunk by 20 chars
        for (let i = 0; i < text.length; i += 20) {
          const chunk = text.slice(i, i + 20);
          res.write(`data: ${JSON.stringify({ token: chunk })}\n\n`);
        }
      }
    }
  } catch (e) {
    res.write(`data: ${JSON.stringify({ error: (e as Error).message })}\n\n`);
  }

  res.write(`data: ${JSON.stringify({ done: true, provider: providerUsed, text: fullText })}\n\n`);
  res.end();
}

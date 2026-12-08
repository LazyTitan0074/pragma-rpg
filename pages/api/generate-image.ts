import type { NextApiRequest, NextApiResponse } from "next";
import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { buildPortraitPrompt } from "../../lib/prompt";
import { logAiCall } from "../../lib/aiLog";

// AI portraits.
// /api/generate-image generates a portrait for the active sheet in two tiers:
//
//   Tier 1 — local SD (A1111-compatible API, SD_API_URL). Free, unlimited,
//     works only when the local host is up; failure falls through to tier 2.
//   Tier 2 — Gemini image models (gemini-3.1-flash-image -> ...).
//
// Safety rule: requests with allowAdult=true go ONLY to the local model —
// Gemini is skipped entirely. Every attempt is logged to request_log.

const RATE_LIMIT_PER_MINUTE = 5;

// Local SD concurrency: one image at a time (single GPU/VRAM). An in-memory
// FIFO lock serializes requests so concurrent calls don't switch checkpoints
// mid-generation.
let sdLock: Promise<void> = Promise.resolve();
let sdQueueLen = 0;
async function withSdLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((res) => (release = res));
  const prev = sdLock;
  sdLock = next;
  sdQueueLen++;
  await prev;
  try {
    return await fn();
  } finally {
    sdQueueLen--;
    release();
  }
}

interface ImageAttempt {
  kind: "sd-local" | "gemini";
  model: string;
  timeoutMs: number;
}

function buildImageAttempts(allowAdult: boolean): ImageAttempt[] {
  const attempts: ImageAttempt[] = [];
  const sdUrl = String(process.env.SD_API_URL || "").trim();
  if (sdUrl) {
    const timeout =
      Number(process.env.SD_TIMEOUT_MS) > 0 ? Number(process.env.SD_TIMEOUT_MS) : 180000;
    attempts.push({ kind: "sd-local", model: `sd-local (${sdUrl})`, timeoutMs: timeout });
  }
  if (!allowAdult) {
    const models = String(process.env.GEMINI_IMAGE_MODELS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const list = models.length ? models : ["gemini-3.1-flash-image", "gemini-2.5-flash-image"];
    for (const model of list) {
      // image generation is slow; 60s default, configurable
      const timeoutMs =
        Number(process.env.GEMINI_IMAGE_TIMEOUT_MS) > 0
          ? Number(process.env.GEMINI_IMAGE_TIMEOUT_MS)
          : 60000;
      attempts.push({ kind: "gemini", model, timeoutMs });
    }
  }
  return attempts;
}

async function callSdLocal(
  url: string,
  attempt: ImageAttempt,
  rawPrompt: string,
  allowAdult: boolean
): Promise<string> {
  const base = url.replace(/\/+$/, "");

  // Checkpoint switch based on 🔓 toggle: SD_MODEL_ADULT for
  // adult content (e.g. Pony Diffusion), SD_MODEL for the rest (e.g. RealVisXL).
  // Fails silently — if switch fails, uses already loaded model.
  const wantModel = String(
    allowAdult ? process.env.SD_MODEL_ADULT : process.env.SD_MODEL || ""
  ).trim();
  if (wantModel) {
    try {
      const getOpts = async (): Promise<string> => {
        const r = await fetch(`${base}/sdapi/v1/options`, {
          signal: AbortSignal.timeout(10000),
        });
        return String(
          ((await r.json()) as Record<string, unknown>)?.sd_model_checkpoint || ""
        );
      };
      if ((await getOpts()) !== wantModel) {
        // Checkpoint loading takes tens of seconds on 8 GB VRAM.
        const setCheckpoint = async (): Promise<void> => {
          const r = await fetch(`${base}/sdapi/v1/options`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(150000),
            body: JSON.stringify({ sd_model_checkpoint: wantModel }),
          });
          if (!r.ok) {
            const errorBody = await r.text().catch(() => "");
            throw new Error(`status ${r.status}: ${errorBody.slice(0, 120)}`);
          }
        };
        try {
          await setCheckpoint();
        } catch {
          // Model added after A1111 startup -> list is stale: refresh + retry.
          await fetch(`${base}/sdapi/v1/refresh-checkpoints`, {
            method: "POST",
            signal: AbortSignal.timeout(60000),
          });
          await setCheckpoint();
        }
      }
    } catch {}
  }

  // Prefix de stil per nivel (ex: tag-uri de calitate Pony: "score_9, ...").
  const prefix = String(
    allowAdult
      ? process.env.SD_PROMPT_PREFIX_ADULT || ""
      : process.env.SD_PROMPT_PREFIX || ""
  ).trim();
  const prompt = prefix ? `${prefix}, ${rawPrompt}` : rawPrompt;

  const res = await fetch(`${base}/sdapi/v1/txt2img`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(attempt.timeoutMs),
    body: JSON.stringify({
      prompt,
      negative_prompt:
        process.env.SD_NEGATIVE_PROMPT ||
        "text, watermark, signature, border, frame, deformed hands, extra fingers, lowres, blurry",
      steps: Number(process.env.SD_STEPS) > 0 ? Number(process.env.SD_STEPS) : 28,
      cfg_scale: Number(process.env.SD_CFG) > 0 ? Number(process.env.SD_CFG) : 4.5,
      width: Number(process.env.SD_WIDTH) > 0 ? Number(process.env.SD_WIDTH) : 832,
      height: Number(process.env.SD_HEIGHT) > 0 ? Number(process.env.SD_HEIGHT) : 1216,
      sampler_name: process.env.SD_SAMPLER || "DPM++ 2M",
    }),
  });
  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }
  const data = (await res.json()) as { images?: string[] };
  const b64 = data?.images?.[0];
  if (!b64) throw new Error("response without image");
  return `data:image/png;base64,${b64}`;
}

async function callGeminiImage(
  attempt: ImageAttempt,
  apiKey: string,
  baseUrl: string,
  prompt: string
): Promise<string> {
  const res = await fetch(
    `${baseUrl}/v1beta/models/${attempt.model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(attempt.timeoutMs),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
    }
  );
  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
      };
    }>;
  };
  const part = data?.candidates?.[0]?.content?.parts?.find(
    (p) => p.inlineData?.data
  );
  const b64 = part?.inlineData?.data;
  if (!b64) throw new Error("response without image");
  return `data:${part!.inlineData!.mimeType || "image/png"};base64,${b64}`;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "generate-image", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many portrait requests. Try again in ${rl.retryAfterSeconds} seconds.`,
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }

  const { character, allowAdult } = (req.body || {}) as Record<string, unknown>;
  const sheet =
    character && typeof character === "object"
      ? (character as Record<string, unknown>)
      : {};
  if (!String(sheet.name || "").trim()) {
    return res.status(400).json({ error: "Missing character (character with name)." });
  }

  const prompt = buildPortraitPrompt({
    name: sheet.name,
    role: sheet.role,
    universe: sheet.universe,
    appearance: sheet.appearance || sheet.aspect,
    personality: sheet.personality,
    allowAdult: Boolean(allowAdult),
  });

  const sdUrl = String(process.env.SD_API_URL || "").trim();
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!sdUrl && !geminiKey) {
    return res.status(503).json({
      error:
        "Portrait generation requires SD_API_URL (local SD running) or GEMINI_API_KEY.",
      fallback: "medallion",
    });
  }

  const failures: string[] = [];
  // Time ceilings: portraits do not hang 5 min on dead SD+LoRA.
  const IMAGE_BUDGET_MS = 220000;
  const IMAGE_MAX_ATTEMPT_MS = 90000;
  const imageDeadline = Date.now() + IMAGE_BUDGET_MS;
  const imageAttempts = buildImageAttempts(Boolean(allowAdult));

  for (const attempt of imageAttempts) {
    if (Date.now() >= imageDeadline) {
      const msg = `Total budget ${Math.round(IMAGE_BUDGET_MS / 1000)}s exhausted — abandoning ${imageAttempts.length - failures.length} remaining attempts`;
      console.warn(`⚠️ [Portret] ${msg}`);
      failures.push(msg);
      break;
    }
    // Per-attempt ceiling — cuts generous SD timeout (180s) on fast path.
    const effectiveAttempt = {
      ...attempt,
      timeoutMs: Math.min(attempt.timeoutMs, IMAGE_MAX_ATTEMPT_MS),
    };
    const startedAt = Date.now();
    try {
      const imageDataUrl =
        effectiveAttempt.kind === "sd-local"
          ? await withSdLock(() => callSdLocal(sdUrl, effectiveAttempt, prompt, Boolean(allowAdult)))
          : await callGeminiImage(
              effectiveAttempt,
              geminiKey!,
              process.env.GEMINI_BASE_URL ||
                "https://generativelanguage.googleapis.com",
              prompt
            );
      logAiCall({
        route: "generate-image",
        provider: effectiveAttempt.model,
        ok: true,
        durationMs: Date.now() - startedAt,
      });
      return res
        .status(200)
        .json({ imageDataUrl, model: effectiveAttempt.model });
    } catch (err) {
      const message =
        err instanceof Error && err.name === "TimeoutError"
          ? `Timeout ${Math.round(effectiveAttempt.timeoutMs / 1000)}s pentru ${effectiveAttempt.model}`
          : `Fail ${effectiveAttempt.model}: ${(err instanceof Error ? err.message : String(err)).slice(0, 200)}`;
      console.warn(`⚠️ [Portret] ${message}`);
      failures.push(message);
      logAiCall({
        route: "generate-image",
        provider: effectiveAttempt.model,
        ok: false,
        durationMs: Date.now() - startedAt,
        error: message,
      });
    }
  }

  return res.status(502).json({
    error: `Nu s-a putut genera portretul. Ultimele erori: ${failures.join(" | ")}`,
    failures,
    fallback: "medallion",
  });
}

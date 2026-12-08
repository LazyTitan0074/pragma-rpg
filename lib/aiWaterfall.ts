// Multi-provider AI cascade for all routes that call language models.
// Ordinea depinde de nivelul de maturitate cerut (punctul 3, 23 august 2026;
// reordered 2026-08-26 + 2026-08-27: Cerebras removed, Gemini moved up, OpenRouter GLM added;
// ABCD 2026-08-27 night: OpenRouter moved between Groq and Mistral, Mistral small (45s);
// 2026-08-28: Groq reactivated with new key + qwen3.8-27b (for 413) + OpenRouter 1x glm-5.3-flash (10s) — minimax 2x tested and removed;
// 2026-08-28 95% adult optimization: Groq -> Mistral -> OpenRouter (not Groq->OpenRouter->Mistral) — live 413 -> glm 15s timeout -> mistral 5s = 20s wasted; Mistral 45s->30s (avg 6s, 30s cuts hang without hitting 4-10s successes):
//   Adult content (18+/21+ — and ANYTHING not explicitly 13/16, see buildAttempts):
//     Groq 3x (120b→20b→qwen3.8-27b, 4096/30s) → Mistral small (8192,30s) → OpenRouter 1x (glm 8192,10s) → Ollama local.
//     Gemini is skipped ENTIRELY — its policies may silently block app scenarios.
//   Niveluri 13+/16+: Groq 3x → Mistral small → OpenRouter 1x → Gemini 4x (15s) → Ollama local.
//     Gemini moved after fast cloud (2026-08-26, 30s timeout blocked 1.5s fallback); OpenRouter
//     moved before Mistral (ABCD, 36s Mistral avg -> need 2-3s safety net).
//
// Health memory: providers that failed in the last
// AI_HEALTH_WINDOW_MS (default 5 min; 0 disables) are moved to the end of
// the cascade based on request_log — a timeout observed now no longer
// costs anything on the next call. Demotion is NOT exclusion: if all others
// fail, the "sick" provider is still tried.
//
// Rules per attempt: own timeout with AbortSignal.timeout,
// distinct TimeoutError classification (triggers next tier),
// keys travel only in headers (x-goog-api-key / Authorization), never
// in URL. Zero new deps.

const SAFETY_BLOCK_NONE = [
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
];

export interface Turn {
  role: string;
  text: string;
}

interface BaseAttempt {
  kind: "gemini" | "openai" | "ollama";
  model: string;
  timeoutMs: number;
  maxTokensCap?: number;
}

interface GeminiAttempt extends BaseAttempt {
  kind: "gemini";
  baseUrl: string;
  key: string;
}

interface OpenAiAttempt extends BaseAttempt {
  kind: "openai";
  name: string;
  url: string;
  key: string;
}

interface OllamaAttempt extends BaseAttempt {
  kind: "ollama";
  baseUrl: string;
}

type Attempt = GeminiAttempt | OpenAiAttempt | OllamaAttempt;

export interface WaterfallOptions {
  label?: string;
  systemText?: string;
  turns?: Turn[];
  jsonMode?: boolean;
  maxTokens?: number;
  temperature?: number;
  geminiModels?: string[];
  maturity?: unknown;
  preferProvider?: string;
  processText?: (raw: string) => unknown;
  /** If set, every attempt is logged to request_log. */
  logRoute?: string;
  /**
   * Health memory: recently failed provider labels,
   * demoted to cascade end. Injectable in tests; in production reads
   * automat din request_log (recentFailedProviders, fereastra AI_HEALTH_WINDOW_MS).
   */
  failedProviders?: string[];
  /** Monthly self-healing: ranking injectable in tests (else from DB) */
  monthlyRanking?: string[];
  /**
   * Per-attempt ceiling (ms): cuts generous provider timeouts on
   * rutele interactive (ex: Mistral 120-180s e inacceptabil pentru un tur de joc).
   */
  maxAttemptMs?: number;
  /**
   * Total time budget for ENTIRE cascade (ms): exceeded -> remaining
   * attempts abandoned and respond immediately (6-min incident on
   * 2026-08-26: Groq + Mistral + Ollama chained fail on same call).
   */
  budgetMs?: number;
  /** Streaming SSE: if true, OpenAI-compatible send token by token via onToken */
  stream?: boolean;
  onToken?: (token: string) => void;
}

export interface WaterfallResult {
  value: unknown;
  provider: string | null;
  failures: string[];
}

// Only tiers where Gemini is allowed to participate (see buildAttempts).
const GEMINI_ALLOWED_MATURITY = new Set(["13", "16"]);

const numEnv = (name: string, dflt: number): number => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : dflt;
};

const splitModels = (value: unknown): string[] =>
  String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** Extract JSON object from text response (strip ```json fences etc.). */
export function extractJson(text: unknown): string {
  let clean = String(text || "").trim();
  clean = clean.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
  const match = clean.match(/(\{[\s\S]*\})/);
  return match ? match[1] : clean;
}

/**
 * Builds attempt list from env vars read AT CALL TIME
 * (allows enabling Groq/Mistral/Cerebras only via .env.local and mock testing).
 * `maturity` decides if Gemini participates (only 13+/16+) or is skipped (18+/21+) —
 * and its position: after external cloud providers, right before
 * local Ollama (reordered 2026-08-26 based on live request_log data).
 * `preferProvider` (e.g. "mistral") moves that external provider to first
 * in the OpenAI-compatible section — used for long campaigns whose
 * JSONs do not fit under Groq's 4096 token ceiling (measured live 2026-08-23).
 */
export function buildAttempts(
  { geminiModels = [], maturity, preferProvider }: Partial<WaterfallOptions> = {}
): Attempt[] {
  const attempts: Attempt[] = [];

  // HARD GUARANTEE: Gemini participates ONLY at explicit
  // 13+/16+. Anything else — missing param, null, empty or unknown string —
  // is treated as adult content: Gemini stays completely out of the flow, regardless
  // de ce trimite clientul. Whitelist, nu blacklist.
  const isAdult = !GEMINI_ALLOWED_MATURITY.has(String(maturity));

  // Nivelurile de rezervă — furnizori externi OpenAI-compatibili; ordinea implicită
  // 28 aug optimizare 95% adult: Groq → Mistral → OpenRouter (nu Groq→OpenRouter→Mistral).
  // Motiv live /api/ailog 28 aug: mare 413 → glm TIMEOUT 15s → mistral OK 5s = 20s pierdute;
  // pe 95% trafic adult Gemini e oricum omis, deci Mistral (4-6s medie) trebuie înaintea
  // glm-ului lent. Timeout OpenRouter 15s→10s (fail rapid) + Mistral 45s→30s (medie 6s, 30s
  // acoperă succesele 4-10s dar taie hang 45s). Cu health 5min glm tot ajunge la coadă.
  const externalGroups: Array<{ name: string; attempts: OpenAiAttempt[] }> = [];
  for (const p of [
    // Cohere — testat, fail instant; scos (11:26)
    // { name: "cohere", ... },
    {
      name: "groq",
      defaultUrl: "https://api.groq.com/openai/v1/chat/completions",
      keyEnv: "GROQ_API_KEY",
      modelsEnv: "GROQ_MODELS",
      defaultModels: "openai/gpt-oss-120b,openai/gpt-oss-20b,qwen/qwen3.8-27b",
      timeoutEnv: "GROQ_TIMEOUT_MS",
      defaultTimeoutMs: 30000,
      maxTokensCap: 4096,
    },
    {
      name: "mistral",
      defaultUrl: "https://api.mistral.ai/v1/chat/completions",
      keyEnv: "MISTRAL_API_KEY",
      modelsEnv: "MISTRAL_MODELS",
      // 11 sep 2026: large e 403 tier_not_allowed pe tier-ul gratuit (verificat
      // live cu cheia reală) → scos. small rămâne vedeta; ministral-8b/3b au
      // cotă separată (200 OK în timp ce small dădea 429) → plase reale gratis.
      defaultModels: "mistral-small-latest,ministral-8b-latest,ministral-3b-latest",
      timeoutEnv: "MISTRAL_TIMEOUT_MS",
      defaultTimeoutMs: 30000,
      // fără plafonul lui Groq: campaniile JSON mari erau tăiate la 4096 tokeni
      // și cascadaj mai departe cu JSON invalid (măsurat live 23 aug)
      maxTokensCap: 8192,
    },
    {
      name: "openrouter",
      defaultUrl: "https://openrouter.ai/api/v1/chat/completions",
      keyEnv: "OPENROUTER_API_KEY",
      modelsEnv: "OPENROUTER_MODELS",
      defaultModels: "z-ai/glm-5.3-flash",
      timeoutEnv: "OPENROUTER_TIMEOUT_MS",
      defaultTimeoutMs: 45000,
      maxTokensCap: 8192,
    },

  ]) {
    const key = process.env[p.keyEnv];
    if (!key) continue;
    let models = splitModels(process.env[p.modelsEnv]);
    if (!models.length) models = splitModels(p.defaultModels);
    externalGroups.push({
      name: p.name,
      attempts: models.map((model) => ({
        kind: "openai" as const,
        name: p.name,
        model,
        url:
          process.env[`${p.name.toUpperCase()}_BASE_URL`] || p.defaultUrl,
        key,
        timeoutMs: numEnv(p.timeoutEnv, p.defaultTimeoutMs),
        maxTokensCap: p.maxTokensCap,
      })),
    });
  }

  // Reordonare opțională: furnizorul preferat încearcă primul (restul păstrează ordinea).
  const orderedGroups = [
    ...externalGroups.filter((g) => g.name === preferProvider),
    ...externalGroups.filter((g) => g.name !== preferProvider),
  ];
  for (const group of orderedGroups) attempts.push(...group.attempts);

  // Gemini — plasă la nivelurile 13+/16+, DUPĂ toți furnizorii cloud rapizi și
  // chiar înainte de modelul local slab (poziție decisă de datele live din
  // request_log: timeout-urile lui nu mai pot bloca un fallback de 1–2 s).
  if (!isAdult && process.env.GEMINI_API_KEY) {
    for (const model of geminiModels) {
      attempts.push({
        kind: "gemini",
        model,
        baseUrl:
          process.env.GEMINI_BASE_URL ||
          "https://generativelanguage.googleapis.com",
        key: process.env.GEMINI_API_KEY,
        // 15 s, nu 30: modelele lite răspund măsurat în 1–5 s; un Gemini care
        // nu a răspuns în 15 s e practic mort, iar aşteptarea blocase turul de
        // joc live (incident din request_log, 25 august). Configurabil prin env.
        timeoutMs: numEnv("GEMINI_TIMEOUT_MS", 15000),
      });
    }
  } else if (!isAdult && !process.env.GEMINI_API_KEY) {
    console.warn("[AI cascade] GEMINI_API_KEY missing — skipping the Gemini tier.");
  }

  // OpenRouter mutat în externalGroups (Groq → OpenRouter → Mistral) — blocul separat șters 27 aug noaptea (ABCD).

  // Nivelul 3 — Ollama local, ultima plasă (fără cheie). Pornire rece ~20 s pe
  // serverul dedicat (~12 tok/s măsurat), deci timeout generos implicit.
  attempts.push({
    kind: "ollama",
    model: process.env.OLLAMA_MODEL || "qwen2.5:1.5b",
    baseUrl: (
      process.env.OLLAMA_URL || "http://100.120.119.111:11434"
    ).replace(/\/+$/, ""),
    timeoutMs: numEnv("OLLAMA_TIMEOUT_MS", 180000),
  });

  return attempts;
}

function providerLabel(attempt: Attempt): string {
  if (attempt.kind === "gemini") return attempt.model;
  if (attempt.kind === "openai") return `${attempt.name}/${attempt.model}`;
  return `ollama/${attempt.model}`;
}

function describeFailure(err: unknown, attempt: Attempt): string {
  const label = providerLabel(attempt);
  if (err instanceof Error && err.name === "TimeoutError") {
    return `Timeout ${Math.round(attempt.timeoutMs / 1000)}s pentru ${label} — trec mai departe`;
  }
  const message = err instanceof Error ? err.message : String(err);
  return `Fail ${label}: ${String(message).slice(0, 200)}`;
}

async function callGemini(
  attempt: GeminiAttempt,
  { systemText, turns = [], jsonMode, maxTokens = 2048, temperature = 0.7 }: WaterfallOptions
): Promise<string> {
  const body: Record<string, unknown> = {
    contents: turns.map((t) => ({
      role: t.role === "user" ? "user" : "model",
      parts: [{ text: t.text }],
    })),
    generationConfig: { maxOutputTokens: maxTokens, temperature },
    safetySettings: SAFETY_BLOCK_NONE,
  };
  if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
  if (jsonMode)
    (body.generationConfig as Record<string, unknown>).responseMimeType =
      "application/json";

  const res = await fetch(
    `${attempt.baseUrl}/v1beta/models/${attempt.model}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": attempt.key,
      },
      signal: AbortSignal.timeout(attempt.timeoutMs),
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? "")
      .join("\n") || "";
  if (!text.trim()) throw new Error("empty response");
  return text;
}

function toChatMessages(systemText: string | undefined, turns: Turn[]) {
  const messages: Array<{ role: string; content: string }> = [];
  if (systemText) messages.push({ role: "system", content: systemText });
  for (const t of turns) {
    messages.push({
      role: t.role === "user" ? "user" : "assistant",
      content: t.text,
    });
  }
  return messages;
}

async function callOpenAiCompat(
  attempt: OpenAiAttempt,
  opts: WaterfallOptions
): Promise<string> {
  // Plafon de siguranță: unele modele (ex: gpt-oss pe Groq) resping cu HTTP 413
  // cererile cu max_tokens peste propriul lor maxim (4096 constatat live).
  // Fix 04 sep: input mare + max_tokens 2048 = total >6000 → Groq 413 on_demand.
  // Dacă input estimat >3000 tok, taie max_tokens la 1024 ca să încapă.
  const inputTokens = Math.ceil(((opts.systemText || "").length + (opts.turns || []).reduce((s, t) => s + (t.text || "").length, 0)) / 4);
  const requestedCap = inputTokens > 3000 ? 1024 : (attempt.maxTokensCap || 4096);
  const maxTokens = Math.min(opts.maxTokens ?? 2048, requestedCap);
  const body: Record<string, unknown> = {
    model: attempt.model,
    messages: toChatMessages(opts.systemText, opts.turns ?? []),
    temperature: opts.temperature,
    max_tokens: maxTokens,
  };
  // Modelele gpt-oss de raționament își consumă bugetul de tokenuri cu gândirea;
  // efort mic ca JSON-ul strict să încape în plafonul de 4096 (măsurat live 23 aug).
  if (/gpt-oss/.test(attempt.model)) body.reasoning_effort = "low";
  if (opts.jsonMode) body.response_format = { type: "json_object" };

  const res = await fetch(attempt.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${attempt.key}`,
    },
    signal: AbortSignal.timeout(attempt.timeoutMs),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  if (!text.trim()) throw new Error("empty response");
  return text;
}

async function callOpenAiStream(
  attempt: OpenAiAttempt,
  opts: WaterfallOptions
): Promise<string> {
  const inputTokens = Math.ceil(((opts.systemText || "").length + (opts.turns || []).reduce((s, t) => s + (t.text || "").length, 0)) / 4);
  const requestedCap = inputTokens > 3000 ? 1024 : (attempt.maxTokensCap || 4096);
  const maxTokens = Math.min(opts.maxTokens ?? 2048, requestedCap);
  const body: Record<string, unknown> = {
    model: attempt.model,
    messages: toChatMessages(opts.systemText, opts.turns ?? []),
    temperature: opts.temperature,
    max_tokens: maxTokens,
    stream: true,
  };
  if (/gpt-oss/.test(attempt.model)) body.reasoning_effort = "low";
  if (opts.jsonMode) body.response_format = { type: "json_object" };

  const res = await fetch(attempt.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${attempt.key}`,
    },
    signal: AbortSignal.timeout(attempt.timeoutMs),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }
  if (!res.body) throw new Error("empty response (no body)");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") break;
        try {
          const json = JSON.parse(data);
          const token = json?.choices?.[0]?.delta?.content || json?.choices?.[0]?.message?.content || "";
          if (token) {
            full += token;
            if (opts.onToken) opts.onToken(token);
          }
        } catch {}
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (!full.trim()) throw new Error("empty response (stream)");
  return full;
}

async function callOllama(
  attempt: OllamaAttempt,
  opts: WaterfallOptions
): Promise<string> {
  // keep_alive scurt: modelul se descarcă din RAM după utilizare — serverul
  // rulează și aplicația Next.js și are RAM limitat (~3,7 GB).
  const body: Record<string, unknown> = {
    model: attempt.model,
    messages: toChatMessages(opts.systemText, opts.turns ?? []),
    stream: false,
    keep_alive: process.env.OLLAMA_KEEP_ALIVE || "5m",
    options: {
      temperature: opts.temperature,
      num_predict: opts.maxTokens,
      num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192,
    },
  };
  if (opts.jsonMode) body.format = "json";

  const res = await fetch(`${attempt.baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(attempt.timeoutMs),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => "");
    throw new Error(`status ${res.status}: ${errorBody.slice(0, 150)}`);
  }

  const data = await res.json();
  const text = data?.message?.content || "";
  if (!text.trim()) throw new Error("empty response");
  return text;
}

const CALLERS: Record<
  Attempt["kind"],
  (a: never, o: WaterfallOptions) => Promise<string>
> = {
  gemini: callGemini as never,
  openai: callOpenAiCompat as never,
  ollama: callOllama as never,
};

/**
 * Memorie de sănătate (26 august 2026): furnizorii eșuați în fereastra
 * AI_HEALTH_WINDOW_MS (implicit 5 minute; 0 dezactivează complet verificarea)
 * sunt mutați la coada listei, păstrând ordinea relativă. Sursa de adevăr:
 * tabela request_log, sau lista injectată `options.failedProviders` (teste).
 */
function orderAttemptsByHealth(
  attempts: Attempt[],
  options: WaterfallOptions
): Attempt[] {
  const rawWindow = Number(process.env.AI_HEALTH_WINDOW_MS);
  const windowMs =
    Number.isFinite(rawWindow) && rawWindow >= 0 ? rawWindow : 300000;
  if (windowMs === 0 || attempts.length < 2) return attempts;
  const failed = new Set(
    options.failedProviders ?? recentFailedProviders(windowMs)
  );
  if (!failed.size) return attempts;
  const healthy: Attempt[] = [];
  const demoted: Attempt[] = [];
  for (const attempt of attempts) {
    (failed.has(providerLabel(attempt)) ? demoted : healthy).push(attempt);
  }
  for (const attempt of demoted) {
    console.warn(
      `⚠️ [${options.label}] ${providerLabel(attempt)} failed recently — moved to the end of the cascade`
    );
  }
  return [...healthy, ...demoted];
}

// Self-healing lunar (01 sep): reordonează grupurile openai (groq/mistral/openrouter) după rata de succes pe 30 zile
// Apelurile gemini/ollama rămân la coadă ca înainte — doar norul rapid se auto-vindecă.
export function orderAttemptsByMonthlyHealth(attempts: Attempt[], options: WaterfallOptions): Attempt[] {
  if (attempts.length < 2) return attempts;
  // ranking injectabil în teste, altfel din DB
  const ranking: string[] = (options as any).monthlyRanking ?? monthlyProviderRanking();
  if (!ranking.length) return attempts;
  const rankIndex = new Map<string, number>();
  ranking.forEach((p, i) => {
    const group = String(p).split("/")[0].toLowerCase();
    if (!rankIndex.has(group)) rankIndex.set(group, i);
    // și full label pentru compat
    if (!rankIndex.has(String(p))) rankIndex.set(String(p), i);
  });
  // separă openai vs rest (gemini/ollama) — doar openai se reordonează
  const openai: Attempt[] = [];
  const rest: Attempt[] = [];
  for (const a of attempts) (a.kind === "openai" ? openai : rest).push(a);
  if (openai.length < 2) return attempts;
  // grupează openai după provider (groq/mistral/openrouter) ca în buildAttempts
  const groups = new Map<string, Attempt[]>();
  for (const a of openai) {
    const key = (a as OpenAiAttempt).name;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(a);
  }
  const sortedGroups = [...groups.entries()].sort((a, b) => {
    const ia = rankIndex.has(a[0]) ? rankIndex.get(a[0])! : 999;
    const ib = rankIndex.has(b[0]) ? rankIndex.get(b[0])! : 999;
    return ia - ib;
  });
  const reordered: Attempt[] = [];
  for (const [, arr] of sortedGroups) reordered.push(...arr);
  // preferProvider (campanii lungi) are prioritate peste healing — dacă e setat, mută-l primul
  if (options.preferProvider) {
    const pref = options.preferProvider;
    const prefIdx = reordered.findIndex((a) => (a as OpenAiAttempt).name === pref);
    if (prefIdx > 0) {
      const prefGroup = reordered.splice(prefIdx, 1);
      // mută tot grupul pref în față (toate modelele acelui provider)
      const group = groups.get(pref) || [];
      const others = reordered.filter((a) => (a as OpenAiAttempt).name !== pref);
      return [...group, ...others, ...rest];
    }
  }
  return [...reordered, ...rest];
}

/**
 * Rulează întreaga cascadă până la primul succes.
 *
 * processText = transformare + validare a textului; dacă aruncă excepție,
 * încercarea e considerată eșuată și cascada continuă.
 */
export async function runAiWaterfall(
  options: WaterfallOptions
): Promise<WaterfallResult> {
  let attempts = orderAttemptsByHealth(orderAttemptsByMonthlyHealth(buildAttempts(options), options), options);
  // Fix 04 sep, rafinat 11 sep: modelele openai cu eșec recent se sar individual —
  // NU tot providerul. Motiv live: ministral-8b/3b au cotă separată (200 OK în
  // timp ce small dădea 429); skip-ul vechi pe tot Mistral le bloca și pe ele.
  // Respectă AI_HEALTH_WINDOW_MS=0 (memorie dezactivată → niciun skip).
  // Siguranță: dacă TOATE au picat recent, le încercăm oricum (demotate).
  if (Number(process.env.AI_HEALTH_WINDOW_MS) !== 0) {
    const failedNow = new Set(options.failedProviders ?? recentFailedProviders(300000));
    if (failedNow.size) {
      const skipped = attempts.filter((a) => {
        const label = providerLabel(a);
        if (a.kind === "openai" && failedNow.has(label)) {
          console.warn(`⚠️ [${options.label}] ${label} failed recently — skipping the model`);
          return false;
        }
        return true;
      });
      if (skipped.length) {
        attempts = skipped;
      } else if (attempts.length) {
        console.warn(`⚠️ [${options.label}] all models failed recently — trying them anyway`);
      }
    }
  }
  const failures: string[] = [];
  // Buget total de perete (26 aug): când expiră, cascada se oprește curat
  // în loc să înșire timeout-uri de câte 3 minute (incidentul play de azi).
  const deadline =
    options.budgetMs && options.budgetMs > 0
      ? Date.now() + options.budgetMs
      : null;
  for (const attempt of attempts) {
    if (deadline !== null) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        const message = `Buget total ${Math.round(
          options.budgetMs! / 1000
        )}s exhausted — abandoning ${attempts.length - failures.length} remaining attempts`;
        console.warn(`⚠️ [${options.label}] ${message}`);
        failures.push(message);
        break;
      }
    }
    // Plafon per încercare: niciodată mai mult decât cere ruta.
    const effective: Attempt =
      options.maxAttemptMs && options.maxAttemptMs > 0
        ? ({
            ...attempt,
            timeoutMs: Math.min(attempt.timeoutMs, options.maxAttemptMs),
          } as Attempt)
        : attempt;
    const startedAt = Date.now();
    try {
      let raw: string;
      if (options.stream && effective.kind === "openai" && options.onToken) {
        raw = await callOpenAiStream(effective as OpenAiAttempt, options);
      } else {
        raw = await (
          CALLERS[effective.kind] as (
            a: Attempt,
            o: WaterfallOptions
          ) => Promise<string>
        )(effective, options);
      }
      const value = options.processText ? options.processText(raw) : raw;
      console.log(`✅ [${options.label}] Succeeded with ${providerLabel(effective)}`);
      if (options.logRoute) logAiCall({ route: options.logRoute, provider: providerLabel(effective), ok: true, durationMs: Date.now() - startedAt });
      return { value, provider: providerLabel(effective), failures };
    } catch (err) {
      const message = describeFailure(err, effective);
      console.warn(`⚠️ [${options.label}] ${message}`);
      failures.push(message);
      if (options.logRoute) logAiCall({ route: options.logRoute, provider: providerLabel(effective), ok: false, durationMs: Date.now() - startedAt, error: message });
    }
  }
  return { value: null, provider: null, failures };
}

// Import târziu ca să nu creeze dependință circulară la încărcare.
// Extensia .ts e obligatorie pentru Node nativ (lecția #12, 25 august 2026).
import { logAiCall, recentFailedProviders, monthlyProviderRanking } from "./aiLog.ts";

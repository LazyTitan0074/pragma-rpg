import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { extractJson, runAiWaterfall } from "../lib/aiWaterfall.ts";

// Mock-uri HTTP locale, câte unul per tip de furnizor. Moduri: „ok" / „eroare" / „hang".
// Cererile primite sunt înregistrate în `requests` pentru aserțiuni.
// Serverele sunt unref()-uite și închise întotdeauna în finally, ca procesul de test să moară curat.

function startMock(mode, buildResponse) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString();
      let body = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {}
      requests.push({ url: req.url, body });

      if (mode === "eroare") {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("supraincarcare mock");
        return;
      }
      if (mode === "hang") return; // socket deschis, fără răspuns niciodată

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(buildResponse(requests[requests.length - 1])));
    });
  });
  server.unref(); // niciodată singurul motiv pentru care procesul ar rămâne viu
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, requests })));
}

async function stopMock(mock) {
  if (!mock) return;
  mock.server.closeAllConnections?.();
  await new Promise((resolve) => mock.server.close(resolve));
}

const geminiOk = () => ({ candidates: [{ content: { parts: [{ text: '{"title":"OK-GEMINI"}' }] } }] });
const openaiOk = () => ({ choices: [{ message: { content: '{"title":"OK-EXTERN"}' } }] });
const ollamaOk = () => ({ message: { content: '{"title":"OK-OLLAMA"}' } });

// Mediu de test: timeout-uri mici ca încercările „hang" să eșueze rapid.
let savedEnv = {};
function setEnv(overrides) {
  for (const [k, v] of Object.entries(overrides)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const BASE_ENV = {
  GEMINI_TIMEOUT_MS: "1500",
  GROQ_TIMEOUT_MS: "1500",
  OPENROUTER_TIMEOUT_MS: "1500",
  OLLAMA_TIMEOUT_MS: "2000",
  // Memoria de sănătate e oprită implicit în teste; testul dedicat o pornește
  // explicit cu failedProviders injectate (fără DB, determinist).
  AI_HEALTH_WINDOW_MS: "0",
};

test("extractJson curăță gardurile markdown și textul din jur", () => {
  assert.deepEqual(JSON.parse(extractJson('```json\n{"a":1}\n```')), { a: 1 });
  assert.deepEqual(JSON.parse(extractJson('Iată campania:\n{"b":2} Sper că îți place!')), { b: 2 });
  assert.deepEqual(JSON.parse(extractJson('{"c":3}')), { c: 3 });
});

test("nivelul 1 sănătos câștigă — singurul furnizor cu cheie răspunde (doar la 13+/16+)", async () => {
  const gemini = await startMock("ok", geminiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
    });

    assert.equal(result.provider, "gemini-mock");
    // fără processText, cascadă livrează textul brut
    assert.deepEqual(JSON.parse(result.value), { title: "OK-GEMINI" });
    // jsonMode trebuie transmis ca responseMimeType către Gemini
    assert.equal(gemini.requests[0].body.generationConfig.responseMimeType, "application/json");
  } finally {
    await stopMock(gemini);
  }
});

test("Groq căzut → Gemini preia, cu response_format json_object (nivel 16+)", async () => {
  // De la reordonarea din 26 aug, seamă de testat e inversă: furnizorul rapid
  // cade, iar Gemini (acum nivel următor) preia cu cerere formatată corect.
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("eroare", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      systemText: "Ești un asistent.",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "16",
    });

    assert.equal(result.provider, "gemini-mock");
    assert.deepEqual(JSON.parse(result.value), { title: "OK-GEMINI" });
    assert.equal(result.failures.length, 1); // doar Groq a eșuat
    assert.match(result.failures[0], /groq/);
    assert.equal(gemini.requests[0].body.generationConfig.responseMimeType, "application/json");
    assert.equal(gemini.requests[0].body.systemInstruction.parts[0].text, "Ești un asistent.");
    // cererea către Groq (eșuată, dar înregistrată de mock) a fost formatată corect
    assert.deepEqual(
      groq.requests[0].body.messages.map((m) => m.role),
      ["system", "user"]
    );
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("toate cloud cad → Ollama ultima plasă, cu format json și context mărit", async () => {
  const gemini = await startMock("eroare", geminiOk);
  const ollama = await startMock("ok", ollamaOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:${ollama.server.address().port}`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      systemText: "Ești un DM.",
      turns: [{ role: "model", text: "bun venit" }, { role: "user", text: "acționez" }],
      jsonMode: true,
      maxTokens: 256,
      temperature: 0.8,
      geminiModels: ["gemini-mock"],
      maturity: "13",
    });

    assert.equal(result.provider, "ollama/mock-qwen");
    assert.deepEqual(JSON.parse(result.value), { title: "OK-OLLAMA" });
    assert.equal(ollama.requests[0].body.format, "json");
    assert.equal(ollama.requests[0].body.options.num_ctx, 8192);
    // rolurile „model" se mapează la assistant
    assert.deepEqual(
      ollama.requests[0].body.messages.map((m) => `${m.role}:${m.content}`),
      ["system:Ești un DM.", "assistant:bun venit", "user:acționez"]
    );
  } finally {
    await stopMock(gemini);
    await stopMock(ollama);
  }
});

test("răspuns invalid la procesare → cascada continuă spre următorul nivel", async () => {
  // De la reordonarea din 26 aug, Groq merge primul: el livrează răspunsul
  // nevalid, iar Gemini (nivel următor) preia cu un răspuns valid.
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("ok", () => ({
    choices: [{ message: { content: '{"title":"GUNOI"}' } }],
  }));
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
      processText(raw) {
        const parsed = JSON.parse(extractJson(raw));
        if (parsed.title !== "OK-GEMINI") throw new Error("conținut nevalid");
        return parsed;
      },
    });

    assert.equal(result.provider, "gemini-mock");
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0], /conținut nevalid/);
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("furnizor care atârnă → TimeoutError clasificat și trecere mai departe", async () => {
  const gemini = await startMock("hang", geminiOk);
  const ollama = await startMock("ok", ollamaOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:${ollama.server.address().port}`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: false,
      maxTokens: 64,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
    });

    assert.equal(result.provider, "ollama/mock-qwen");
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0], /Timeout.*gemini-mock/);
  } finally {
    await stopMock(gemini);
    await stopMock(ollama);
  }
});

test("fără nicio cheie → se încearcă doar Ollama", async () => {
  const gemini = await startMock("ok", geminiOk);
  const ollama = await startMock("ok", ollamaOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: undefined,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:${ollama.server.address().port}`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: false,
      maxTokens: 64,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
    });

    assert.equal(result.provider, "ollama/mock-qwen");
    assert.equal(gemini.requests.length, 0); // Gemini nu a fost nici contactat
  } finally {
    await stopMock(gemini);
    await stopMock(ollama);
  }
});

test("toate nivelurile eșuează → value null și lista completă de eșecuri", async () => {
  const gemini = await startMock("eroare", geminiOk);
  const ollama = await startMock("eroare", ollamaOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:${ollama.server.address().port}`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: false,
      maxTokens: 64,
      temperature: 0.5,
      geminiModels: ["gemini-mock-a", "gemini-mock-b"],
      maturity: "13",
    });

    assert.equal(result.value, null);
    assert.equal(result.provider, null);
    assert.equal(result.failures.length, 3); // 2 modele Gemini + Ollama
  } finally {
    await stopMock(gemini);
    await stopMock(ollama);
  }
});

test("la conținut adult (18/21) Gemini e omis complet chiar cu cheie validă", async () => {
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "21",
    });

    assert.equal(result.provider, "groq/mock-llama");
    assert.equal(gemini.requests.length, 0); // Gemini nu a fost contactat deloc
    assert.deepEqual(JSON.parse(result.value), { title: "OK-EXTERN" });
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("GARANTIE: Gemini rămâne oprit la orice maturitate ce nu e explicit 13/16 (lipsă/null/gol/gunoai)", async () => {
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: "http://127.0.0.1:9",
      OLLAMA_MODEL: "mock-qwen",
    });

    for (const maturity of [undefined, null, "", "abc", "18", "21", 18, 21]) {
      const result = await runAiWaterfall({
        label: "Test",
        turns: [{ role: "user", text: "salut" }],
        jsonMode: true,
        maxTokens: 128,
        temperature: 0.5,
        geminiModels: ["gemini-mock"],
        maturity,
      });
      assert.equal(
        result.provider,
        "groq/mock-llama",
        `maturitate ${JSON.stringify(maturity)} — Gemini trebuie să fie oprit`
      );
    }
    // Nicio cerere nu a ajuns vreodată la Gemini pe parcursul tuturor cazurilor.
    assert.equal(gemini.requests.length, 0);

    // Contratest: 13 și 16 (string SAU număr) DESCHID nivelul Gemini.
    // Fără cheie Groq, ca singura variație de pe traseu să fie poarta Gemini
    // (de la reordonarea din 26 aug, Groq sănătos ar câștiga înaintea lui).
    setEnv({ GROQ_API_KEY: undefined });
    for (const maturity of ["13", "16", 13, 16]) {
      const result = await runAiWaterfall({
        label: "Test",
        turns: [{ role: "user", text: "salut" }],
        jsonMode: true,
        maxTokens: 128,
        temperature: 0.5,
        geminiModels: ["gemini-mock"],
        maturity,
      });
      assert.equal(result.provider, "gemini-mock", `maturitate ${JSON.stringify(maturity)}`);
    }
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("Mistral intră după Groq; gpt-oss primește reasoning_effort low", async () => {
  const groq = await startMock("eroare", openaiOk);
  const mistral = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: undefined,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "openai/gpt-oss-120b",
      MISTRAL_API_KEY: "cheie-mistral-test",
      MISTRAL_BASE_URL: `http://127.0.0.1:${mistral.server.address().port}/v1/chat/completions`,
      MISTRAL_MODELS: "mistral-mock",
      OPENROUTER_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 8192,
      temperature: 0.5,
      geminiModels: [],
    });

    assert.equal(result.provider, "mistral/mistral-mock");
    assert.equal(result.failures.length, 1);
    assert.match(result.failures[0], /groq/);
    // modelul de raționament primește efort mic ca JSON-ul să încape în plafon
    assert.equal(groq.requests[0].body.reasoning_effort, "low");
    assert.equal(mistral.requests[0].body.response_format.type, "json_object");
    assert.equal(mistral.requests[0].body.reasoning_effort, undefined); // doar pentru gpt-oss
    // plafonul de 4096 e doar pentru Groq; Mistral primește bugetul cerut (altfel
    // campaniile JSON mari ajung trunchiate și invalide — bug măsurat live 23 aug)
    assert.equal(groq.requests[0].body.max_tokens, 4096);
    assert.equal(mistral.requests[0].body.max_tokens, 8192);
  } finally {
    await stopMock(groq);
    await stopMock(mistral);
  }
});

test("preferProvider ridică furnizorul cerut pe prima poziție (lunga → Mistral primul)", async () => {
  const groq = await startMock("ok", openaiOk);
  const mistral = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: undefined,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "openai/gpt-oss-120b",
      MISTRAL_API_KEY: "cheie-mistral-test",
      MISTRAL_BASE_URL: `http://127.0.0.1:${mistral.server.address().port}/v1/chat/completions`,
      MISTRAL_MODELS: "mistral-mock",
      OPENROUTER_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test prefer",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 8192,
      temperature: 0.5,
      geminiModels: [],
      preferProvider: "mistral",
    });

    // Mistral răspunde primul; Groq nu mai e nici măcar încercat (economie de timp
    // la campaniile lungi care oricum nu încap sub plafonul lui).
    assert.equal(result.provider, "mistral/mistral-mock");
    assert.equal(mistral.requests.length, 1);
    assert.equal(groq.requests.length, 0);

    // Fără preferință → ordinea implicită Groq întâi (regresie).
    const result2 = await runAiWaterfall({
      label: "Test default",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 8192,
      temperature: 0.5,
      geminiModels: [],
    });
    assert.match(result2.provider, /^groq\//);
  } finally {
    await stopMock(groq);
    await stopMock(mistral);
  }
});

test("skip 429 per model (11 sep): small picat recent nu blochează ministral-8b", async () => {
  const mistral = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      AI_HEALTH_WINDOW_MS: "60000",
      GEMINI_API_KEY: undefined,
      GROQ_API_KEY: undefined,
      MISTRAL_API_KEY: "cheie-mistral-test",
      MISTRAL_BASE_URL: `http://127.0.0.1:${mistral.server.address().port}/v1/chat/completions`,
      MISTRAL_MODELS: "mistral-small-latest,ministral-8b-latest",
      OPENROUTER_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test skip per model",
      turns: [{ role: "user", text: "salut" }],
      geminiModels: [],
      // small e în 429 recent (ca live 11 sep) → sărit individual, 8b încearcă
      failedProviders: ["mistral/mistral-small-latest"],
      monthlyRanking: [],
    });

    assert.equal(result.provider, "mistral/ministral-8b-latest");
    assert.equal(mistral.requests.length, 1);
    assert.equal(mistral.requests[0].body.model, "ministral-8b-latest");
  } finally {
    await stopMock(mistral);
  }
});

test("maxAttemptMs taie timeout-ul generos al unui furnizor agățat", async () => {
  const groq = await startMock("hang", openaiOk);
  const gemini = await startMock("ok", geminiOk);
  const t0 = Date.now();
  try {
    setEnv({
      ...BASE_ENV,
      // Groq are timeout propriu MARE, dar ruta îl taie la maxAttemptMs
      GROQ_TIMEOUT_MS: "30000",
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test plafon",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
      maxAttemptMs: 900,
    });

    const elapsed = Date.now() - t0;
    assert.equal(result.provider, "gemini-mock");
    assert.ok(elapsed < 8000, `prea lent: ${elapsed}ms`);
    assert.match(result.failures[0], /Timeout.*mock-llama/);
  } finally {
    await stopMock(groq);
    await stopMock(gemini);
  }
});

test("budgetMs oprește cascada curat când totul e agățat (fără minute de gol)", async () => {
  const gemini = await startMock("hang", geminiOk);
  const ollama = await startMock("hang", ollamaOk);
  const t0 = Date.now();
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: undefined,
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:${ollama.server.address().port}`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test buget",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: false,
      maxTokens: 64,
      temperature: 0.5,
      geminiModels: ["gemini-mock-a", "gemini-mock-b"],
      maturity: "13",
      budgetMs: 1200,
    });

    const elapsed = Date.now() - t0;
    assert.equal(result.value, null);
    assert.ok(elapsed < 6000, `bugetul nu a oprit cascada: ${elapsed}ms`);
    assert.ok(
      result.failures.some((f) => f.includes("Buget total")),
      `lipsește mesajul de buget: ${JSON.stringify(result.failures)}`
    );
  } finally {
    await stopMock(gemini);
    await stopMock(ollama);
  }
});

test("la 13+/16+ Groq sănătos merge înaintea lui Gemini (Gemini = plasă înainte de Ollama)", async () => {
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });

    const result = await runAiWaterfall({
      label: "Test ordine",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
    });

    // Reordonarea din 26 aug: fallback-ul rapid (~1,5 s măsurat) nu mai stă
    // în spatele unui Gemini blocat; Gemini e contactat doar dacă Groq cade.
    assert.equal(result.provider, "groq/mock-llama");
    assert.equal(gemini.requests.length, 0);
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("memorie de sănătate: furnizorul eșuat recent e demotat la coada cascădei", async () => {
  const gemini = await startMock("ok", geminiOk);
  const groq = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      AI_HEALTH_WINDOW_MS: "60000",
      GEMINI_API_KEY: "cheie-test",
      GEMINI_BASE_URL: `http://127.0.0.1:${gemini.server.address().port}`,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      OPENROUTER_API_KEY: undefined,
      MISTRAL_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
      OLLAMA_MODEL: "mock-qwen",
    });
    const common = {
      label: "Test sănătate",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      temperature: 0.5,
      geminiModels: ["gemini-mock"],
      maturity: "13",
    };

    // Fără eșecuri recente → ordinea normală (Groq primul).
    const r1 = await runAiWaterfall({ ...common, failedProviders: [] });
    assert.equal(r1.provider, "groq/mock-llama");

    // Groq marcat ca eșuat recent → sărit complet (11 sep: skip per model, nu
    // demotare), Gemini e singurul contactat și câștigă.
    const r2 = await runAiWaterfall({
      ...common,
      failedProviders: ["groq/mock-llama"],
    });
    assert.equal(r2.provider, "gemini-mock");
    assert.equal(groq.requests.length, 1); // r1 l-a atins; r2 l-a sărit

    // fereastra 0 dezactivează complet memoria de sănătate
    setEnv({ AI_HEALTH_WINDOW_MS: "0" });
    const r3 = await runAiWaterfall({
      ...common,
      failedProviders: ["groq/mock-llama"],
    });
    assert.equal(r3.provider, "groq/mock-llama");
  } finally {
    await stopMock(gemini);
    await stopMock(groq);
  }
});

test("self-healing lunar: ranking 30 zile reordonează groq/mistral/openrouter", async () => {
  const groq = await startMock("ok", openaiOk);
  const mistral = await startMock("ok", openaiOk);
  const openrouter = await startMock("ok", openaiOk);
  try {
    setEnv({
      ...BASE_ENV,
      GROQ_API_KEY: "cheie-groq-test",
      GROQ_BASE_URL: `http://127.0.0.1:${groq.server.address().port}/v1/chat/completions`,
      GROQ_MODELS: "mock-llama",
      MISTRAL_API_KEY: "cheie-mistral-test",
      MISTRAL_BASE_URL: `http://127.0.0.1:${mistral.server.address().port}/v1/chat/completions`,
      MISTRAL_MODELS: "mistral-mock",
      OPENROUTER_API_KEY: "cheie-or-test",
      OPENROUTER_BASE_URL: `http://127.0.0.1:${openrouter.server.address().port}/v1/chat/completions`,
      OPENROUTER_MODELS: "or-mock",
      GEMINI_API_KEY: undefined,
      OLLAMA_URL: `http://127.0.0.1:9`,
    });
    // fără ranking → ordinea implicită groq primul (Groq→Mistral→OpenRouter)
    const r1 = await runAiWaterfall({
      label: "Test monthly default",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      geminiModels: [],
      monthlyRanking: [],
    });
    assert.equal(r1.provider, "groq/mock-llama");
    // cu ranking lunar mistral > groq > openrouter → mistral primul
    const r2 = await runAiWaterfall({
      label: "Test monthly healed",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      geminiModels: [],
      monthlyRanking: ["mistral/mistral-mock", "groq/mock-llama", "openrouter/or-mock"],
    });
    assert.equal(r2.provider, "mistral/mistral-mock");
    // preferProvider bate healing-ul (campanii lungi)
    const r3 = await runAiWaterfall({
      label: "Test monthly prefer",
      turns: [{ role: "user", text: "salut" }],
      jsonMode: true,
      maxTokens: 128,
      geminiModels: [],
      monthlyRanking: ["mistral/mistral-mock", "groq/mock-llama", "openrouter/or-mock"],
      preferProvider: "openrouter",
    });
    assert.equal(r3.provider, "openrouter/or-mock");
  } finally {
    await stopMock(groq);
    await stopMock(mistral);
    await stopMock(openrouter);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";

// Retry politicos pe 429: citește retryAfterSeconds, așteaptă (injectabil), reîncearcă.

const { postJsonRetry } = await import("../lib/clientFetch.ts");

function fetchMock(responses) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return responses[Math.min(calls.length - 1, responses.length - 1)];
  };
  return { fetchFn, calls };
}
const jsonRes = (status, data) => ({ ok: status < 400, status, json: async () => data });

test("429 → retry după retryAfterSeconds → succes la a doua încercare", async () => {
  const { fetchFn, calls } = fetchMock([
    jsonRes(429, { error: "Prea multe...", retryAfterSeconds: 7 }),
    jsonRes(200, { reply: "OK" }),
  ]);
  const marks = [];
  const r = await postJsonRetry("/api/play", { x: 1 }, {
    retries: 2,
    sleepFn: async (ms) => marks.push(ms),
    fetchFn,
    onWait: (s) => marks.push(`notif:${s}`),
  });
  assert.equal(r.ok, true);
  assert.equal(r.data.reply, "OK");
  assert.equal(calls.length, 2);
  assert.deepEqual(marks, ["notif:7", 7000]); // întâi anunțăm, apoi așteptăm
});

test("429 persistent → epuizează reîncercările și returnează ultimul răspuns", async () => {
  const resp429 = () => jsonRes(429, { error: "Lim.", retryAfterSeconds: 5 });
  const { fetchFn, calls } = fetchMock([resp429(), resp429(), resp429()]);
  const r = await postJsonRetry("/api/generate", {}, { retries: 2, sleepFn: async () => {}, fetchFn });
  assert.equal(r.ok, false);
  assert.equal(r.status, 429);
  assert.match(r.data.error, /Lim/);
  assert.equal(calls.length, 3); // încercare inițială + 2 reîncercări
});

test("fără retryAfterSeconds → backoff implicit 10s, limitat în fereastra 5–60s", async () => {
  const { fetchFn } = fetchMock([jsonRes(429, {}), jsonRes(200, {})]);
  const marks = [];
  await postJsonRetry("/", {}, { retries: 1, sleepFn: async (ms) => marks.push(ms), fetchFn });
  assert.deepEqual(marks, [10000]);
});

test("retryAfterSeconds uriaș e limitat la 60s; zero/negativ urcă la minimul de 5s", async () => {
  { // limită sus
    const { fetchFn } = fetchMock([jsonRes(429, { retryAfterSeconds: 500 }), jsonRes(200, {})]);
    const marks = [];
    await postJsonRetry("/", {}, { retries: 1, sleepFn: async (ms) => marks.push(ms), fetchFn });
    assert.deepEqual(marks, [60000]);
  }
  { // limită jos
    const { fetchFn } = fetchMock([jsonRes(429, { retryAfterSeconds: -3 }), jsonRes(200, {})]);
    const marks = [];
    await postJsonRetry("/", {}, { retries: 1, sleepFn: async (ms) => marks.push(ms), fetchFn });
    assert.deepEqual(marks, [5000]);
  }
});

test("eroarea de server non-429 nu se reîncearcă", async () => {
  const { fetchFn, calls } = fetchMock([jsonRes(502, { error: "cascade down" })]);
  const r = await postJsonRetry("/", {}, { retries: 2, sleepFn: async () => {}, fetchFn });
  assert.equal(r.status, 502);
  assert.equal(calls.length, 1);
});

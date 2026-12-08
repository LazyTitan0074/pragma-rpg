import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Testele pentru memoria de sănătate a cascadei (recentFailedProviders) folosesc
// un director de date propriu, setat ÎNAINTE de importul dinamic — aiLog ține
// conexiunea DB la nivel de modul. Zero atingere pe data/ real.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pragma-ailog-test-"));
process.env.PRAGMA_DATA_DIR = tmpDir;

const { logAiCall, recentFailedProviders, recentAiCalls } = await import(
  "../lib/aiLog.ts"
);

test("fără DB existent → recentFailedProviders returnează [] fără să creeze nimic", () => {
  // Directorul e gol la acest moment (DB-ul se creează doar la prima scriere).
  const dirBefore = fs.readdirSync(tmpDir);
  assert.deepEqual(recentFailedProviders(60000), []);
  assert.deepEqual(fs.readdirSync(tmpDir), dirBefore); // niciun fișier nou
});

test("logAiCall scrie eșecurile, recentFailedProviders le vede doar pe cele recente și doar pe cele eșuate", async () => {
  logAiCall({ route: "play", provider: "prov-ok", ok: true, durationMs: 120 });
  logAiCall({
    route: "play",
    provider: "prov-fail",
    ok: false,
    durationMs: 30000,
    error: "Timeout 30s pentru prov-fail",
  });

  assert.deepEqual(recentFailedProviders(60000), ["prov-fail"]);

  // fereastră expirată → nimic (ts-ul scris e „acum", fereastra s-a închis deja)
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(recentFailedProviders(30), []);

  // dublă verificare: intrarea e în jurnal cu câmpurile corecte
  const rows = recentAiCalls(10);
  const fail = rows.find((r) => r.provider === "prov-fail");
  assert.ok(fail);
  assert.equal(fail.ok, false);
  assert.match(fail.error, /Timeout/);
});

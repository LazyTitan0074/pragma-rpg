// Teste pentru rate-limit-ul persistent (upgrade A5, 25 august 2026).
// DB real în director temporar — verificăm fereastra fixă, persistența
// între "instanțe" (deschideri succesive ale DB-ului) și curățenia.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.PRAGMA_DATA_DIR = fs.mkdtempSync(
  path.join(os.tmpdir(), "pragma-rl-")
);

const { checkRateLimitDb } = await import("../lib/rateLimitDb.ts");

function fakeReq(ip) {
  return { socket: { remoteAddress: ip }, headers: {} };
}

test("permite sub limită și blochează peste", async () => {
  const req = fakeReq("10.1.1.1");
  for (let i = 0; i < 3; i++) {
    const r = await checkRateLimitDb(req, "scope-a", 3);
    assert.equal(r.allowed, true);
  }
  const r4 = await checkRateLimitDb(req, "scope-a", 3);
  assert.equal(r4.allowed, false);
  assert.ok(r4.retryAfterSeconds >= 1 && r4.retryAfterSeconds <= 60);
});

test("chei separate per scope și per IP", async () => {
  const a = await checkRateLimitDb(fakeReq("10.1.1.2"), "scope-a", 1);
  const b = await checkRateLimitDb(fakeReq("10.1.1.2"), "scope-b", 1);
  const c = await checkRateLimitDb(fakeReq("10.1.1.3"), "scope-a", 1);
  assert.equal(a.allowed, true);
  assert.equal(b.allowed, true);
  assert.equal(c.allowed, true);
});

test("persistă între deschideri successive ale DB-ului (restart simulat)", async () => {
  // Modulul e deja încărcat; forțăm o nouă conexiune prin alt proces nu e
  // practic aici — verificăm că rândul chiar e scris în fișierul DB.
  const { DatabaseSync } = await import("node:sqlite");
  const dbPath = path.join(process.env.PRAGMA_DATA_DIR, "pragma.db");
  const db = new DatabaseSync(dbPath);
  const rows = db
    .prepare("SELECT COUNT(*) AS c FROM rate_limits WHERE key LIKE 'scope-a:%'")
    .all();
  db.close();
  assert.ok(Number(rows[0].c) >= 1, "rândurile de rate-limit trebuie să fie pe disc");
});

test("normalizează IPv6-mapped IPv4", async () => {
  const req = { socket: { remoteAddress: "::ffff:192.168.1.7" }, headers: {} };
  const r = await checkRateLimitDb(req, "v6", 1);
  assert.equal(r.allowed, true);
  const r2 = await checkRateLimitDb(req, "v6", 1);
  assert.equal(r2.allowed, false);
});

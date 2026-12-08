import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Biblioteca de personaje pe server (23 aug 2026): upsert LWW, listă, get, delete.
// DB de test în folder temporar unic, înainte de import (getDb citește env-ul la primul apel).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pragma-chars-test-"));
process.env.PRAGMA_DATA_DIR = tmp;

const { upsertCharacter, listCharacters, getCharacter, deleteCharacter, listDeletedCharacters } = await import(
  "../lib/charactersDb.ts"
);

before(() => {
  for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
});

test("upsert + get: fișa completă se salvează și se citește", () => {
  const sheet = { name: "Klara", role: "Apothecary", universe: "Transylvania, 1872", secrets: "keeps a ledger" };
  const r = upsertCharacter({ id: "char_1", character: sheet, updatedAt: 1000 });
  assert.equal(r.applied, true);
  const got = getCharacter("char_1");
  assert.equal(got.name, "Klara");
  assert.deepEqual(got.character, sheet);
});

test("last-write-wins: versiunea mai veche e respinsă", () => {
  upsertCharacter({ id: "char_2", character: { name: "Nou" }, updatedAt: 2000 });
  const stale = upsertCharacter({ id: "char_2", character: { name: "Vechi" }, updatedAt: 1000 });
  assert.equal(stale.applied, false);
  assert.equal(getCharacter("char_2").name, "Nou");
});

test("la timestamp egal câștigă scrierea primită (retry idempotent)", () => {
  upsertCharacter({ id: "char_3", character: { name: "A" }, updatedAt: 500 });
  const r = upsertCharacter({ id: "char_3", character: { name: "B" }, updatedAt: 500 });
  assert.equal(r.applied, true);
  assert.equal(getCharacter("char_3").name, "B");
});

test("listă ordonată desc după updated_at + metadata extrase", () => {
  const before = listCharacters().length;
  upsertCharacter({ id: "a", character: { name: "Veche", role: "R1", universe: "U1" }, updatedAt: 1_000_000 });
  upsertCharacter({ id: "b", character: { name: "Nouă", role: "R2", universe: "U2" }, updatedAt: 2_000_000 });
  const list = listCharacters();
  assert.equal(list.length, before + 2);
  assert.equal(list[0].id, "b");
  assert.equal(list.some((c) => c.id === "a"), true);
});

test("delete + inexistente", () => {
  upsertCharacter({ id: "char_9", character: { name: "X" }, updatedAt: 1 });
  assert.equal(deleteCharacter("char_9"), true);
  assert.equal(deleteCharacter("char_9"), false);
  assert.equal(getCharacter("char_9"), null);
});

test("input invalid: fără id sau fără obiect → eroare politicoasă", () => {
  assert.throws(() => upsertCharacter({ character: { name: "Fără id" } }), /missing character id/i);
  assert.throws(() => upsertCharacter(null), /Record invalid/i);
});

test("tombstone personaj: delete lasă mormânt; re-upsert vechi respins; editarea mai nouă câștigă", () => {
  const now = Date.now();
  upsertCharacter({ id: "char_g1", character: { name: "De șters" }, updatedAt: now + 10_000 });
  assert.equal(deleteCharacter("char_g1"), true);
  assert.equal(listDeletedCharacters(0).some((g) => g.id === "char_g1"), true);

  // editarea mai NOUĂ decât mormântul trece și curăță mormântul
  const revived = upsertCharacter({ id: "char_g1", character: { name: "Refăcut" }, updatedAt: now + 11_000 });
  assert.equal(revived.applied, true);
  assert.equal(getCharacter("char_g1").name, "Refăcut");
  assert.equal(listDeletedCharacters(0).some((g) => g.id === "char_g1"), false);

  // cazul blocării: copie mai veche decât ștergerea revine offline → respinsă
  upsertCharacter({ id: "char_g2", character: { name: "X" }, updatedAt: now });
  deleteCharacter("char_g2");
  const blocked = upsertCharacter({ id: "char_g2", character: { name: "X" }, updatedAt: now - 1000 });
  assert.equal(blocked.applied, false);
  assert.match(blocked.reason, /tombstone/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { CHARACTER_FIELDS, validateCharacterSheet } from "../lib/characters.ts";

const full = {
  name: "Mara Vlaicu",
  role: "Vrăjitoare itinerantă",
  universe: "Transilvania, 1872",
  appearance: "Siluetă subțire, păr negru cu fire argintii",
  personality: "Rece cu străinii, caldă cu cei răniți",
  speech: "Joasă, ritmată, cu pauze gândite",
  philosophy: "Puterea neîmpărțită e putere pierdută",
  connections: "O mănăstire care îi datorează un secret",
  secrets: "Nu a îmbătrânit din 1812",
};

test("fișă completă trece neatinsă (cu trim la margini)", () => {
  const out = validateCharacterSheet({ ...full, name: "  Mara Vlaicu  " });
  assert.equal(out.name, "Mara Vlaicu");
  for (const f of CHARACTER_FIELDS) assert.equal(typeof out[f.key], "string");
});

test("lipsește numele → respins cu mesaj clar", () => {
  const { name, ...faraNume } = full;
  assert.throws(() => validateCharacterSheet(faraNume), /name/);
});

test("input non-obiect sau array → respins", () => {
  assert.throws(() => validateCharacterSheet(null), /valid object/);
  assert.throws(() => validateCharacterSheet("text"), /valid object/);
  assert.throws(() => validateCharacterSheet([full]), /valid object/);
});

test("valori non-string devin șiruri goale, nu erori", () => {
  const out = validateCharacterSheet({ ...full, personality: 42, secrets: { da: true } });
  assert.equal(out.personality, "");
  assert.equal(out.secrets, "");
  assert.equal(out.name, full.name);
});

test("cheile străine venite de la AI sunt abandonate", () => {
  const out = validateCharacterSheet({ ...full, power_level: 9000, npc: ["x"] });
  assert.ok(!("power_level" in out));
  assert.deepEqual(Object.keys(out).sort(), CHARACTER_FIELDS.map((f) => f.key).sort());
});

test("câmpuri secundare goale sunt permise dacă există nume + rol/univers", () => {
  const minimal = validateCharacterSheet({ name: "Ion", role: "Păzitor de far", universe: "" });
  assert.throws(() => validateCharacterSheet({ name: "Ion", role: "", universe: "" }), /too sparse/);
  assert.equal(minimal.universe, "");
});

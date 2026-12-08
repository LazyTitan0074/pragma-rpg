import { test } from "node:test";
import assert from "node:assert/strict";
import { characterToSillyTavern } from "../lib/sillyTavern.ts";

// SillyTavern Card v2 — 01 sep 2026

test("characterToSillyTavern: fișă completă Lara → card v2 valid", () => {
  const card: any = characterToSillyTavern({
    name: "Lara Voss",
    role: "Directoare de facultate",
    universe: "București, 2026",
    appearance: "Înaltă, păr negru, autoritate calmă",
    personality: "Disciplinată, protectoare, fermă",
    speech: "Nu ridică vocea. Vorbește rar și precis.",
    philosophy: "Disciplina e grijă.",
    connections: "Alex — student, relație tensionată",
    secrets: "Își asumă prea multe, nu cere ajutor",
    age_range: "30-45",
  });
  assert.equal(card.spec, "chara_card_v2");
  assert.equal(card.spec_version, "2.0");
  assert.equal(card.data.name, "Lara Voss");
  assert.match(card.data.description, /Role: Directoare/);
  assert.match(card.data.description, /Age: 30-45/);
  assert.match(card.data.description, /București/);
  assert.match(card.data.scenario, /București/);
  assert.match(card.data.mes_example, /Nu ridică vocea/);
  assert.equal(card.data.character_book.entries[0].content, "Își asumă prea multe, nu cere ajutor");
  assert.equal(card.data.extensions.pragma.original.name, "Lara Voss");
});

test("characterToSillyTavern: câmpuri lipsă → fallback curat", () => {
  const empty: any = characterToSillyTavern({});
  assert.equal(empty.data.name, "Anon");
  assert.match(empty.data.scenario, /You meet Anon/);
  assert.equal(empty.data.character_book.entries.length, 0);

  const minimal: any = characterToSillyTavern({ name: "X" });
  assert.equal(minimal.data.name, "X");
  assert.ok(minimal.data.description.length > 0);
});

test("characterToSillyTavern: valori non-string nu aruncă", () => {
  assert.doesNotThrow(() => characterToSillyTavern({ name: null as any, role: 42 as any }));
  assert.doesNotThrow(() => characterToSillyTavern(null as any));
});

test("characterToSillyTavern: first_mes conține numele și nu e gol", () => {
  const c: any = characterToSillyTavern({ name: "Lara", appearance: "Înaltă" });
  assert.match(c.data.first_mes, /Lara/);
  assert.ok(c.data.first_mes.length > 10);
});

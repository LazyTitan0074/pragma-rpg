import { test } from "node:test";
import assert from "node:assert/strict";
import { MATURITY_LEVELS, maturityLabel, buildMaturityRules, buildPrompt } from "../lib/prompt.ts";

test("nivelurile definite: exact 13/16/18/21, etichete coerente", () => {
  assert.deepEqual(MATURITY_LEVELS.map((m) => m.id), ["13", "16", "18", "21"]);
  assert.deepEqual(MATURITY_LEVELS.map((m) => maturityLabel(m.id)), ["13+", "16+", "18+", "21+"]);
});

test("id necunoscut sau lipsă → regulile de 18+ (comportamentul istoric)", () => {
  assert.equal(buildMaturityRules("altceva"), buildMaturityRules("18"));
  assert.equal(buildMaturityRules(undefined), buildMaturityRules("18"));
  assert.equal(maturityLabel("x"), "18+");
});

test("13+ interzice sexualitatea și gorele explicit", () => {
  const r = buildMaturityRules("13");
  assert.match(r, /ZERO sexuality/);
  assert.match(r, /ZERO gore/);
  assert.doesNotMatch(r, /mature\/adult scenes/);
});

test("16+ permite violență moderată dar nu scene explicite", () => {
  const r = buildMaturityRules("16");
  assert.match(r, /Moderate descriptive violence/);
  assert.match(r, /no explicit sex scenes/);
});

test("18+ păstrează limitele absolute istorice", () => {
  const r = buildMaturityRules("18");
  assert.match(r, /rape scenes portrayed as positive/);
  assert.match(r, /school\/high-school settings/);
});

test("21+ adaugă groaza extremă peste limitele absolute", () => {
  const r = buildMaturityRules("21");
  assert.match(r, /Cosmic and bodily horror|body horror/);
  assert.match(r, /rape scenes portrayed as positive/);
});

test("buildPrompt injectează regulile nivelului ales", () => {
  const p13 = buildPrompt({ name: "X" }, "mister", "scurta", "13");
  const p21 = buildPrompt({ name: "X" }, "brutal", "scurta", "21");
  assert.match(p13, /ZERO sexuality/);
  assert.doesNotMatch(p13, /body horror/);
  assert.match(p21, /Cosmic and bodily horror|body horror/);
});

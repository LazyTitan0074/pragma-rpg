import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPortraitPrompt } from "../lib/prompt.ts";

// Portrete AI (26 august 2026): promptul imaginii e constrâns SFW și
// compune doar câmpurile relevante din fișă.

test("buildPortraitPrompt: include fișa și constrângerile SFW de portret", () => {
  const p = buildPortraitPrompt({
    name: "Mara Vlaicu",
    role: "vrăjitoare itinerantă",
    universe: "Transilvania, 1872",
    appearance: "Păr negru, ochi verzi, cicatrice peste sprânceană",
    personality: "calculată, fermă, cu umor sec",
  });
  assert.match(p, /Character name: Mara Vlaicu/);
  assert.match(p, /Role: vrăjitoare itinerantă/);
  assert.match(p, /Setting: Transilvania, 1872/);
  assert.match(p, /cicatrice peste sprânceană/);
  assert.match(p, /umor sec/);
  assert.match(p, /Safe-for-work/i);
  assert.match(p, /head and shoulders/i);
  assert.match(p, /No text, no watermarks/i);
});

test("buildPortraitPrompt: câmpuri lipsă → fallback misterios; text lung e trunchiat", () => {
  const empty = buildPortraitPrompt({});
  assert.match(empty, /mysterious wanderer/i);

  const long = buildPortraitPrompt({
    name: "X".repeat(500),
    appearance: "Y".repeat(500),
  });
  // fiecare câmp e plafonat la 400 de caractere în promptul final
  const nameLine = long.split("\n").find((l) => l.startsWith("Character name:")) || "";
  assert.ok(nameLine.length < 430);

  // valorile non-string nu aruncă
  assert.doesNotThrow(() => buildPortraitPrompt({ name: null, role: 42 }));
});

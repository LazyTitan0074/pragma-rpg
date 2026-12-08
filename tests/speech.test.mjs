import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForSpeech, pickNewDmText, voiceParamsForSpeaker, detectSpeaker } from "../lib/speech.ts";

// Voce (26 august 2026): helperi puri pentru citirea replicilor DM-ului.

test("cleanForSpeech: scoate marcajele markdown, emoji-urile și comprimă spațiile", () => {
  assert.equal(cleanForSpeech("**Bold** și *italic* dispar"), "Bold și italic dispar");
  assert.equal(cleanForSpeech("Codul `x = 1` rămâne citibil"), "Codul x = 1 rămâne citibil");
  assert.equal(cleanForSpeech("```\ncod întreg\n``` se sare"), "se sare");
  assert.equal(cleanForSpeech("## Titlu curat"), "Titlu curat");
  assert.equal(cleanForSpeech("🎙️ Emoji-uri 🔊 dispar complet"), "Emoji-uri dispar complet");
  assert.equal(cleanForSpeech("  spații   multiple\t\tcurățate  "), "spații multiple curățate");
  assert.equal(cleanForSpeech(null), "");
  assert.equal(cleanForSpeech(undefined), "");
});

test("pickNewDmText: vorbește doar ultima replică GM după exact o adăugare", () => {
  const history = [
    { role: "user", text: "act one" },
    { role: "model", text: "The DM answers." },
  ];
  // nimic vorbit încă → două replici noi deodată (restaurare) → tăcere
  assert.equal(pickNewDmText(history, 0), null);
  // exact o replică nouă, de la model → se citește
  const next = [...history, { role: "user", text: "act two" }, { role: "model", text: "Continuarea poveștii." }];
  assert.equal(pickNewDmText(next, 4), null); // contor nealiniat (nimic nou)
  assert.equal(pickNewDmText(next, 3), "Continuarea poveștii."); // exact o replică nouă
});

test("pickNewDmText: niciodată mesajele jucătorului sau goluri; input invalid → null", () => {
  assert.equal(pickNewDmText([{ role: "user", text: "doar eu" }], 0), null);
  assert.equal(pickNewDmText([{ role: "player", text: "rol alternativ" }], 0), null);
  assert.equal(pickNewDmText([{ role: "model", text: "   " }], 0), null);
  assert.equal(pickNewDmText([{ role: "model", text: "" }], 0), null);
  assert.equal(pickNewDmText("nu e listă", 0), null);
  assert.equal(pickNewDmText(undefined, 5), null);
});

test("voiceParamsForSpeaker: pitch/rate determinist per nume, în interval", () => {
  const a = voiceParamsForSpeaker("Lara");
  const b = voiceParamsForSpeaker("Lara");
  const c = voiceParamsForSpeaker("Alex");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.pitch >= 0.85 && a.pitch <= 1.15);
  assert.ok(a.rate >= 0.92 && a.rate <= 1.08);
  assert.ok(voiceParamsForSpeaker(null).pitch >= 0.85);
  assert.ok(voiceParamsForSpeaker("").rate >= 0.92);
});

test("detectSpeaker: găsește NPC-ul care vorbește în text", () => {
  const npcs = [{ name: "Lara" }, { name: "Alex" }, { nume: "Mira" }];
  assert.equal(detectSpeaker("Lara: Hello", npcs), "Lara");
  assert.equal(detectSpeaker("**Alex** says hi", npcs), "Alex");
  assert.equal(detectSpeaker("— Mira intră", npcs), "Mira");
  assert.equal(detectSpeaker("Nimeni cunoscut aici", npcs), null);
  assert.equal(detectSpeaker("hello", []), null);
  assert.equal(detectSpeaker("hello", null), null);
});

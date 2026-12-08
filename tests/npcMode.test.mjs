import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, buildGameMasterSystemText, resolveProtagonistName, resolvePlayedSheet } from "../lib/prompt.ts";

// Punctul 4 — Modul NPC: fișa activă devine personajul central al poveștii
// (NPC jucat de DM), iar utilizatorul joacă un protagonist separat, opțional.

const NPC = { name: "Lara Enache", role: "Directoarea facultății", universe: "București, azi" };
const PROTAGONIST = { name: "Alex", role: "Student în anul II" };
const CAMPANIE = {
  title: "Semestrul ascuns",
  setting: "O facultate din București",
  tone: "Dramă academică",
  premise: "Anul universitar începe cu un zvon despre bursa principală.",
  lore: "Bursa depinde de o singură semnătură.",
  npcs: [{ name: "Lara Enache", role: "Directoare" }],
  mechanics: ["Reputație"],
  missions: [{ title: "Săptămâna întâii", difficulty: "mediu", description: "Prima întâlnire." }],
};

test("buildPrompt normal (fără mod NPC) rămâne neschimbat — fără marcaje de NPC", () => {
  const p = buildPrompt(NPC, "slice_of_life", "scurta", "18");
  assert.doesNotMatch(p, /NPC MODE ACTIVE/);
  assert.match(p, /around this central character/);
});

// Fix 24 august 2026: în modul normal cadrarea jucătorului e EXPLICITĂ — altfel
// premisa poate ieși la persoana a III-a sau cu un protagonist inventat.
test("buildPrompt normal: cadrare explicită PLAYER CHARACTER MODE (premisă la persoana a II-a)", () => {
  for (const length of ["scurta", "lunga", "sandbox"]) {
    const p = buildPrompt(NPC, "slice_of_life", length, "18");
    assert.match(p, /PLAYER CHARACTER MODE/, `lipsește cadrarea pentru length=${length}`);
    assert.match(p, /The player personally plays the character in the sheet below/);
    assert.match(p, /never invent a separate protagonist/);
    assert.doesNotMatch(p, /NPC MODE ACTIVE/);
  }
});

test("buildPrompt mod NPC: NU primește cadrarea PLAYER CHARACTER MODE", () => {
  const p = buildPrompt(NPC, "slice_of_life", "scurta", "18", { npcMode: true, protagonist: PROTAGONIST });
  assert.doesNotMatch(p, /PLAYER CHARACTER MODE/);
  assert.match(p, /NPC MODE ACTIVE/);
});

// Fix 24 august (seara): interdicția explicită a fișei ca actor terț + premisa
// din schemă scrisă către personaj — cazul real „Lara îți dă cheile" → substitut inventat.
test("buildPrompt normal: interzice fișa în persoana a III-a spre jucător (exemplu greșit/drept)", () => {
  const p = buildPrompt(NPC, "mister", "sandbox", "18");
  assert.match(p, /FORBIDDEN: writing this character in third person as an actor toward the player/);
  assert.match(p, /never a stand-in for this character/);
  assert.match(p, /never this character in third person\)/); // descrierea câmpului "premise"
});

test("buildGameMasterSystemText: IDENTITY LOCK prezent în ambele moduri", () => {
  const simplu = buildGameMasterSystemText({ campaign: CAMPANIE, character: NPC, maturity: "16" });
  assert.match(simplu, /IDENTITY LOCK: the player IS this character/);
  assert.match(simplu, /NEVER invent a substitute or stand-in for them/);
  const npc = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    protagonist: PROTAGONIST,
    npcMode: true,
    maturity: "18",
  });
  assert.match(npc, /IDENTITY LOCK: the player IS this character/);
});

test("buildPrompt mod NPC cu protagonist: fișa devine NPC, protagonistul apare separat", () => {
  const p = buildPrompt(NPC, "slice_of_life", "sandbox", "18", { npcMode: true, protagonist: PROTAGONIST });
  assert.match(p, /NPC MODE ACTIVE/);
  assert.match(p, /story's CENTRAL CHARACTER/);
  assert.match(p, /PROTAGONIST/);
  assert.match(p, /"Alex"/);
  assert.match(p, /their own agenda, will and secrets/);
});

test("buildPrompt mod NPC fără protagonist: fallback generic explicit", () => {
  const p = buildPrompt(NPC, "mister", "scurta", "13", { npcMode: true });
  assert.match(p, /NPC MODE ACTIVE/);
  assert.match(p, /has NOT defined a protagonist sheet yet/);
  assert.doesNotMatch(p, /"Alex"/);
});

test("buildGameMasterSystemText normal: jucătorul rămâne fișa activă (comportament istoric)", () => {
  const s = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    maturity: "16",
  });
  assert.match(s, /The player is Lara Enache/);
  assert.doesNotMatch(s, /THE STORY'S CENTRAL CHARACTER/);
  assert.match(s, /CONTENT LEVEL CHOSEN BY THE PLAYER/);
});

test("buildGameMasterSystemText mod NPC: protagonistul e jucat, fișa centrală devine bloc de NPC", () => {
  const s = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    protagonist: PROTAGONIST,
    npcMode: true,
    maturity: "18",
  });
  assert.match(s, /The player is Alex/);
  assert.match(s, /THE STORY'S CENTRAL CHARACTER \(MAIN NPC/);
  assert.match(s, /"Lara Enache"/);
  // profilul jucat conține fișa protagonistului, nu a NPC-ului
  assert.match(s, /"role": "Student în anul II"/);
});

test("buildGameMasterSystemText mod NPC fără protagonist: nume generic + notă de conturare", () => {
  const s = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    npcMode: true,
    maturity: "21",
    summary: "Alex a promis că va găsi dosarul.",
  });
  assert.match(s, /The player is Main Character/);
  assert.match(s, /Shape them subtly/);
  assert.match(s, /SUMMARY OF PREVIOUS EVENTS/);
});

test("resolveProtagonistName: nume curat, gol sau obiect lipsă → generic", () => {
  assert.equal(resolveProtagonistName({ name: "  Ioana  " }), "Ioana");
  assert.equal(resolveProtagonistName({ name: "" }), "Main Character");
  assert.equal(resolveProtagonistName(null), "Main Character");
});

// ── Fixuri 24 august 2026 ────────────────────────────────────────────────

test("FIX: resolvePlayedSheet — mod NPC fără protagonist => null, NICIODATĂ NPC-ul central", () => {
  assert.equal(resolvePlayedSheet({ character: NPC, protagonist: null, npcMode: true }), null);
  assert.equal(resolvePlayedSheet({ character: NPC, protagonist: {}, npcMode: true }), null);
  assert.equal(resolvePlayedSheet({ character: NPC, npcMode: true }), null);
});

test("FIX: resolvePlayedSheet — fără mod NPC => fișa activă; cu fișă => protagonistul", () => {
  assert.equal(resolvePlayedSheet({ character: NPC, npcMode: false }), NPC);
  assert.equal(resolvePlayedSheet({ character: null, npcMode: false }), null);
  assert.equal(resolvePlayedSheet({ character: NPC, protagonist: PROTAGONIST, npcMode: true }), PROTAGONIST);
});

test("FIX: buildPrompt mod NPC interzice duplicarea personajului central în npcs", () => {
  const p = buildPrompt(NPC, "slice_of_life", "scurta", "18", { npcMode: true, protagonist: PROTAGONIST });
  assert.match(p, /Do NOT include this central character in the campaign's npcs array/);
  const pSandbox = buildPrompt(NPC, "slice_of_life", "sandbox", "18", { npcMode: true });
  assert.match(pSandbox, /Do NOT include this central character/);
});

test("FIX: buildGameMasterSystemText — NPC-ul central apare exact o dată (eliminat din lista secundară)", () => {
  // fixture-ul CAMPANIE o conține deja pe Lara și în campaign.npcs — trebuie filtrată acolo
  const s = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    protagonist: PROTAGONIST,
    npcMode: true,
    maturity: "18",
  });
  assert.equal(s.split("Lara Enache").length - 1, 1, "fișa centrală trebuie să apară o singură dată");
  // fără mod NPC, lista rămâne neatinsă (comportament istoric): fișa + „The player
  // is Lara Enache" + lista secundară + regula de agenție („into Lara Enache's mouth")
  // = 4 apariții
  const sNormal = buildGameMasterSystemText({ campaign: CAMPANIE, character: NPC, maturity: "18" });
  assert.equal(sNormal.split("Lara Enache").length - 1, 4);
});

// ── Îmbunătățiri 24 august 2026: agenția protagonistului + pacing ──

test("IMBUNĂTĂȚIRE: regula anti-marionetă există în ambele moduri (niciodată decizii în gura jucătorului)", () => {
  const sNpc = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    protagonist: PROTAGONIST,
    npcMode: true,
    maturity: "18",
  });
  assert.match(sNpc, /AGENCY \(never puppet the player\)/);
  assert.match(sNpc, /never decide, narrate or put words into Alex's mouth/);

  const sNormal = buildGameMasterSystemText({ campaign: CAMPANIE, character: NPC, maturity: "18" });
  assert.match(sNormal, /AGENCY \(never puppet the player\)/);
  assert.match(sNormal, /put words into Lara Enache's mouth/);
});

test("IMBUNĂTĂȚIRE: pacing offscreen pentru NPC-ul central doar în modul NPC", () => {
  const sNpc = buildGameMasterSystemText({
    campaign: CAMPANIE,
    character: NPC,
    protagonist: PROTAGONIST,
    npcMode: true,
    maturity: "18",
  });
  assert.match(sNpc, /PACING: when they are NOT in a scene/);

  const sNormal = buildGameMasterSystemText({ campaign: CAMPANIE, character: NPC, maturity: "18" });
  assert.doesNotMatch(sNormal, /PACING:/);
});

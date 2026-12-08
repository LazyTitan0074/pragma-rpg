import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SUMMARIZE_AFTER_MESSAGES,
  KEEP_RECENT_MESSAGES,
  splitForSummarization,
  formatTranscript,
  sanitizeBible,
  formatBible,
} from "../lib/storyMemory.ts";

const msg = (i) => ({ role: i % 2 === 0 ? "user" : "model", text: `mesaj ${i}` });
const makeHistory = (n) => Array.from({ length: n }, (_, i) => msg(i));

test("pragurile lărgite la 23 aug sunt încuiate (decizie: pierdere mai rară)", () => {
  assert.equal(SUMMARIZE_AFTER_MESSAGES, 60);
  assert.equal(KEEP_RECENT_MESSAGES, 24);
});

test("sub prag => null (nu se sumarizează)", () => {
  assert.equal(splitForSummarization(makeHistory(SUMMARIZE_AFTER_MESSAGES)), null);
  assert.equal(splitForSummarization([]), null);
});

test("peste prag => older + recent, fără pierderi și fără suprapuneri", () => {
  const total = SUMMARIZE_AFTER_MESSAGES + 5;
  const result = splitForSummarization(makeHistory(total));
  assert.notEqual(result, null);
  assert.equal(result.older.length, total - KEEP_RECENT_MESSAGES);
  assert.equal(result.recent.length, KEEP_RECENT_MESSAGES);
  assert.deepEqual(
    [...result.older, ...result.recent].map((m) => m.text),
    makeHistory(total).map((m) => m.text)
  );
});

test("prag exact +1 => tot ce depășește fereastra recentă e comprimat", () => {
  const result = splitForSummarization(makeHistory(SUMMARIZE_AFTER_MESSAGES + 1));
  assert.equal(result.older.length, SUMMARIZE_AFTER_MESSAGES + 1 - KEEP_RECENT_MESSAGES);
  assert.equal(result.recent.length, KEEP_RECENT_MESSAGES);
});

test("input invalid => null, nu aruncă excepție", () => {
  assert.equal(splitForSummarization(null), null);
  assert.equal(splitForSummarization("text"), null);
});

test("formatTranscript etichetează corect rolurile", () => {
  const out = formatTranscript([
    { role: "user", text: "Intri în clasă." },
    { role: "model", text: "Profesoara se uită spre tine." },
    { role: "player", text: "Salut!" },
  ]);
  assert.match(out, /PLAYER: Intri în clasă\./);
  assert.match(out, /GAME MASTER: Profesoara se uită/);
  assert.match(out, /PLAYER: Salut!/);
});

// ── Biblia poveștii (punctul C) ──

const BIBLE_VALIDA = {
  decizii: ["Ai promis planul de cercetare până vineri."],
  npcs: [{ nume: "Lara", cine: "directoarea", relatie: "tranzacțională" }],
  promisiuni_secrete: [{ text: "Planul de cercetare", stare: "activă" }],
  obiecte: [{ nume: "Telefonul vechi", descriere: "cu un număr notat", stare: "deținut" }],
  fire_deschise: ["Dosarul de compromis dispărut."],
};

test("sanitizeBible: fișa validă trece intactă", () => {
  const b = sanitizeBible(BIBLE_VALIDA);
  assert.deepEqual(b, BIBLE_VALIDA);
});

test("sanitizeBible: gunoaiele venite de la AI sunt curate, nu aruncate", () => {
  const b = sanitizeBible({
    decizii: [42, null, "decizie reală"],
    npcs: [{ nume: "" }, { nume: "Lara" }, "text simplu"],
    promisiuni_secrete: [{ text: "promisiune" }],
    obiecte: [{ nume: "Cheia", descriere: 7, stare: null }],
    fire_deschise: [],
    extra_extern: "abandonat",
  });
  assert.equal(b.decizii[0], "decizie reală");
  assert.equal(b.npcs.length, 2); // {nume:"Lara"} + string-ul simplu convertit
  assert.equal(b.npcs[1].nume, "text simplu");
  assert.deepEqual(b.promisiuni_secrete, [{ text: "promisiune", stare: "" }]);
  assert.deepEqual(b.obiecte, [{ nume: "Cheia", descriere: "", stare: "" }]);
});

test("sanitizeBible: input gol sau non-obiect => null (nu biblie goală)", () => {
  assert.equal(sanitizeBible(null), null);
  assert.equal(sanitizeBible("text"), null);
  assert.equal(sanitizeBible({ decizii: [], npcs: [], promisiuni_secrete: [], obiecte: [], fire_deschise: [] }), null);
  assert.equal(sanitizeBible({ decizii: [""], extra: true }), null);
});

// 23 aug: pipeline-ul AI scrie în engleză — cheile EN se mapează pe cele canonice RO.
test("sanitizeBible: acceptă cheile englezești ale pipeline-ului EN", () => {
  const b = sanitizeBible({
    decisions: ["You promised the research plan by Friday."],
    npcs: [{ name: "Lara", who: "the dean", relation: "transactional" }],
    promises_secrets: [{ text: "The research plan", status: "active" }],
    items: [{ name: "The old phone", description: "with a noted number", status: "held" }],
    open_threads: ["The missing compromise file."],
  });
  assert.deepEqual(b, {
    decizii: ["You promised the research plan by Friday."],
    npcs: [{ nume: "Lara", cine: "the dean", relatie: "transactional" }],
    promisiuni_secrete: [{ text: "The research plan", stare: "activă" }],
    obiecte: [{ nume: "The old phone", descriere: "with a noted number", stare: "deținut" }],
    fire_deschise: ["The missing compromise file."],
  });
});

test("sanitizeBible: valorile de stare EN se voltajează pe canonicele RO; cele necunoscute/RO trec neatinse", () => {
  const b = sanitizeBible({
    promises_secrets: [
      { text: "A", status: "fulfilled" },
      { text: "B", status: "revealed" },
      { text: "C", stare: "activă" },
      { text: "D", stare: "amânată de jucător" },
      { text: "E", status: "" },
    ],
    items: [
      { name: "X", status: "lost" },
      { name: "Y", status: "wanted" },
      { name: "Z", stare: "deținut" },
      { name: "W", stare: "în depozit" },
    ],
  });
  assert.deepEqual(
    b.promisiuni_secrete.map((p) => p.stare),
    ["împlinită", "dezvăluită", "activă", "amânată de jucător", ""]
  );
  assert.deepEqual(
    b.obiecte.map((o) => o.stare),
    ["pierdut", "dorit", "deținut", "în depozit"]
  );
});

test("formatBible: randează secțiunile cu etichete și stări", () => {
  const out = formatBible(BIBLE_VALIDA);
  assert.match(out, /DECISIONS MADE:/);
  assert.match(out, /- Lara \(directoarea\) — relationship: tranzacțională/);
  assert.match(out, /PROMISES AND SECRETS:/);
  assert.match(out, /\[activă\]/);
  assert.match(out, /- Telefonul vechi \(cu un număr notat\) \[deținut\]/);
  assert.match(out, /OPEN THREADS:/);
});

test("formatBible: secțiunile goale lipsesc; biblia goală => null", () => {
  const out = formatBible({ decizii: ["una singură"] });
  assert.match(out, /DECISIONS MADE:/);
  assert.doesNotMatch(out, /NPCS MET:/);
  assert.equal(formatBible(null), null);
});

// ── Îmbunătățiri 24 august 2026: stările evolutive (NPC central + protagonist) ──

test("sanitizeBible: secțiunile evolutive EN se mapatează pe canonicele RO", () => {
  const b = sanitizeBible({
    decisions: ["You signed her contract."],
    central_npc: {
      name: "Dr. Lara Voss",
      mood_toward_you: "intrigued, cautiously approving",
      agenda_progress: "halfway to securing the rector's seat",
      revealed_secrets: ["she keeps a ledger", "she buried the scandal"],
      last_interaction: "you brought her the K-7 file",
    },
    protagonist: {
      wounds: ["bruised ribs from the archive fall"],
      resources: ["the borrowed badge", "Kessler's file"],
      reputation: "known as the dean's new favorite",
      obligations: ["owes Tomas the truth"],
    },
  });
  assert.deepEqual(b.npc_central, {
    nume: "Dr. Lara Voss",
    dispozitie: "intrigued, cautiously approving",
    stadiu_agenda: "halfway to securing the rector's seat",
    secrete_dezvaluite: ["she keeps a ledger", "she buried the scandal"],
    ultima_interactiune: "you brought her the K-7 file",
  });
  assert.deepEqual(b.protagonist_ledger, {
    ranuri: ["bruised ribs from the archive fall"],
    resurse: ["the borrowed badge", "Kessler's file"],
    reputatie: "known as the dean's new favorite",
    obligatiuni: ["owes Tomas the truth"],
  });
});

test("sanitizeBible: secțiunile evolutive goale sau corupte dispar complet", () => {
  const b = sanitizeBible({
    decisions: ["Una singură."],
    central_npc: { name: "", mood_toward_you: "", agenda_progress: null, revealed_secrets: [], last_interaction: "" },
    protagonist: "gunoi de tip string",
  });
  assert.equal(b.npc_central, undefined);
  assert.equal(b.protagonist_ledger, undefined);

  const doarGol = sanitizeBible({ central_npc: { name: "X" }, protagonist: { wounds: [] } });
  // conținut parțial valid rămâne; secțiunea cu ceva util nu se aruncă
  assert.equal(doarGol.npc_central.nume, "X");
  assert.equal(doarGol.protagonist_ledger, undefined);
});

test("formatBible: randează starea NPC-ului central și a protagonistului când există", () => {
  const out = formatBible({
    decizii: ["Ai semnat contractul."],
    npc_central: {
      nume: "Lara",
      dispozitie: "amuzată, vigilentă",
      stadiu_agenda: "a obținut voturile necesare",
      secrete_dezvaluite: ["dosarele de compromis"],
      ultima_interactiune: "cina de la rectorat",
    },
    protagonist_ledger: {
      ranuri: ["coaste vânătate"],
      resurse: ["legitimația împrumutată"],
      reputatie: "favoritul nou al decanului",
      obligatiuni: ["i datorează Anei o favoare"],
    },
  });
  assert.match(out, /THE CENTRAL CHARACTER'S STATE/);
  assert.match(out, /- Name: Lara/);
  assert.match(out, /- Mood toward you: amuzată, vigilentă/);
  assert.match(out, /- Agenda progress: a obținut voturile necesare/);
  assert.match(out, /- Secrets already revealed to you: dosarele de compromis/);
  assert.match(out, /YOUR OWN STATE:/);
  assert.match(out, /- Wounds & conditions: coaste vânătate/);
  assert.match(out, /- Reputation: favoritul nou al decanului/);
});

test("formatBible: biblia veche fără secțiuni evolutive rămâne identică (zero rupturi)", () => {
  const out = formatBible(BIBLE_VALIDA);
  assert.doesNotMatch(out, /THE CENTRAL CHARACTER'S STATE:/);
  assert.doesNotMatch(out, /YOUR OWN STATE:/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildChronicleSystemText,
  buildChronicleBeatsSystemText,
  buildChronicleFusionSystemText,
  parseChronicle,
} from "../lib/prompt.ts";
import {
  chronicleToMarkdown,
  chronicleToPrintHtml,
} from "../lib/exporters.ts";
import { splitMessagesIntoChunks, chronicleFingerprint, isChronicleFresh, sanitizeSavedChronicle } from "../lib/storyMemory.ts";

// Cronica campaniei (26 august 2026): builder de sistem + parser tolerant +
// exporter-e .md/PDF. Totul pur, fără rețea.

const campaign = {
  title: "The Glass Abbey",
  premise: "A ruined abbey hides a merchant's secret.",
  setting: "Dark fantasy",
  tone: "Gothic",
  maturity_rating: "18+",
};

test("buildChronicleSystemText: cadru complet, persoana a II-a, fidelitate la transcript", () => {
  const text = buildChronicleSystemText({
    campaign,
    playerLabel: "Lara Voss",
    centralLabel: "",
  });
  assert.match(text, /chronicler/i);
  assert.match(text, /"The Glass Abbey"/);
  assert.match(text, /A ruined abbey hides a merchant's secret\./);
  assert.match(text, /plays Lara Voss/);
  assert.match(text, /second person/i);
  assert.match(text, /NEVER invent major new events/);
  assert.match(text, /Line 1:/); // contractul titlu-pe-prima-linie
});

test("buildChronicleSystemText: mod NPC marchează NPC-ul central; campanie lipsă degrada politicos", () => {
  const withNpc = buildChronicleSystemText({
    campaign: null,
    playerLabel: "Alex",
    centralLabel: "Dr. Lara Voss",
  });
  assert.match(withNpc, /Dr\. Lara Voss is the central NPC/);
  assert.match(withNpc, /\(untitled\)/);

  const minimal = buildChronicleSystemText({ campaign: null, playerLabel: "the protagonist" });
  assert.ok(!/central NPC/.test(minimal));
});

test("parseChronicle: prima linie devine titlu, restul corp", () => {
  const parsed = parseChronicle(
    "The Night at Glass Abbey\n\nYou arrived at dusk. The bells were silent.\n\nNothing stirred."
  );
  assert.equal(parsed.title, "The Night at Glass Abbey");
  assert.equal(parsed.body, "You arrived at dusk. The bells were silent.\n\nNothing stirred.");
});

test("parseChronicle: garduri markdown, titlu cu #, și răspuns fără linie-titlu", () => {
  const fenced = parseChronicle('```markdown\n# Titled Story\n\nProza aici.\n```');
  assert.equal(fenced.title, "Titled Story");
  assert.equal(fenced.body, "Proza aici.");

  // prima linie e o frază lungă (nu titlu) → totul rămâne în corp, titlu generic
  const noTitle = parseChronicle(
    "You walked into the abbey and the doors slammed shut behind you with finality.\n\nMore prose."
  );
  assert.equal(noTitle.title, "The session chronicle");
  assert.match(noTitle.body, /doors slammed shut/);
  assert.throws(() => parseChronicle(""), /Empty chronicle/);
});

test("splitMessagesIntoChunks: 10 scurte intr-o singura bucata; 50 lungi in mai multe", () => {
  const small = Array.from({ length: 10 }, (_, i) => ({ role: "user", text: "hello " + i }));
  assert.equal(splitMessagesIntoChunks(small).length, 1);

  // 40 mesaje x 2000 chars (~80k chars) -> 10 bucati a ~8000 chars (~2000 tok, intra pe Groq)
  const big = Array.from({ length: 40 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    text: "x".repeat(2000),
  }));
  const chunks = splitMessagesIntoChunks(big);
  assert.ok(chunks.length > 1);
  for (const ch of chunks) {
    const len = ch.reduce((s, m) => s + m.text.length, 0);
    assert.ok(len <= 10000, `bucata prea mare: ${len}`);
  }
  // niciun mesaj pierdut (40 mesaje incap exact in 10 bucati, fara esantionare)
  assert.equal(chunks.flat().length, 40);
});

test("splitMessagesIntoChunks: sesiune uriasa e plafonata la 10 bucati (prima+ultima pastrate)", () => {
  const huge = Array.from({ length: 200 }, (_, i) => ({ role: "user", text: `msg${i}-` + "y".repeat(8000) }));
  const chunks = splitMessagesIntoChunks(huge);
  assert.equal(chunks.length, 10);
  assert.match(chunks[0][0].text, /^msg0-/);
  const lastChunk = chunks[chunks.length - 1];
  assert.match(lastChunk[lastChunk.length - 1].text, /^msg199-/);
});

test("buildChronicleBeatsSystemText: beats dense, overlap, fără proză", () => {
  const text = buildChronicleBeatsSystemText({
    campaign,
    playerLabel: "Lara Voss",
    centralLabel: "",
    partIndex: 1,
    partCount: 3,
    overlapTail: "PLAYER: I open the door.",
  });
  assert.match(text, /part 2 of 3/);
  assert.match(text, /DENSE EVENT BEATS/);
  assert.match(text, /numbered list/);
  assert.match(text, /TAIL OF THE PREVIOUS PART/);
  assert.match(text, /I open the door/);
  assert.match(text, /NEVER invent events/);
  assert.ok(!/flowing paragraphs/.test(text));

  const noOverlap = buildChronicleBeatsSystemText({
    campaign: null, playerLabel: "Alex", partIndex: 0, partCount: 2,
  });
  assert.ok(!/TAIL OF THE PREVIOUS PART/.test(noOverlap));
});

test("buildChronicleFusionSystemText: o singură trecere stilistică peste beats", () => {
  const text = buildChronicleFusionSystemText({
    baseSystem: "BASE",
    partials: ["1. The door opened.", "1. She entered."],
  });
  assert.match(text, /BASE/);
  assert.match(text, /BEATS PART 1/);
  assert.match(text, /BEATS PART 2/);
  assert.match(text, /4 to 8 flowing paragraphs/);
});

test("chronicleFingerprint + isChronicleFresh: memoizare pe transcript (P3)", () => {
  const msgs = [
    { role: "user", text: "Hello" },
    { role: "model", text: "Hi there." },
  ];
  const fp = chronicleFingerprint(msgs);
  assert.equal(fp.count, 2);
  assert.equal(fp.tail, "Hi there.");
  const saved = { title: "T", body: "B", messages: 2, tail: "Hi there." };
  assert.equal(isChronicleFresh(saved, msgs), true);
  // a crescut transcriptul → expirată
  assert.equal(isChronicleFresh(saved, [...msgs, { role: "user", text: "More" }]), false);
  // același număr, coadă diferită → expirată
  assert.equal(isChronicleFresh(saved, [msgs[0], { role: "model", text: "Altceva" }]), false);
  // gunoi → nu e proaspătă, nu crapă
  assert.equal(isChronicleFresh(null, msgs), false);
  assert.equal(isChronicleFresh({}, msgs), false);
  assert.equal(isChronicleFresh({ title: "T" }, msgs), false);
});

test("sanitizeSavedChronicle: validă trece, restul null", () => {
  const good = sanitizeSavedChronicle({ title: " T ", body: "B", messages: 3, tail: "x", model: "m", updatedAt: "u" });
  assert.deepEqual(good, { title: "T", body: "B", messages: 3, tail: "x", model: "m", updatedAt: "u" });
  assert.equal(sanitizeSavedChronicle(null), null);
  assert.equal(sanitizeSavedChronicle({}), null);
  assert.equal(sanitizeSavedChronicle({ title: "T" }), null);
  assert.equal(sanitizeSavedChronicle("text"), null);
});

test("chronicleToMarkdown: antet RO + frontmatter Vault + titlul și corpul cronicii", () => {
  const md = chronicleToMarkdown(
    campaign,
    { title: "The Night at Glass Abbey", body: "You arrived at dusk." },
    "Lara Voss",
    "groq/test"
  );
  assert.match(md, /^---\ntitle: "The Night at Glass Abbey"/);
  assert.match(md, /tags:\n  - chronicle\n  - rpg\n  - pragma/);
  assert.match(md, /model: "groq\/test"/);
  assert.match(md, /# Campaign chronicle — The Glass Abbey/);
  assert.match(md, /Character: Lara Voss/);
  assert.match(md, /Dark fantasy · Gothic/);
  assert.match(md, /## The Night at Glass Abbey/);
  assert.match(md, /You arrived at dusk\./);
  assert.match(md, /PRAGMA Campaign Generator/);
});

test("chronicleToPrintHtml: pergament, conținut escapzat, declanșează print", () => {
  const html = chronicleToPrintHtml(
    campaign,
    { title: "Broken <b>Vows</b>", body: "First paragraph with <script>alert(1)</script> inside.\n\nSecond paragraph." },
    "Lara <Voss>"
  );
  assert.match(html, /Campaign Chronicle/);
  assert.match(html, /window\.print\(\)/);
  assert.match(html, /@page \{ size: A4/);
  // titlul și corpul NU apar ca HTML brut — totul e escapzat
  assert.ok(!html.includes("<b>Vows</b>"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Character: <strong>Lara &lt;Voss&gt;<\/strong>/);
  // paragrafele despărțite pe linii goale devin <p>
  assert.match(html, /<p>First paragraph/);
  assert.match(html, /<p>Second paragraph\.<\/p>/);
});

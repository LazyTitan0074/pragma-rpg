import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ANCHOR_COUNT,
  SUMMARIZE_FAIL_LIMIT,
  CHAPTER_THRESHOLD_CHARS,
  MAX_CHAPTERS,
  BIBLE_CAPS,
  getAnchorMessages,
  withAnchors,
  needsEmergencyTrim,
  emergencyTrim,
  cleanChapters,
  maybeFreezeChapter,
  formatChapters,
  capBibleForPrompt,
} from "../lib/rollingMemory.ts";
import { SUMMARIZE_AFTER_MESSAGES } from "../lib/storyMemory.ts";

// P1 — ancore verbatim
test("getAnchorMessages: prima replică (deschiderea), toleranță la gunoi", () => {
  const msgs = [{ role: "model", text: "Deschidere" }, { role: "user", text: "Acțiune" }];
  assert.deepEqual(getAnchorMessages(msgs), [{ role: "model", text: "Deschidere" }]);
  assert.equal(ANCHOR_COUNT, 1);
  assert.deepEqual(getAnchorMessages(null), []);
  assert.deepEqual(getAnchorMessages("gunoi"), []);
  assert.deepEqual(getAnchorMessages(msgs, 0), []);
});

test("withAnchors: lipește deschiderea în față fără duplicate", () => {
  const opener = { role: "model", text: "Deschidere" };
  const m2 = { role: "user", text: "A2" };
  const m3 = { role: "model", text: "R3" };
  const all = [opener, m2, m3];
  // tăiere la sumarizare: recentul e slice din același array
  const recent = all.slice(1);
  const out = withAnchors(all, recent);
  assert.equal(out.length, 3);
  assert.equal(out[0], opener);
  assert.deepEqual(out, all);
});

test("withAnchors: fără tăiere (recent = tot) nu dublează", () => {
  const all = [{ role: "model", text: "A" }, { role: "user", text: "B" }];
  assert.deepEqual(withAnchors(all, all), all);
});

// P2 — gard anti-spirală
test("needsEmergencyTrim: fals sub 2x prag, adevărat peste", () => {
  const small = Array.from({ length: 10 }, (_, i) => ({ role: "user", text: `m${i}` }));
  assert.equal(needsEmergencyTrim(small), false);
  const huge = Array.from({ length: SUMMARIZE_AFTER_MESSAGES * 2 + 1 }, (_, i) => ({ role: "user", text: `m${i}` }));
  assert.equal(needsEmergencyTrim(huge), true);
  assert.equal(needsEmergencyTrim(null), false);
  assert.equal(SUMMARIZE_FAIL_LIMIT, 3);
});

test("emergencyTrim: păstrează ancora + recent, taie mijlocul", () => {
  const msgs = Array.from({ length: SUMMARIZE_AFTER_MESSAGES * 2 + 5 }, (_, i) => ({
    role: i % 2 ? "user" : "model",
    text: `mesaj ${i} cu continut suficient de lung pentru test`,
  }));
  const out = emergencyTrim(msgs);
  assert.ok(out.length < msgs.length, "trebuie să taie");
  assert.equal(out[0].text, msgs[0].text, "ancora rămâne prima");
  assert.ok(out.length >= 12, "fereastra recentă minimă păstrată");
});

// P4 — capitole
test("cleanChapters: doar stringuri nevide", () => {
  assert.deepEqual(cleanChapters(["a", "", null, 42, "  b  "]), ["a", "b"]);
  assert.deepEqual(cleanChapters(null), []);
});

test("maybeFreezeChapter: sub prag nu îngheață; peste prag îngheață + restart", () => {
  const small = "rezumat scurt";
  let r = maybeFreezeChapter([], small);
  assert.deepEqual(r, { chapters: [], restart: false });
  const big = `x`.repeat(CHAPTER_THRESHOLD_CHARS + 1);
  r = maybeFreezeChapter([], big);
  assert.equal(r.restart, true);
  assert.equal(r.chapters.length, 1);
  // plafon MAX_CHAPTERS — cele vechi cad
  const many = ["c1", "c2", "c3"];
  r = maybeFreezeChapter(many, big);
  assert.equal(r.chapters.length, MAX_CHAPTERS);
  assert.ok(!r.chapters.includes("c1"), "cel mai vechi capitol cade");
});

test("formatChapters: bloc pentru prompt, null când e gol", () => {
  assert.equal(formatChapters([]), null);
  assert.equal(formatChapters(null), null);
  const out = formatChapters(["prima parte", "partea a doua"]);
  assert.match(String(out), /EARLIER CHAPTERS/);
  assert.match(String(out), /\[Chapter 1\]/);
  assert.match(String(out), /partea a doua/);
});

// P3 — capace biblie
test("capBibleForPrompt: taie listele lungi, păstrează cele noi + registrele", () => {
  const bible = {
    decizii: Array.from({ length: BIBLE_CAPS.decizii + 5 }, (_, i) => `decizia ${i}`),
    npcs: [{ nume: "X", cine: "Y", relatie: "Z" }],
    promisiuni_secrete: [],
    obiecte: [],
    fire_deschise: Array.from({ length: 25 }, (_, i) => `fir ${i}`),
    protagonist_ledger: { ranuri: ["zgârietură"], resurse: [], reputatie: "", obligatiuni: [] },
  };
  const capped = capBibleForPrompt(bible);
  assert.ok(capped);
  const c = capped;
  assert.equal(c.decizii.length, BIBLE_CAPS.decizii);
  assert.ok(c.decizii.includes(`decizia ${BIBLE_CAPS.decizii + 4}`), "păstrează cele mai noi");
  assert.ok(!c.decizii.includes("decizia 0"), "taie cele mai vechi");
  assert.equal(c.fire_deschise.length, BIBLE_CAPS.fire_deschise);
  assert.deepEqual(c.protagonist_ledger.ranuri, ["zgârietură"]);
});

test("capBibleForPrompt: biblie mică trece neatinsă; goală → null", () => {
  const bible = { decizii: ["a"], npcs: [], promisiuni_secrete: [], obiecte: [], fire_deschise: [] };
  assert.deepEqual(capBibleForPrompt(bible).decizii, ["a"]);
  assert.equal(capBibleForPrompt(null), null);
  assert.equal(capBibleForPrompt({}), null);
});

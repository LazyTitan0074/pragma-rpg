import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SAVED_CAMPAIGNS,
  mergeCampaignLists,
  campaignToMarkdown,
  campaignToObsidian,
  campaignToFoundryVTT,
  campaignToPrintHtml,
} from "../lib/exporters.ts";

const camp = (overrides = {}) => ({
  id: "c1",
  title: "Umbrele Delphi",
  updatedAt: "2026-08-22T10:00:00.000Z",
  ...overrides,
});

test("merge: per id câștigă versiunea mai nouă", () => {
  const merged = mergeCampaignLists(
    [camp({ title: "VECHI", updatedAt: "2026-01-01T00:00:00.000Z" })],
    [camp({ title: "NOU" })]
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].title, "NOU");
});

test("merge: la timestamp egal câștigă elementul din a doua listă (primit mai târziu)", () => {
  const merged = mergeCampaignLists([camp({ title: "A" })], [camp({ title: "B" })]);
  assert.equal(merged[0].title, "B");
});

test("merge: sortare descrescătoare după updatedAt", () => {
  const merged = mergeCampaignLists(
    [camp({ id: "x", updatedAt: "2026-05-01T00:00:00.000Z" }), camp({ id: "y", updatedAt: "2026-03-01T00:00:00.000Z" })],
    [camp({ id: "z", updatedAt: "2026-07-01T00:00:00.000Z" })]
  );
  assert.deepEqual(merged.map((m) => m.id), ["z", "x", "y"]);
});

test("merge: plafonul maxim e respectat și e configurabil", () => {
  const many = Array.from({ length: 30 }, (_, i) => camp({ id: `id${i}`, updatedAt: new Date(2026, 0, i + 1).toISOString() }));
  assert.equal(mergeCampaignLists(many, []).length, MAX_SAVED_CAMPAIGNS);
  assert.equal(mergeCampaignLists(many, [], 5).length, 5);
});

const campanieCompleta = {
  title: "Cripta din Subsol",
  setting: "Liceu, prezent",
  tone: "mister",
  mode: "sandbox",
  premise: "Prima zi de școală.",
  lore: "Zvonuri despre subsol.",
  locations: [{ name: "Beciul vechi", description: "Uși ruginite.", vibe: "tensionat" }],
  missions: [{
    title: "Scena inițială", difficulty: "liber", description: "Descoperi ușa.",
    objectives: ["Explorează"], encounters: ["Zgomot în beci"], rewards: ["Reputație"],
  }],
  npcs: [{ name: "Doamna Vasilica", role: "dirigintă", personality: "Strictă", connection: "" }],
  mechanics: ["Zvonuri care se răspândesc"],
  endings: ["Adevărul iese la lumină"],
};

test("markdown: secțiunile complete apar în document", () => {
  const md = campaignToMarkdown(campanieCompleta);
  assert.match(md, /# Cripta din Subsol/);
  assert.match(md, /## Key Locations/);
  assert.match(md, /### 📍 Beciul vechi \(tensionat\)/);
  assert.match(md, /## Starting Point/); // sandbox
  assert.match(md, /### 1\. Scena inițială \(liber\)/);
  assert.match(md, /\*\*Objectives:\*\*/);
  assert.match(md, /\*\*Doamna Vasilica\*\* — dirigintă/);
  assert.match(md, /## Mechanics & Dynamics/);
  assert.match(md, /## Future Directions/);
});

test("markdown: campania pe misiuni folosește titlul potrivit", () => {
  const md = campaignToMarkdown({ ...campanieCompleta, mode: "missions" });
  assert.match(md, /## Missions/);
  assert.doesNotMatch(md, /## Starting Point/);
});

test("markdown: fallback pentru relația NPC lipsă și array-uri goale", () => {
  const md = campaignToMarkdown({
    title: "T", setting: "S", tone: "M", mode: "sandbox", premise: "P", lore: "L",
    locations: [], missions: [], npcs: [{ name: "X", role: "", personality: "", connection_to_lara: "verișoara lui Lara" }],
    mechanics: [], endings: [],
  });
  assert.match(md, /Relationship: verișoara lui Lara/);
  assert.doesNotMatch(md, /## Mechanics & Dynamics/);
});

test("obsidian: frontmatter, tag-uri și linkuri [[NPC]] generate automat", () => {
  const md = campaignToObsidian({
    ...campanieCompleta,
    npcs: [{ name: "Doamna Vasilica", role: "dirigintă", personality: "Strictă cu toți" }],
  });
  md.replace("Strictă cu toți", "Doamna Vasilica e strictă"); // mențiune în text → trebuie legată
  const withMention = campaignToObsidian({
    ...campanieCompleta,
    premise: "Totul începe când Doamna Vasilica te vede.",
    npcs: [{ name: "Doamna Vasilica", role: "dirigintă", personality: "Strictă" }],
  });
  assert.match(md, /^---\ntitle:/m);
  assert.match(md, /tags:\n {2}- campaign/);
  assert.match(md, /#mission|#location|## Supporting Characters #npc/);
  assert.match(withMention, /\[\[Doamna Vasilica\]\] te vede/); // autolinkare în text
});

test("obsidian: fiecare NPC primește heading cu link intern", () => {
  const md = campaignToObsidian(campanieCompleta);
  assert.match(md, /### \[\[Doamna Vasilica\]\]/);
});

test("foundry: structură de aventură cu jurnale și actori", () => {
  const doc = campaignToFoundryVTT(
    { ...campanieCompleta, npcs: [{ name: "Doamna Vasilica", role: "dirigintă", personality: "Strictă", connection: "O cunoaște de mici" }] },
    "Lara"
  );
  assert.equal(doc.name, "Cripta din Subsol");
  assert.ok(Array.isArray(doc.journals) && doc.journals.length >= 3); // premisă + misiune + npc + locație
  assert.ok(doc.journals.some((j) => j.name.includes("Premise")));
  assert.ok(doc.journals.some((j) => j.name.startsWith("NPC — Doamna Vasilica")));
  assert.ok(doc.actors.length === 1 && doc.actors[0].name === "Doamna Vasilica");
  assert.match(doc.actors[0].system.details.biography, /Relationship with Lara/);
  assert.equal(doc.scenes.length, 0);
});

test("print html: document complet cu fonturi și tipar curat", () => {
  const html = campaignToPrintHtml(campanieCompleta, "Lara");
  assert.match(html, /<!DOCTYPE html>/);
  assert.match(html, /Cormorant\+Garamond/);
  assert.match(html, /@media print/);
  assert.match(html, /window\.print\(\)/);
  assert.match(html, /Character: <strong>Lara<\/strong>/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBlankOpenerSystemText, buildBlankPlaySystemText, buildGameMasterSystemText } from "../lib/prompt.ts";
import { isBlankRecord, planSync } from "../lib/savesSync.ts";

// BLANK / ZERO-LORE — tab separat: doar fișa + deschidere, fără lore pre-generat.

const SHEET = { name: "Asha", role: "Războinică", universe: "Nordul înghețat" };

test("buildBlankOpenerSystemText: hardcodat, doar fișa, fără JSON, fără întrebări", () => {
  const p = buildBlankOpenerSystemText({ character: SHEET });
  assert.match(p, /Write ONE opening message, 2-4 sentences/);
  assert.match(p, /Use ONLY what is in the sheet/);
  assert.match(p, /Do not ask questions/);
  assert.match(p, /plain text, no JSON/);
  assert.match(p, /Asha/);
  assert.doesNotMatch(p, /SUMMARY|BIBLE|missions|maturity_rating/i);
});

test("buildBlankOpenerSystemText: IDENTITY LOCK — jucătorul ESTE fișa, niciodată persoana a III-a", () => {
  const p = buildBlankOpenerSystemText({ character: SHEET });
  assert.match(p, /IDENTITY LOCK/);
  assert.match(p, /NEVER describe the sheet's character in third person/);
});

test("buildBlankOpenerSystemText: fișă lipsă nu crapă", () => {
  const p = buildBlankOpenerSystemText({ character: null });
  assert.match(p, /CHARACTER SHEET/);
});

test("buildBlankPlaySystemText: reactiv, fără NPC-uri spontane, cu întrebare finală", () => {
  const p = buildBlankPlaySystemText({ character: SHEET, maturity: "18" });
  assert.match(p, /BLANK \/ ZERO-LORE/);
  assert.match(p, /NEVER invent NPCs/);
  assert.match(p, /ALWAYS end every message with a direct question/);
  assert.match(p, /Asha/);
  assert.doesNotMatch(p, /Bring secondary characters.*spontaneously/i);
});

test("buildBlankPlaySystemText: faptele jucătorului intră ca canon", () => {
  const p = buildBlankPlaySystemText({ character: SHEET, summary: "Ai ales să pleci spre nord.", maturity: "18" });
  assert.match(p, /PLAYER-ESTABLISHED FACTS/);
  assert.match(p, /spre nord/);
});

test("buildGameMasterSystemText: campania blank intră pe branch-ul reactiv", () => {
  const blankCampaign = { title: "Blank — Asha", mode: "blank", blank: true, missions: [], npcs: [], locations: [] };
  const p = buildGameMasterSystemText({ campaign: blankCampaign, character: SHEET, maturity: "18" });
  assert.match(p, /BLANK \/ ZERO-LORE/);
  assert.match(p, /NEVER invent NPCs/);
});

test("buildGameMasterSystemText: campania normală NU intră pe branch-ul blank", () => {
  const normal = { title: "X", setting: "Y", tone: "Z", premise: "P", lore: "L", npcs: [], mechanics: [], missions: [] };
  const p = buildGameMasterSystemText({ campaign: normal, character: SHEET, maturity: "18" });
  assert.doesNotMatch(p, /BLANK \/ ZERO-LORE/);
});

test("isBlankRecord: prinde mode blank / flag blank, ignoră restul + gunoi", () => {
  assert.equal(isBlankRecord({ id: "blank_1", mode: "blank" }), true);
  assert.equal(isBlankRecord({ id: "blank_2", blank: true, mode: "sandbox" }), true);
  assert.equal(isBlankRecord({ id: "camp_1", mode: "sandbox" }), false);
  assert.equal(isBlankRecord({ id: "camp_2", mode: "missions" }), false);
  assert.equal(isBlankRecord({ id: "x" }), false);
  assert.equal(isBlankRecord(null), false);
  assert.equal(isBlankRecord("blank"), false);
  assert.equal(isBlankRecord([]), false);
});

test("slot separat: sync-ul principal filtrează blank din lista serverului", () => {
  const serverList = [
    { id: "camp_1", mode: "sandbox", updatedAt: "2026-09-12T10:00:00.000Z" },
    { id: "blank_1", mode: "blank", blank: true, updatedAt: "2026-09-12T11:00:00.000Z" },
  ];
  const mainServerList = serverList.filter((c) => !isBlankRecord(c));
  const plan = planSync([], mainServerList, []);
  assert.deepEqual(plan.toFetch.map((x) => x.id), ["camp_1"]);
});

test("slot separat: sync-ul Blank vede DOAR recordurile blank", () => {
  const serverList = [
    { id: "camp_1", mode: "sandbox", updatedAt: "2026-09-12T10:00:00.000Z" },
    { id: "blank_1", mode: "blank", blank: true, updatedAt: "2026-09-12T11:00:00.000Z" },
  ];
  const blankMetas = serverList.filter((c) => isBlankRecord(c));
  const plan = planSync([], blankMetas, []);
  assert.deepEqual(plan.toFetch.map((x) => x.id), ["blank_1"]);
});

test("P4: capitolele intră în promptul blank + principal", () => {
  const blankCampaign = { title: "B", mode: "blank", blank: true, missions: [], npcs: [], locations: [] };
  const withCh = buildGameMasterSystemText({ campaign: blankCampaign, character: SHEET, maturity: "18", chapters: ["prima parte"] });
  assert.match(withCh, /EARLIER CHAPTERS/);
  assert.match(withCh, /prima parte/);
  const noCh = buildGameMasterSystemText({ campaign: blankCampaign, character: SHEET, maturity: "18" });
  assert.doesNotMatch(noCh, /EARLIER CHAPTERS/);
  const normal = { title: "X", setting: "Y", tone: "Z", premise: "P", lore: "L", npcs: [], mechanics: [], missions: [] };
  const mainCh = buildGameMasterSystemText({ campaign: normal, character: SHEET, maturity: "18", chapters: ["capitol vechi"] });
  assert.match(mainCh, /EARLIER CHAPTERS/);
  assert.match(mainCh, /capitol vechi/);
});

test("P3: biblia uriașă intră în prompt tăiată la capace", () => {
  const normal = { title: "X", setting: "Y", tone: "Z", premise: "P", lore: "L", npcs: [], mechanics: [], missions: [] };
  const bigBible = {
    decizii: Array.from({ length: 30 }, (_, i) => `decizia ${i}`),
    npcs: [], promisiuni_secrete: [], obiecte: [], fire_deschise: [],
  };
  const p = buildGameMasterSystemText({ campaign: normal, character: SHEET, maturity: "18", bible: bigBible });
  assert.match(p, /STORY BIBLE/);
  assert.ok(!p.includes("decizia 0"), "faptele vechi tăiate din prompt");
  assert.ok(p.includes("decizia 29"), "faptele noi păstrate în prompt");
});

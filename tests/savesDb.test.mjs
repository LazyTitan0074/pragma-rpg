import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// DB de test în folder temporar unic, înainte de import (getDb citește env-ul la primul apel)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pragma-db-test-"));
process.env.PRAGMA_DATA_DIR = tmp;

const { upsertCampaign, listCampaigns, getCampaign, deleteCampaign, listDeletedCampaigns } = await import(
  "../lib/savesDb.ts"
);

const record = (overrides = {}) => ({
  id: "camp_1",
  deviceId: "device_A",
  title: "Umbrele din Delphi",
  setting: "Delphi antic",
  tone: "Mister",
  mode: "missions",
  variant: "mister",
  length: "scurta",
  usedModel: "gemini-3.5-flash-lite",
  character: { name: "Lara" },
  campaign: { title: "Umbrele din Delphi", missions: [1, 2, 3] },
  gameMessages: [{ role: "user", text: "Intru în templu." }],
  storySummary: "",
  updatedAt: 1000,
  ...overrides,
});

before(() => {
  // curățenie între rulări în același tmp (mkdtemp e deja unic, dar defensive)
  for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
});

test("upsert inserează record nou", () => {
  const res = upsertCampaign(record());
  assert.equal(res.ok, true);
  assert.equal(res.applied, true);
});

test("upsert cu versiune mai veche NU suprascrie (last-write-wins)", () => {
  const res = upsertCampaign(record({ title: "VECHI", updatedAt: 500 }));
  assert.equal(res.applied, false);
  const full = getCampaign("camp_1");
  assert.equal(full.title, "Umbrele din Delphi");
});

test("upsert cu versiune mai nouă suprascrie", () => {
  upsertCampaign(record({ title: "NOU", storySummary: "Rezumat actualizat.", updatedAt: 2000 }));
  const full = getCampaign("camp_1");
  assert.equal(full.title, "NOU");
  assert.equal(full.storySummary, "Rezumat actualizat.");
});

test("upsert la timestamp EGAL aplică (tie-break ultima sosită)", () => {
  upsertCampaign(record({ title: "EGALĂ", updatedAt: 2000 }));
  assert.equal(getCampaign("camp_1").title, "EGALĂ");
});

test("getCampaign reconstruiește obiectele JSON intacte", () => {
  const full = getCampaign("camp_1");
  assert.deepEqual(full.character, { name: "Lara" });
  assert.deepEqual(full.campaign.missions, [1, 2, 3]);
  assert.equal(full.gameMessages[0].text, "Intru în templu.");
  assert.equal(full.deviceId, "device_A");
});

test("listă ordonată descrescător după updated_at, doar metadata", () => {
  upsertCampaign(record({ id: "camp_0", title: "Mai veche", updatedAt: 50 }));
  upsertCampaign(record({ id: "camp_2", title: "Cea mai nouă", msgCountHint: 0, gameMessages: [], updatedAt: 3000 }));
  const list = listCampaigns();
  assert.deepEqual(list.map((c) => c.id), ["camp_2", "camp_1", "camp_0"]);
  assert.equal(list[0].messageCount, 0);
  assert.ok(!("campaign" in list[0]), "lista nu trebuie să transporte blob-uri complete");
  assert.equal(list[1].messageCount, 1);
});

test("delete șterge și raportează corect", () => {
  assert.equal(deleteCampaign("camp_0"), true);
  assert.equal(deleteCampaign("camp_0"), false);
  assert.equal(getCampaign("camp_0"), null);
});

test("tombstone: delete lasă mormânt vizibil în listă (23 aug)", () => {
  upsertCampaign(record({ id: "camp_tomb", title: "De șters", updatedAt: 5000 }));
  deleteCampaign("camp_tomb");
  const graves = listDeletedCampaigns(0);
  assert.equal(graves.some((g) => g.id === "camp_tomb"), true);
  assert.equal(Number.isFinite(graves.find((g) => g.id === "camp_tomb").deletedAt), true);
});

test("tombstone blochează re-urcarea versiunii vechi, dar editarea mai nouă o eliberează", () => {
  // timestampuri reale: tombstone-ul scrie Date.now() pe server
  const now = Date.now();
  // șters acum → push-ul offline cu copie mai veche e respins
  upsertCampaign(record({ id: "camp_res", title: "Înviere?", updatedAt: now + 7000 }));
  deleteCampaign("camp_res");
  const rejected = upsertCampaign(record({ id: "camp_res", title: "Înviere?", updatedAt: now - 1000 }));
  assert.equal(rejected.applied, false);
  assert.match(rejected.reason, /tombstone/);
  assert.equal(getCampaign("camp_res"), null);

  // editare mai NOUĂ decât ștergerea = intenție conștientă de refacere → trece + curăță mormântul
  const revived = upsertCampaign(record({ id: "camp_res", title: "Refăcută conștient", updatedAt: now + 9000 }));
  assert.equal(revived.applied, true);
  assert.equal(getCampaign("camp_res").title, "Refăcută conștient");
  assert.equal(listDeletedCampaigns(0).some((g) => g.id === "camp_res"), false);
});

test("input invalid respins cu eroare clară", () => {
  assert.throws(() => upsertCampaign(null), /campaign object/);
  assert.throws(() => upsertCampaign({ title: "fără id" }), /missing id/);
  assert.equal(getCampaign(""), null);
  assert.equal(deleteCampaign(null), false);
});

test("mod NPC: npcMode + protagonist persistă și se citesc intacte (punctul 4)", () => {
  // campaniile vechi (fără câmpuri) citesc false/obiect gol, nu erori
  const old = getCampaign("camp_1");
  assert.equal(old.npcMode, false);
  assert.deepEqual(old.protagonist, {});

  const protagonist = { name: "Alex", role: "Student în anul II" };
  upsertCampaign(record({
    id: "camp_npc",
    title: "Semestrul ascuns",
    npcMode: true,
    protagonist,
    updatedAt: 4000,
  }));
  const full = getCampaign("camp_npc");
  assert.equal(full.npcMode, true);
  assert.equal(full.protagonist.name, "Alex");
  assert.equal(full.protagonist.role, "Student în anul II");

  upsertCampaign(record({ id: "camp_npc", title: "Fără NPC", npcMode: false, updatedAt: 5000 }));
  assert.equal(getCampaign("camp_npc").npcMode, false);

  // curățenie ca lista altor teste să nu fie afectată
  deleteCampaign("camp_npc");
});

test("storyBible (biblia poveștii) persistă și se citește intactă (punctul C)", () => {
  const bible = {
    decizii: ["Ai promis planul până vineri."],
    npcs: [{ nume: "Lara", cine: "directoarea", relatie: "tranzacțională" }],
    promisiuni_secrete: [{ text: "Planul", stare: "activă" }],
    obiecte: [{ nume: "Telefonul" }],
    fire_deschise: ["Dosarul dispărut."],
  };
  upsertCampaign(record({ id: "camp_biblie", storyBible: bible, updatedAt: 6000 }));
  const full = getCampaign("camp_biblie");
  assert.deepEqual(full.storyBible, bible);

  // campaniile vechi fără biblie => obiect gol, nu eroare
  assert.deepEqual(getCampaign("camp_1").storyBible, {});

  deleteCampaign("camp_biblie");
});

test("storyChapters (P4 capitole înghețate) persistă și se citesc intacte", () => {
  const chapters = ["Capitolul 1: sosirea la Atena.", "Capitolul 2: primul pact."];
  upsertCampaign(record({ id: "camp_chapters", storyChapters: chapters, updatedAt: 7000 }));
  const full = getCampaign("camp_chapters");
  assert.deepEqual(full.storyChapters, chapters);

  // campaniile vechi fără capitole => listă goală, nu eroare
  assert.deepEqual(getCampaign("camp_1").storyChapters, []);

  deleteCampaign("camp_chapters");
});

test("chronicle (P2) persistă cu tot cu amprentă; recordurile vechi n-au cronică", () => {
  const chronicle = {
    title: "Noaptea",
    body: "Ai intrat.",
    messages: 4,
    tail: "Ai intrat.",
    model: "groq/x",
    updatedAt: "2026-09-12T00:00:00.000Z",
  };
  upsertCampaign(record({ id: "camp_chron", chronicle, updatedAt: 8000 }));
  const full = getCampaign("camp_chron");
  assert.deepEqual(full.chronicle, chronicle);

  // campaniile vechi fără cronică => obiect gol (nu null), nu eroare
  assert.deepEqual(getCampaign("camp_1").chronicle, {});

  deleteCampaign("camp_chron");
});

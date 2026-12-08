import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifySentiment,
  buildRelationshipGraph,
} from "../lib/relationshipGraph.ts";

// Graf relații NPC (26 august 2026): clasificare sentimente + construire graf.

test("classifySentiment: EN + RO, prioritate romantic > negativ > pozitiv", () => {
  assert.equal(classifySentiment("She trusts you completely"), "positive");
  assert.equal(classifySentiment("Aliat loial, vă protejează"), "positive");
  assert.equal(classifySentiment("A sworn enemy of your family"), "negative");
  assert.equal(classifySentiment("Suspectează trădare din partea ta"), "negative");
  assert.equal(classifySentiment("Secretly in love with the protagonist"), "romantic");
  assert.equal(classifySentiment("Atracție reciprocă, nespusă niciodată"), "romantic");
  assert.equal(classifySentiment("The innkeeper who sells ale"), "neutral");
  assert.equal(classifySentiment(""), "neutral");
  assert.equal(classifySentiment(null), "neutral");
  // „loves like a brother" — romantic câștigă față de pozitiv (ordinea fixată)
  assert.equal(classifySentiment("Loves him like a brother, loyal friend"), "romantic");
});

const campaign = {
  npcs: [
    { name: "Sergeant Hale", role: "guard", personality: "stern", connection: "Loyal ally" },
    { name: "Mara Vex", role: "smuggler", personality: "sly", connection_to_lara: "Old rival, resents her" },
    { name: "Tomas", role: "clerk", connection: "" },
  ],
};

test("buildRelationshipGraph: noduri player + NPC-uri din campanie, muchii clasificate", () => {
  const g = buildRelationshipGraph({ campaign, playerLabel: "Lara Voss" });
  const types = Object.fromEntries(g.nodes.map((n) => [n.id, n.type]));
  assert.equal(types["__player"], "player");
  assert.equal(g.nodes.find((n) => n.label === "Lara Voss")?.type, "player");
  assert.ok(g.nodes.some((n) => n.label === "Sergeant Hale"));
  assert.ok(g.nodes.some((n) => n.label === "Mara Vex"));
  assert.ok(g.nodes.some((n) => n.label === "Tomas")); // și fără conexiune
  const hale = g.edges.find((e) => e.to.includes("sergeant-hale"));
  assert.equal(hale?.sentiment, "positive");
  const mara = g.edges.find((e) => e.to.includes("mara-vex"));
  assert.equal(mara?.sentiment, "negative"); // connection_to_lara e citit ca rezervă
});

test("buildRelationshipGraph: biblia suprascrie relațiile și adaugă NPC-uri noi", () => {
  const bible = {
    npcs: [
      { nume: "Sergeant Hale", relatie: "Now he suspects a betrayal" },
      { nume: "The Whisperer", cine: "hooded informant", relatie: "Flirt and secrets" },
    ],
  };
  const g = buildRelationshipGraph({ campaign, bible, playerLabel: "Lara Voss" });
  const hale = g.nodes.find((n) => n.label === "Sergeant Hale");
  assert.match(hale?.relation || "", /suspects a betrayal/);
  const whisperer = g.nodes.find((n) => n.label === "The Whisperer");
  assert.ok(whisperer); // NPC apărut doar în joc
  assert.equal(whisperer?.role, "hooded informant");
  assert.equal(
    g.edges.find((e) => e.to === whisperer?.id)?.sentiment,
    "romantic"
  );
});

test("buildRelationshipGraph: modul NPC adaugă nodul central cu dispoziția din biblie", () => {
  const centralNpc = { name: "Dr. Lara Voss", role: "director", personality: "imposing" };
  const bible = { npc_central: { dispozitie: "Warming toward you, still guarded" } };
  const g = buildRelationshipGraph({
    campaign,
    bible,
    npcMode: true,
    playerLabel: "Alex",
    centralNpc,
  });
  const central = g.nodes.find((n) => n.type === "central");
  assert.equal(central?.label, "Dr. Lara Voss");
  assert.equal(central?.relation, "Warming toward you, still guarded");
  const edge = g.edges.find((e) => e.from === "__central");
  assert.ok(edge);
  assert.match(edge.label, /Warming/);
  assert.equal(edge.sentiment, "positive");
  const player = g.nodes[0];
  assert.equal(player.label, "Alex");
});

test("buildRelationshipGraph: intrări goale/corupte → graf minim, fără erori", () => {
  assert.deepEqual(buildRelationshipGraph({}).nodes.length, 1);
  assert.deepEqual(buildRelationshipGraph({ campaign: null, bible: null }).nodes[0].type, "player");
  const broken = buildRelationshipGraph({
    campaign: { npcs: [{ name: "" }, null, { name: "Ok Person", connection: 42 }] },
    bible: { npcs: "gunoi" },
    playerLabel: "",
  });
  assert.ok(broken.nodes.some((n) => n.label === "Ok Person"));
  assert.equal(broken.nodes[0].label, "Tu"); // fallback RO pentru eticheta player-ului
});

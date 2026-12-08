import { test } from "node:test";
import assert from "node:assert/strict";
import { libraryToObsidianVault, libraryToNotionJson } from "../lib/exporters.ts";

test("libraryToObsidianVault: vault cu personaje + campanii", () => {
  const vault = libraryToObsidianVault(
    [{ name: "Lara", role: "Domina", universe: "Atena", personality: "fermă" }],
    [{ title: "Test Camp", setting: "Atena", tone: "politic", campaign: { premise: "intro" }, character: { name: "Lara" } } as any]
  );
  assert.match(vault, /Pragma Library Vault/);
  assert.match(vault, /\[\[Lara\]\]/);
  assert.match(vault, /Test Camp/);
  assert.match(vault, /#character/);
});

test("libraryToObsidianVault: liste goale — header doar", () => {
  const vault = libraryToObsidianVault([], []);
  assert.match(vault, /0 characters/);
  assert.match(vault, /0 campaigns/);
});

test("libraryToNotionJson: pagini Notion pentru bibliotecă", () => {
  const json: any = libraryToNotionJson(
    [{ name: "Lara", role: "Domina", universe: "Atena" }],
    [{ title: "Camp", setting: "Atena", campaign: { premise: "x" } } as any]
  );
  assert.equal(json.object, "list");
  assert.equal(json.characters, 1);
  assert.equal(json.campaigns, 1);
  assert.equal(json.pages.length, 2);
  assert.equal(json.pages[0].title, "Lara");
  assert.equal(json.pages[1].title, "Camp");
});

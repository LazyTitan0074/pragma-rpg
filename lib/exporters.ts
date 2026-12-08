// Exports and list merges — pure logic extracted from UI component.
// Nu depind de React; pot fi testate direct cu node --test.

type LooseRecord = Record<string, unknown>;

// 23 aug 2026: 20 → 30, aliniat conceptual cu biblioteca de personaje (60).
// Campaigns stay under characters because a record is much more voluminous
// (history + summary + bible); excess lives on server.
// localStorage-ul e doar cache instant + fallback offline.
export const MAX_SAVED_CAMPAIGNS = 30;

export interface CampaignRecord {
  id: string;
  updatedAt?: string | number;
  [key: string]: unknown;
}

/**
 * Merges two campaign lists: per id the newest version wins,
 * sorted descending, with max limit applied.
 */
export function mergeCampaignLists<T extends CampaignRecord>(
  a: T[],
  b: T[],
  max: number = MAX_SAVED_CAMPAIGNS
): T[] {
  const byId = new Map<string, T>();
  for (const item of [...a, ...b]) {
    const existing = byId.get(item.id);
    const tNew = new Date(item.updatedAt as string | number).getTime() || 0;
    const tOld = existing
      ? new Date(existing.updatedAt as string | number).getTime() || 0
      : -1;
    if (!existing || tNew >= tOld) byId.set(item.id, item);
  }
  return [...byId.values()]
    .sort(
      (x, y) =>
        (new Date(y.updatedAt as string | number).getTime() || 0) -
        (new Date(x.updatedAt as string | number).getTime() || 0)
    )
    .slice(0, max);
}

/** Convert a validated campaign into a readable Markdown document. */
export function campaignToMarkdown(c: LooseRecord): string {
  let md = `# ${c.title}\n\n`;
  md += `**Setting:** ${c.setting}  \n**Tone:** ${c.tone}  \n**Format:** ${c.mode === "sandbox" ? "Free Mode / Sandbox (No fixed end)" : "Mission-based Campaign"}\n\n`;
  md += `## Premise\n\n${c.premise}\n\n`;
  md += `## Context & Lore\n\n${c.lore}\n\n`;

  const locations = (c.locations as LooseRecord[]) || [];
  if (locations.length > 0) {
    md += `## Key Locations\n\n`;
    locations.forEach((loc) => {
      md += `### 📍 ${loc.name} (${loc.vibe || "decor"})\n${loc.description}\n\n`;
    });
  }

  const missions = (c.missions as LooseRecord[]) || [];
  if (missions.length > 0) {
    md += `## ${c.mode === "sandbox" ? "Starting Point" : "Missions"}\n\n`;
    missions.forEach((m, i) => {
      md += `### ${i + 1}. ${m.title} (${m.difficulty})\n\n${m.description}\n\n`;
      const objectives = (m.objectives as string[]) || [];
      if (objectives.length > 0) {
        md += `**Objectives:**\n${objectives.map((o) => `- ${o}`).join("\n")}\n\n`;
      }
      const encounters = (m.encounters as string[]) || [];
      if (encounters.length > 0) {
        md += `**Possible Encounters:**\n${encounters.map((e) => `- ${e}`).join("\n")}\n\n`;
      }
      const rewards = (m.rewards as string[]) || [];
      if (rewards.length > 0) {
        md += `**Rewards / Consequences:**\n${rewards.map((r) => `- ${r}`).join("\n")}\n\n`;
      }
    });
  }

  const npcs = (c.npcs as LooseRecord[]) || [];
  if (npcs.length > 0) {
    md += `## Supporting Characters (NPCs)\n\n`;
    npcs.forEach((n) => {
      const conn =
        n.connection || n.connection_to_lara || n.connection_to_character || "";
      md += `**${n.name}** — ${n.role}\n${n.personality}${conn ? ` | Relationship: ${conn}` : ""}\n\n`;
    });
  }

  const mechanics = (c.mechanics as string[]) || [];
  if (mechanics.length > 0) {
    md += `## Mechanics & Dynamics\n\n${mechanics.map((m) => `- ${m}`).join("\n")}\n\n`;
  }

  const endings = (c.endings as string[]) || [];
  if (endings.length > 0) {
    md += `## Future Directions\n\n${endings.map((e) => `- ${e}`).join("\n")}\n`;
  }

  return md;
}

// Avoid single square brackets in Obsidian-destined text (won't break links).
const esc = (s: unknown): string =>
  String(s ?? "").replace(/\[(?!\[)/g, "");

/**
 * Export pentru Obsidian (Faza 7): Markdown cu frontmatter YAML, tag-uri inline
 * (#campaign, #mission, #npc, #location) and internal links [[NPC Name]] — the
 * known NPCs are auto-linked in mission text as well.
 */
export function campaignToObsidian(c: LooseRecord): string {
  const npcs = (c.npcs as LooseRecord[]) || [];
  const npcNames = npcs
    .map((n) => (typeof n?.name === "string" ? n.name.trim() : ""))
    .filter(Boolean);

  // Auto-link exact NPC mentions in free text.
  const link = (text: unknown): string => {
    let out = typeof text === "string" ? text : "";
    for (const name of npcNames) {
      out = out.split(name).join(`[[${name}]]`);
    }
    return out;
  };

  let md = `---\ntitle: "${esc(c.title)}"\nsetting: "${esc(c.setting)}"\ntone: "${esc(c.tone)}"\nformat: ${c.mode === "sandbox" ? "sandbox" : "campaign"}\ntags:\n  - campaign\n  - rpg\n---\n\n`;
  md += `# ${c.title}\n\n`;
  md += `> **Setting:** ${c.setting} · **Tone:** ${c.tone}\n\n`;
  md += `## Premise #premise\n\n${link(c.premise)}\n\n`;
  md += `## Context & Lore #lore\n\n${link(c.lore)}\n\n`;

  const locations = (c.locations as LooseRecord[]) || [];
  if (locations.length > 0) {
    md += `## Key Locations #location\n\n`;
    locations.forEach((loc) => {
      md += `### ${loc.name} (${loc.vibe || "decor"})\n${link(loc.description)}\n\n`;
    });
  }

  const missions = (c.missions as LooseRecord[]) || [];
  if (missions.length > 0) {
    md += `## ${c.mode === "sandbox" ? "Starting Point" : "Missions"} #mission\n\n`;
    missions.forEach((m, i) => {
      md += `### ${i + 1}. ${m.title} (${m.difficulty})\n\n${link(m.description)}\n\n`;
      const objectives = (m.objectives as string[]) || [];
      if (objectives.length > 0) {
        md += `**Objectives:**\n${objectives.map((o) => `- ${link(o)}`).join("\n")}\n\n`;
      }
      const encounters = (m.encounters as string[]) || [];
      if (encounters.length > 0) {
        md += `**Possible Encounters:**\n${encounters.map((e) => `- ${link(e)}`).join("\n")}\n\n`;
      }
      const rewards = (m.rewards as string[]) || [];
      if (rewards.length > 0) {
        md += `**Rewards / Consequences:**\n${rewards.map((r) => `- ${link(r)}`).join("\n")}\n\n`;
      }
    });
  }

  if (npcNames.length > 0) {
    md += `## Supporting Characters #npc\n\n`;
    npcs.forEach((n) => {
      const conn =
        n.connection || n.connection_to_lara || n.connection_to_character || "";
      md += `### [[${n.name}]]\n**Role:** ${n.role}\n\n${link(n.personality)}${conn ? `\n\n*Relationship:* ${conn}` : ""}\n\n`;
    });
  }

  const mechanics = (c.mechanics as string[]) || [];
  if (mechanics.length > 0) {
    md += `## Mechanics & Dynamics #mechanic\n\n${mechanics.map((m) => `- ${link(m)}`).join("\n")}\n\n`;
  }

  const endings = (c.endings as string[]) || [];
  if (endings.length > 0) {
    md += `## Future Directions #final\n\n${endings.map((e) => `- ${link(e)}`).join("\n")}\n`;
  }

  return md;
}

/**
 * Foundry VTT export: document in "Adventure" form used
 * by standard import modules — journal entries for campaign/missions/NPCs
 * and actor sheets for each NPC. Content-compatible.
 */
export function campaignToFoundryVTT(
  c: LooseRecord,
  characterName = ""
): LooseRecord {
  const journal = (name: string, content: string) => ({ name, content });
  const npcs = (c.npcs as LooseRecord[]) || [];
  const journals: Array<{ name: string; content: string }> = [
    journal(`${c.title} — Premise`, `<h2>${esc(c.title)}</h2><p><em>${esc(c.setting)} · ${esc(c.tone)}</em></p>${[c.premise, c.lore].map((p) => `<p>${esc(p)}</p>`).join("")}`),
  ];

  const locations = (c.locations as LooseRecord[]) || [];
  if (locations.length > 0) {
    journals.push(journal(
      `${c.title} — Locations`,
      `<h2>Key Locations</h2>` + locations.map((l) => `<h3>${esc(l.name)}</h3><p>${esc(l.description)}</p>`).join("")
    ));
  }

  const missions = (c.missions as LooseRecord[]) || [];
  missions.forEach((m, i) => {
    const objectives = (m.objectives as string[]) || [];
    const encounters = (m.encounters as string[]) || [];
    const rewards = (m.rewards as string[]) || [];
    journals.push(journal(
      `${c.title} — ${c.mode === "sandbox" ? "Punct de plecare" : `Misiunea ${i + 1}`}: ${m.title}`,
      `<h3>${esc(m.title)} <small>(${esc(m.difficulty)})</small></h3><p>${esc(m.description)}</p>` +
      (objectives.length ? `<h4>Objectives</h4><ul>${objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : "") +
      (encounters.length ? `<h4>Encounters</h4><ul>${encounters.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : "") +
      (rewards.length ? `<h4>Recompense</h4><ul>${rewards.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : "")
    ));
  });

  const npcLoop = npcs;
  npcLoop.forEach((n) => {
    const conn =
      n.connection || n.connection_to_lara || n.connection_to_character || "";
    journals.push(journal(`NPC — ${n.name}`, `<h3>${esc(n.name)}</h3><p><strong>${esc(n.role)}</strong></p><p>${esc(n.personality)}</p>${conn ? `<p><em>Relationship:</em> ${esc(conn)}</p>` : ""}`));
  });

  const actors = npcs.map((n) => {
    const conn = n.connection || n.connection_to_lara || n.connection_to_character || "";
    return {
      name: n.name,
      type: "npc",
      system: {
        details: {
          biography: `${n.personality || ""}${conn ? `\n\nRelationship with ${characterName || "the main character"}: ${conn}` : ""}`,
        },
      },
    };
  });

  if (((c.endings as string[]) || []).length > 0) {
    journals.push(journal(`${c.title} — Future Directions`, `<h2>Future Directions</h2><ul>${((c.endings as string[]) || []).map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`));
  }

  return {
    name: c.title || "Campanie Pragma",
    system: "pragma-export",
    journals,
    actors,
    scenes: [],
    meta: {
      exportedAt: new Date().toISOString(),
      source: "PRAGMA Campaign Generator",
      setting: c.setting || "",
      tone: c.tone || "",
    },
  };
}

/**
 * Document HTML optimizat pentru tipar (Faza 7): fonturi medievale, fundal
 * pergament, paginare curată. Se deschide într-o fereastră nouă și se apelează
 * print() → utilizatorul alege „Salvează ca PDF".
 */
export function campaignToPrintHtml(
  c: LooseRecord,
  characterName = ""
): string {
  const missions = ((c.missions as LooseRecord[]) || [])
    .map((m, i) => {
      const objectives = (m.objectives as string[]) || [];
      const encounters = (m.encounters as string[]) || [];
      const rewards = (m.rewards as string[]) || [];
      return `
      <section class="card">
        <h3><span class="num">${i + 1}.</span> ${esc(m.title)} <span class="diff">(${esc(m.difficulty)})</span></h3>
        <p>${esc(m.description)}</p>
        ${objectives.length ? `<h4>Objectives</h4><ul>${objectives.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}
        ${encounters.length ? `<h4>Encounters</h4><ul>${encounters.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}
        ${rewards.length ? `<h4>Rewards / Consequences</h4><ul>${rewards.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}
      </section>`;
    })
    .join("");

  const locations = ((c.locations as LooseRecord[]) || [])
    .map((l) => `<section class="card"><h3>${esc(l.name)} <span class="diff">(${esc(l.vibe || "decor")})</span></h3><p>${esc(l.description)}</p></section>`)
    .join("");

  const npcs = ((c.npcs as LooseRecord[]) || [])
    .map((n) => {
      const conn = n.connection || n.connection_to_lara || n.connection_to_character || "";
      return `<div class="npc"><strong>${esc(n.name)}</strong> — ${esc(n.role)}<br/><span class="dim">${esc(n.personality)}${conn ? ` <em>(Relationship: ${esc(conn)})</em>` : ""}</span></div>`;
    })
    .join("");

  const mechanics = (c.mechanics as string[]) || [];
  const endings = (c.endings as string[]) || [];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${esc(c.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;700&family=Crimson+Pro:ital,wght@0,400;0,600;1,400&display=swap" rel="stylesheet"/>
<style>
  @page { size: A4; margin: 22mm 18mm; }
  body { font-family: 'Crimson Pro', Georgia, serif; color: #2b2115; background: #f6ecd7; line-height: 1.55; margin: 0; padding: 24px; }
  .sheet { max-width: 800px; margin: 0 auto; background: linear-gradient(180deg, #faf3df, #f3e7cb); padding: 48px 56px; box-shadow: 0 0 24px rgba(80,60,20,.25); border: 1px solid #d8c39a; }
  h1 { font-family: 'Cormorant Garamond', serif; font-size: 42px; margin: 0 0 4px; color: #4a3418; text-align: center; letter-spacing: .02em; }
  .sub { text-align: center; font-style: italic; color: #6b573a; margin-bottom: 26px; }
  h2 { font-family: 'Cormorant Garamond', serif; color: #7a5a20; border-bottom: 1.5px solid #b99a5f; padding-bottom: 3px; margin-top: 34px; font-size: 25px; }
  h3 { font-family: 'Cormorant Garamond', serif; color: #4a3418; margin-bottom: 4px; }
  h4 { color: #7a5a20; margin: 14px 0 4px; }
  .num { color: #7a5a20; }
  .diff { font-size: 13px; color: #8a7048; font-style: italic; font-weight: 400; }
  .card { page-break-inside: avoid; border-left: 3px solid #b99a5f; padding-left: 12px; margin: 16px 0; }
  ul { margin: 4px 0 10px 20px; padding: 0; }
  li { margin-bottom: 3px; }
  .npc { margin-bottom: 10px; page-break-inside: avoid; }
  .dim { color: #5d4d33; }
  footer { margin-top: 40px; text-align: center; color: #8a7048; font-style: italic; font-size: 13px; }
  @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; border: none; padding: 0; max-width: none; } section { orphans: 3; widows: 3; } }
</style>
</head>
<body>
<div class="sheet">
  <h1>${esc(c.title)}</h1>
  <div class="sub">${esc(c.setting)} · ${esc(c.tone)} · ${c.mode === "sandbox" ? "Free Mode / Sandbox" : "Mission-based Campaign"}${characterName ? ` · Character: <strong>${esc(characterName)}</strong>` : ""}${c.maturity_rating ? ` · ${esc(c.maturity_rating)}` : ""}</div>

  <h2>Premise</h2><p>${esc(c.premise)}</p>
  <h2>Context &amp; Lore</h2><p>${esc(c.lore)}</p>

  ${locations ? `<h2>Key Locations</h2>${locations}` : ""}
  ${missions.length ? `<h2>${c.mode === "sandbox" ? "Punctul de Plecare" : "Misiuni"}</h2>${missions}` : ""}
  ${npcs ? `<h2>Supporting Characters</h2>${npcs}` : ""}
  ${mechanics.length ? `<h2>Mecanici &amp; Dinamici</h2><ul>${mechanics.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
  ${endings.length ? `<h2>Future Directions</h2><ul>${endings.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : ""}

  <footer>Generat de PRAGMA Campaign Generator</footer>
</div>
<script>window.onload = () => setTimeout(() => window.print(), 400);</script>
</body>
</html>`;
}

/**
 * Vault Obsidian pentru Întreaga Bibliotecă (01 sep 2026) — un singur .md cu
 * toate personajele + campaniile, fiecare cu frontmatter și linkuri [[Nume]].
 */
export function libraryToObsidianVault(
  characters: LooseRecord[],
  campaigns: LooseRecord[]
): string {
  let md = `---\ntitle: "Pragma Library Vault"\nexportedAt: "${new Date().toISOString()}"\ncharacters: ${characters.length}\ncampaigns: ${campaigns.length}\ntags:\n  - pragma-vault\n---\n\n# Pragma Library Vault\n\n> Complete library export — ${characters.length} characters · ${campaigns.length} campaigns · ${new Date().toLocaleDateString("en-US")}\n\n`;
  if (characters.length) {
    md += `## Characters #character\n\n`;
    for (const ch of characters) {
      const name = String(ch.name || "Untitled");
      md += `### [[${esc(name)}]]\n`;
      md += `- **Role:** ${esc(ch.role)}\n- **Universe:** ${esc(ch.universe)}\n- **Personality:** ${esc(ch.personality)}\n`;
      if (ch.speech) md += `- **Speech:** ${esc(ch.speech)}\n`;
      if (ch.philosophy) md += `- **Philosophy:** ${esc(ch.philosophy)}\n`;
      if (ch.connections) md += `- **Connections:** ${esc(ch.connections)}\n`;
      if (ch.secrets) md += `- **Secrets:** ${esc(ch.secrets)}\n`;
      md += `\n`;
    }
  }
  if (campaigns.length) {
    md += `## Campaigns #campaign\n\n`;
    for (const c of campaigns) {
      const rec: any = c;
      const chName = String(rec.character?.name || "");
      md += `### [[${esc(rec.title || "Campaign")}]] — ${esc(rec.setting)} · ${esc(rec.tone)}\n`;
      if (chName) md += `*Character:* [[${esc(chName)}]]\n\n`;
      md += `${esc(rec.campaign?.premise || rec.premise || "")}\n\n`;
    }
  }
  return md;
}

/**
 * Export Notion JSON pentru bibliotecă (01 sep 2026) — array de pagini
 * compatibil cu importul Notion via API sau CSV (fiecare intrare = o pagină).
 */
export function libraryToNotionJson(
  characters: LooseRecord[],
  campaigns: LooseRecord[]
): LooseRecord {
  const pages: LooseRecord[] = [];
  for (const ch of characters) {
    pages.push({
      object: "page",
      type: "character",
      title: String(ch.name || "Untitled"),
      properties: {
        Name: String(ch.name || ""),
        Role: String(ch.role || ""),
        Universe: String(ch.universe || ""),
        Personality: String(ch.personality || ""),
      },
      content: String(ch.speech || "") + "\n\n" + String(ch.philosophy || ""),
    });
  }
  for (const c of campaigns) {
    const rec: any = c;
    pages.push({
      object: "page",
      type: "campaign",
      title: String(rec.title || rec.campaign?.title || "Campaign"),
      properties: {
        Setting: String(rec.setting || rec.campaign?.setting || ""),
        Tone: String(rec.tone || rec.campaign?.tone || ""),
        Mode: String(rec.mode || rec.campaign?.mode || ""),
        Maturity: String(rec.maturity || rec.maturity_rating || ""),
      },
      content: String(rec.campaign?.premise || rec.premise || "").slice(0, 500),
    });
  }
  return {
    object: "list",
    source: "PRAGMA Campaign Generator",
    exportedAt: new Date().toISOString(),
    characters: characters.length,
    campaigns: campaigns.length,
    pages,
  };
}

/**
 * Declanșează descărcarea unui fișier în browser (doar client-side).
 */
export function downloadFile(
  filename: string,
  content: string,
  mime: string
): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Cronica campaniei (26 august 2026) — Markdown. Etichetele de cadru sunt în
 * română (regula #1), conținutul cronicarului e cel generat (EN).
 * 12 sep (P4): frontmatter YAML în stil Vault (tag-uri #chronicle/#rpg) like
 * exportul Obsidian al campaniei — cronica intră direct în graf.
 */
export function chronicleToMarkdown(
  c: LooseRecord,
  chronicle: { title?: unknown; body?: unknown },
  characterLabel = "",
  model = ""
): string {
  const title = String(chronicle?.title || "").trim() || "The session chronicle";
  const body = String(chronicle?.body || "").trim();
  const esc = (s: unknown): string => String(s ?? "").replace(/"/g, "'");
  const meta = [
    String(c?.setting || ""),
    String(c?.tone || ""),
    characterLabel ? `Character: ${characterLabel}` : "",
    c?.maturity_rating ? String(c.maturity_rating) : "",
    new Date().toLocaleDateString("ro-RO"),
  ]
    .filter(Boolean)
    .join(" · ");
  const front = `---\ntitle: "${esc(title)}"\ncampaign: "${esc(c?.title || "untitled")}"\ncharacter: "${esc(characterLabel)}"\ndate: "${new Date().toISOString().slice(0, 10)}"\nmodel: "${esc(model)}"\ntags:\n  - chronicle\n  - rpg\n  - pragma\n---\n\n`;
  return `${front}# Campaign chronicle — ${String(c?.title || "untitled")}

*${meta}*

## ${title}

${body}

---

*Generat de PRAGMA Campaign Generator*
`;
}

/**
 * Cronica ca document HTML pentru tipar (→ „Salvează ca PDF"), același stil
 * pergament ca `campaignToPrintHtml`. Conținutul e escapzat HTML integral
 * (esc-ul modulului e doar pentru Obsidian, nu suficient aici).
 */
export function chronicleToPrintHtml(
  c: LooseRecord,
  chronicle: { title?: unknown; body?: unknown },
  characterLabel = ""
): string {
  const h = (s: unknown): string =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const title = String(chronicle?.title || "").trim() || "The session chronicle";
  const body = String(chronicle?.body || "").trim();
  const paragraphs = body
    .split(/\n{2,}/)
    .map((p) => `<p>${h(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Chronicle — ${h(c?.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;700&family=Crimson+Pro:ital,wght@0,400;0,600;1,400&display=swap" rel="stylesheet"/>
<style>
  @page { size: A4; margin: 22mm 18mm; }
  body { font-family: 'Crimson Pro', Georgia, serif; color: #2b2115; background: #f6ecd7; line-height: 1.65; margin: 0; padding: 24px; }
  .sheet { max-width: 760px; margin: 0 auto; background: linear-gradient(180deg, #faf3df, #f3e7cb); padding: 48px 56px; box-shadow: 0 0 24px rgba(80,60,20,.25); border: 1px solid #d8c39a; }
  h1 { font-family: 'Cormorant Garamond', serif; font-size: 34px; margin: 0 0 4px; color: #4a3418; text-align: center; letter-spacing: .02em; }
  .sub { text-align: center; font-style: italic; color: #6b573a; margin-bottom: 8px; font-size: 14px; }
  h2 { font-family: 'Cormorant Garamond', serif; color: #7a5a20; text-align: center; font-size: 27px; font-weight: 500; font-style: italic; margin: 26px 0 18px; }
  h2::after { content: ""; display: block; width: 120px; height: 1.5px; background: #b99a5f; margin: 10px auto 0; }
  p { margin: 0 0 14px; text-align: justify; }
  footer { margin-top: 40px; text-align: center; color: #8a7048; font-style: italic; font-size: 13px; }
  @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; border: none; padding: 0; max-width: none; } p { orphans: 3; widows: 3; } }
</style>
</head>
<body>
<div class="sheet">
  <h1>Campaign Chronicle</h1>
  <div class="sub">${h(c?.title)}${characterLabel ? ` · Character: <strong>${h(characterLabel)}</strong>` : ""}${c?.maturity_rating ? ` · ${h(c.maturity_rating)}` : ""}</div>
  <h2>${h(title)}</h2>
  ${paragraphs}
  <footer>Generat de PRAGMA Campaign Generator</footer>
</div>
<script>window.onload = () => setTimeout(() => window.print(), 400);</script>
</body>
</html>`;
}

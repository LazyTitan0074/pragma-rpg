// Export SillyTavern Character Card v2 — fișele Lara / Pragma → Tavern
// Zero dependințe, pur. Spec: https://github.com/malfoyslastname/character-card-spec-v2
type Loose = Record<string, unknown>;

export function characterToSillyTavern(char: Loose): Loose {
  const c = (char && typeof char === "object" ? char : {}) as Loose;
  const name = String(c.name || "Anon").trim() || "Anon";
  const role = String(c.role || "").trim();
  const universe = String(c.universe || "").trim();
  const appearance = String(c.appearance || (c as any).looks || "").trim();
  const personality = String(c.personality || "").trim();
  const speech = String(c.speech || "").trim();
  const philosophy = String(c.philosophy || (c as any).worldview || "").trim();
  const connections = String(c.connections || (c as any).relationships || "").trim();
  const secrets = String(c.secrets || "").trim();
  const age = String((c as any).age_range || (c as any).age || "").trim();

  const descParts = [
    role && `Role: ${role}`,
    age && `Age: ${age}`,
    universe && `Universe: ${universe}`,
    appearance && `Appearance: ${appearance}`,
    personality && `Personality: ${personality}`,
    philosophy && `Philosophy: ${philosophy}`,
    connections && `Connections: ${connections}`,
  ].filter(Boolean).join("\n\n");
  const description = descParts || `Character: ${name}`;

  const scenario = universe ? `You are in ${universe}. ${role ? `You meet ${name}, ${role}.` : ""}`.trim() : `You meet ${name}.`;

  const mesExample = speech
    ? `<START>\n{{user}}: Hello\n{{char}}: ${speech}\n`
    : `<START>\n{{user}}: Hello, ${name}!\n{{char}}: *smiles calmly* Hello. I've been expecting you.\n`;

  const creatorNotes = `Exported from PRAGMA Campaign Generator — ${new Date().toLocaleDateString("ro-RO")}. Original character: ${name}.`;

  return {
    spec: "chara_card_v2",
    spec_version: "2.0",
    data: {
      name,
      description,
      personality: personality || description,
      scenario,
      first_mes: `*${name} looks at you, ${appearance ? appearance.slice(0, 80) + " — " : ""}her presence shifts the room.*`,
      mes_example: mesExample,
      creator_notes: creatorNotes,
      system_prompt: `You are ${name}. ${role ? `Role: ${role}.` : ""} ${personality}`.trim(),
      post_history_instructions: philosophy || "",
      alternate_greetings: [],
      character_book: {
        entries: [
          ...(secrets
            ? [
                {
                  keys: ["secret"],
                  content: secrets,
                  enabled: true,
                  insertion_order: 0,
                },
              ]
            : []),
        ],
      },
      tags: ["pragma", "lara", "rpg"],
      creator: "Pragma",
      character_version: "1.0",
      extensions: {
        pragma: {
          original: c,
          exportedAt: new Date().toISOString(),
        },
      },
    },
  };
}

export function downloadSillyTavern(char: Loose, fileName?: string) {
  const c = (char && typeof char === "object" ? char : {}) as Loose;
  const card = characterToSillyTavern(c);
  const safe = String(c.name || "personaj").toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  const json = JSON.stringify(card, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName || `silly_${safe}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

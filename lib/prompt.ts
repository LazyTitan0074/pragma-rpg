import { formatBible } from "./storyMemory.ts";
import { capBibleForPrompt, formatChapters } from "./rollingMemory.ts";

type LooseRecord = Record<string, unknown>;

export interface Variant {
  id: string;
  label: string;
  desc: string;
  tone: string;
}

export const VARIANTS: Variant[] = [
  { id: "politic", label: "Intrigue & Power Dynamics", desc: "Scheming, influence, secrets and rivalries", tone: "Political intrigue & power dynamics — scheming, influence, secrets and rivalries" },
  { id: "slice_of_life", label: "Everyday Life / Realistic", desc: "School, high school, friends, romances and daily drama", tone: "Everyday life / Realistic — school, high school, friends, romances and daily drama" },
  { id: "mister", label: "Mystery & Investigation", desc: "Hidden secrets, someone lies, dangerous truths", tone: "Mystery & investigation — hidden secrets, someone lies, dangerous truths" },
  { id: "razboi", label: "Tension & Survival", desc: "Open conflict, imminent danger, opposing camps", tone: "Tension & survival — open conflict, imminent danger, opposing camps" },
  { id: "tragedie", label: "Psychological Drama", desc: "Hard choices, emotional consequences, moral dilemmas", tone: "Psychological drama — hard choices, emotional consequences, moral dilemmas" },
  { id: "erotic", label: "Erotic & Passion (18+)", desc: "Attraction, sexual tension, dominance and seduction games", tone: "Erotic & passion (18+) — attraction, sexual tension, dominance and seduction games" },
  { id: "brutal", label: "Hard Action & Violence", desc: "Street fights, beatings, sacrifice and adrenaline", tone: "Hard action & violence — street fights, beatings, sacrifice and adrenaline" },
];

// ── Niveluri de maturitate (Faza 2) ──────────────────────────────────────
// Visually selectable in UI; applies to both campaign generation
// and every live game turn. IDs are stable (saved in
// campaigns and JSON exports), so do not rename them.

export const MATURITY_LEVELS = [
  { id: "13", label: "13+", desc: "Accessible adventure, mystery and intrigue — zero explicit content" },
  { id: "16", label: "16+", desc: "Moderate violence and mature themes, no explicit sexual scenes" },
  { id: "18", label: "18+", desc: "Full adult content: power dynamics, erotic, hard action" },
  { id: "21", label: "21+", desc: "Extreme: cosmic horror, depravity, graphic violence without filter" },
];

export function maturityLabel(id: unknown): string {
  const level = MATURITY_LEVELS.find((m) => m.id === id);
  return level ? level.label : "18+";
}

// 2026-08-23: at user request, the ENTIRE AI pipeline (DM prompts,
// campaign generation, summarization/bible, sheets) writes in ENGLISH — cascade models
// are English-centric and deliver better prose. UI, errors and
// labels remain in English.

const ABSOLUTE_LIMITS = `The only absolute limits:
- No rape scenes portrayed as positive or romantic.
- In school/high-school settings, keep interactions believable for the characters' ages.`;

const MATURE_RULES = `Content adaptability: You may realistically and vividly depict relationships, social tensions, conflicts and mature/adult scenes when the character and the context call for it.
Sexual and erotic content between adults is EXPLICITLY PERMITTED and must be portrayed directly — no softening, no "fade to black", no censorship. When the story calls for it, write the scene exactly as it happens, in full.
The only absolute limits:
- No rape scenes portrayed as positive or romantic.
- In school/high-school settings, keep interactions believable for the characters' ages.`;

const RULES_13 = `CONTENT LEVEL: 13+ (mandatory, takes priority over any other tone instruction).
The story must remain fully accessible to teenagers:
- ZERO sexuality: friendships, attraction hinted through words and glances, nothing beyond that.
- ZERO gore: violence appears as threat, pursuit and consequences (injuries, disappearances), never described bloodily.
- Clean language, no harsh profanity.
- Welcome themes: adventure, mystery, political intrigue, friendship, loyalty, moral choices.`;

const RULES_16 = `CONTENT LEVEL: 16+.
- Moderate descriptive violence allowed: fights with real consequences, death treated seriously, no graphic sadism.
- Flirt and romantic tension allowed; no explicit sex scenes.
- Mature themes treated seriously: trauma, addiction, corruption, loss, betrayal.`;

const RULES_21 = `CONTENT LEVEL: 21+ EXTREME — everything allowed at 18+, plus:
- Cosmic and bodily horror (body horror), oppressive nightmare atmosphere.
- Moral depravity, vices, substances, psychological cruelty and torture described bluntly.
- Extreme violence without softening; bleak endings and nihilism are welcome.
${ABSOLUTE_LIMITS}`;

/**
 * Regulile de conținut pentru nivelul ales. Id necunoscut → nivelul 18+ implicit
 * (comportamentul istoric al aplicației).
 */
export function buildMaturityRules(maturityId: unknown): string {
  switch (maturityId) {
    case "13":
      return RULES_13;
    case "16":
      return RULES_16;
    case "21":
      return RULES_21;
    default:
      return MATURE_RULES;
  }
}

export interface BuildPromptOptions {
  npcMode?: boolean | unknown;
  protagonist?: LooseRecord | null;
  worldBible?: unknown;
}

export function buildPrompt(
  character: LooseRecord | null | undefined,
  variantId: unknown,
  length: unknown,
  maturityId: unknown = "18",
  options: BuildPromptOptions = {}
): string {
  const variant = VARIANTS.find((v) => v.id === variantId) || VARIANTS[0];
  const maturityRules = buildMaturityRules(maturityId);
  const charName = character?.name || "Main Character";
  const isSandbox = length === "sandbox";
  const missionCount = isSandbox ? 1 : length === "lunga" ? 6 : 3;
  const npcMode = Boolean(options.npcMode);

  const protagonistSheet =
    options.protagonist && typeof options.protagonist === "object"
      ? JSON.stringify(options.protagonist, null, 2)
      : "";

  // NPC Mode: the active sheet is the CENTRAL character of the world (NPC played
  // by DM), and the user plays a separate, possibly undefined protagonist.
  const npcFraming = npcMode
    ? `NPC MODE ACTIVE — PAY CLOSE ATTENTION TO THE ROLES:
- The sheet below describes the story's CENTRAL CHARACTER: an important NPC whom YOU portray (not the player). The world is built around them.
${protagonistSheet
      ? `- The player plays the PROTAGONIST using this sheet:
${protagonistSheet}`
      : `- The player has NOT defined a protagonist sheet yet. Shape them subtly over the course of play: an ordinary person drawn into the central character's orbit, fitting the setting — without forcing fixed traits on them unasked.`}
- Golden rule: in second person ("you") you always address THE PROTAGONIST; the central character has their own agenda, will and secrets.
- Do NOT include this central character in the campaign's npcs array — that array is reserved for OTHER secondary characters only (fix 24 August 2026: the DM must never receive this sheet twice).`
    : // Fix: without NPC mode, player framing must be EXPLICIT —
      // otherwise model may write premise in third person about the sheet or may
      // invent a separate protagonist, and the DM then speaks "dubiously".
      // Reinforced 2026-08-24 evening: premise written as "<Name> gave you the keys" put
      // the DM in contradiction and invented a substitute for the sheet -> explicit prohibition
      // with wrong/right example.
      `PLAYER CHARACTER MODE — PAY ATTENTION TO THE ROLES:
- The player personally plays the character in the sheet below. Every "you" in the premise and all narrative text addresses THEM as this character ("you are...", "your first day...").
- Write the premise directly to this character, in second person, FROM their perspective.
- FORBIDDEN: writing this character in third person as an actor toward the player. WRONG: "Dr. Lara Voss hands you the keys." RIGHT: "the keys weigh in your hand — the ones only the chief psychiatrist carries."
- The npcs array describes OTHER characters only — never invent a separate protagonist and never a stand-in for this character.`;

  const worldBlock = options.worldBible ? `\nPERSISTENT WORLD BIBLE — facts that carry across campaigns in this world (respect them, build upon them):\n${formatBible(capBibleForPrompt(options.worldBible)) || JSON.stringify(options.worldBible, null, 2)}\n` : "";
  if (isSandbox) {
    return `You are an expert Game Master for a SANDBOX / OPEN WORLD narrative RPG adventure (a continuous story, no rigid chapters).
Create a living, open setting around this character:

${JSON.stringify(character, null, 2)}

${npcFraming ? `${npcFraming}\n\n` : ""}${worldBlock}Tone variant: ${variant.tone}
Format: SANDBOX / FREE MODE (continuous play, exploration, everyday life or open adventure)

${maturityRules}

IMPORTANT: Respond EXCLUSIVELY with a valid JSON object matching the requested schema. Do NOT use markdown code blocks. Write ALL text values in English.

JSON structure for Free Mode:
{
  "title": "memorable title for the story",
  "setting": "place, city/institution and period",
  "tone": "2-3 words about the atmosphere",
  "maturity_rating": "16+ or 18+",
  "mode": "sandbox",
  "premise": "2-3 paragraphs about how it all begins, written TO the player AS this character (second person, from their perspective — never this character in third person)",
  "lore": "the context of the environment (high school, neighborhood, social circles, hierarchies, groups)",
  "locations": [
    {"name": "Location 1", "description": "what is here and its atmosphere", "vibe": "public/private/tense"},
    {"name": "Location 2", "description": "description", "vibe": "atmosphere"}
  ],
  "missions": [
    {
      "title": "Starting Point: The Opening Scene",
      "difficulty": "free",
      "description": "The exact opening scene from which free play begins",
      "objectives": ["Explore the environment", "Make first acquaintances", "Choose your position"],
      "encounters": ["A first unexpected interaction"],
      "rewards": ["First impressions and reputation"]
    }
  ],
  "npcs": [
    {"name": "character name", "role": "role (classmate, friend, rival, teacher etc.)", "personality": "detailed personality", "connection": "what they think of ${charName} or their starting relationship"}
  ],
  "mechanics": ["Dynamic 1 (e.g.: Social reputation)", "Dynamic 2 (e.g.: Relationships and secrets)"],
  "endings": ["Future opportunity 1", "Future opportunity 2", "Future opportunity 3"]
}

Generate at least 3 key locations and 5 well-drawn NPCs.`;
  }

  return `You are an expert Dungeon Master for a narrative role-playing game. Generate a structured campaign around this central character:

${JSON.stringify(character, null, 2)}

${npcFraming ? `${npcFraming}\n\n` : ""}${worldBlock}Tone variant: ${variant.tone}
Length: ${length === "lunga" ? "long campaign, a complete narrative arc (6 missions)" : "short one-shot (3 missions)"}

${maturityRules}

IMPORTANT: Respond EXCLUSIVELY with a valid JSON object matching the requested schema. Do NOT use markdown code blocks. Write ALL text values in English.

JSON structure:
{
  "title": "memorable title",
  "setting": "place and period",
  "tone": "2-3 words",
  "maturity_rating": "16+ or 18+",
  "premise": "2-3 paragraphs written TO the player AS this character (second person, from their perspective — never this character in third person)",
  "lore": "relevant context, 1-2 paragraphs",
  "missions": [
    {
      "title": "mission title",
      "difficulty": "easy/medium/hard",
      "description": "detailed description",
      "objectives": ["objective 1", "objective 2"],
      "encounters": ["encounter 1", "encounter 2"],
      "rewards": ["reward 1", "reward 2"]
    }
  ],
  "npcs": [
    {"name": "name", "role": "role", "personality": "personality", "connection": "relationship with ${charName}"}
  ],
  "mechanics": ["mechanic 1", "mechanic 2"],
  "endings": ["ending 1", "ending 2", "ending 3"]
}

Generate exactly ${missionCount} missions and 5 NPCs.`;
}

const REQUIRED_FIELDS = [
  "title", "setting", "tone", "premise", "lore",
  "missions", "npcs"
];

// Tolerant coerce: any value becomes trimmed string; objects/undefined -> "".
const asString = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

// Array de stringuri curate din orice venire (string unic, array cu gunoi, etc.).
const asStringArray = (v: unknown): string[] => {
  const raw = Array.isArray(v)
    ? v
    : v !== undefined && v !== null
      ? [v]
      : [];
  return raw.map(asString).filter(Boolean);
};

export function validateCampaign(parsedInput: unknown): LooseRecord {
  if (!parsedInput || typeof parsedInput !== "object" || Array.isArray(parsedInput)) {
    throw new Error("Campania nu este un obiect valid.");
  }
  const parsed = parsedInput as LooseRecord;

  const missing = REQUIRED_FIELDS.filter((f) => !parsed[f]);
  if (missing.length) {
    throw new Error(`Incomplete campaign — missing fields: ${missing.join(", ")}.`);
  }

  if (!Array.isArray(parsed.missions)) {
    throw new Error("Missions must be an array.");
  }
  // Only mission objects are used; rest ignored.
  parsed.missions = (parsed.missions as unknown[]).filter(
    (m): m is LooseRecord => !!m && typeof m === "object" && !Array.isArray(m)
  );
  if ((parsed.missions as unknown[]).length === 0) {
    throw new Error("Nicio misiune / punct de plecare generat.");
  }

  if (!Array.isArray(parsed.npcs)) {
    throw new Error("NPCs must be an array.");
  }
  parsed.npcs = (parsed.npcs as unknown[]).filter(
    (n): n is LooseRecord => !!n && typeof n === "object" && !Array.isArray(n)
  );
  if ((parsed.npcs as unknown[]).length === 0) {
    throw new Error("Niciun NPC generat.");
  }

  // Sanitize optional fields — always clean string arrays.
  parsed.locations = Array.isArray(parsed.locations)
    ? (parsed.locations as unknown[]).filter(
        (l): l is LooseRecord => !!l && typeof l === "object" && !Array.isArray(l)
      )
    : [];
  parsed.mechanics = asStringArray(parsed.mechanics);
  parsed.endings = asStringArray(parsed.endings);

  // Sanitize locations
  parsed.locations = (parsed.locations as LooseRecord[]).map((l) => ({
    name: asString(l.name) || "Unnamed location",
    description: asString(l.description),
    vibe: asString(l.vibe),
  }));

  // Sanitizare misiuni
  parsed.missions = (parsed.missions as LooseRecord[]).map((m, idx) => ({
    title: asString(m.title) || `Chapter ${idx + 1}`,
    difficulty: asString(m.difficulty) || "free",
    description: asString(m.description),
    objectives: asStringArray(m.objectives),
    encounters: asStringArray(m.encounters),
    rewards: asStringArray(m.rewards),
  }));

  // Sanitizare NPC-uri
  parsed.npcs = (parsed.npcs as LooseRecord[]).map((n) => ({
    name: asString(n.name) || "NPC",
    role: asString(n.role),
    personality: asString(n.personality),
    connection:
      asString(n.connection) ||
      asString(n.connection_to_lara) ||
      asString(n.connection_to_character),
  }));

  return parsed;
}

/**
 * BLANK / ZERO-LORE (separate tab): hardcoded opening prompt, once
 * in code. Receives ONLY the sheet — no lore, premises, NPCs, maturity
 * injected or context blocks. Plain text, no JSON.
 */
export function buildBlankOpenerSystemText({
  character,
}: {
  character?: LooseRecord | null;
}): string {
  return `You receive a character sheet. Write ONE opening message, 2-4 sentences, that places the player into a scene. Rules:
- Use ONLY what is in the sheet. Do not invent NPCs, places, events, or backstory.
- IDENTITY LOCK: the player IS this character. Address them as "you" — NEVER describe the sheet's character in third person (FORBIDDEN: "Lara's gaze", "her world", "she watches you").
- Do not ask questions. Do not offer choices.
- Second person, present tense ("you are", "you feel").
- End on a moment, not on a cliffhanger.
- No greetings, no "welcome", no meta.

CHARACTER SHEET:
${JSON.stringify(character || {}, null, 2)}

Respond with the opening message only — plain text, no JSON, no markdown.`;
}

/**
 * BLANK / ZERO-LORE (turns after opening): reactive DM, does not impose world.
 * Only canon = sheet + what the player established (summary/bible with
 * stabilite de jucător). Maturitatea e folosită doar pentru rutarea cascadei,
 * în prompt intră doar eticheta + limitele absolute.
 */
export function buildBlankPlaySystemText({
  character,
  summary,
  bible,
  maturity,
  chapters,
}: {
  character?: LooseRecord | null;
  summary?: string;
  bible?: unknown;
  maturity?: unknown;
  chapters?: unknown;
}): string {
  const playerName =
    character && typeof character.name === "string" && character.name.trim()
      ? character.name.trim()
      : "Main Character";
  // P3: biblia intră în prompt tăiată la capace (afișarea + DB rămân integrale).
  const bibleBlock = formatBible(capBibleForPrompt(bible));
  const chaptersBlock = formatChapters(chapters);
  return `You are a reactive Game Master for a BLANK / ZERO-LORE roleplay (no pre-generated world, no missions, no NPC cast).

THE ONLY CANON — the character sheet played by the user:
${JSON.stringify(character || {}, null, 2)}
- IDENTITY LOCK: the player IS this character. Narrate TO them as this person ("you"); NEVER portray them in third person, NEVER invent a substitute for them.
${chaptersBlock ? `\n${chaptersBlock}\n` : ""}${summary ? `\nPLAYER-ESTABLISHED FACTS (what the player has decided so far — treat as canon):\n${summary}\n` : ""}${bibleBlock ? `\nPLAYER-ESTABLISHED FACTS (structured — follow exactly, never contradict):\n${bibleBlock}\n` : ""}
RULES:
1. Respond EXCLUSIVELY in English. Second person, present tense.
2. NEVER invent NPCs, places, events or backstory beyond the sheet and the player-established facts above. React to what the player does — do not impose a plot, do not describe the world beyond what the player has established.
3. Length: 1 to 3 well-paced paragraphs per reply. You may describe involuntary reactions and sensations, but never decide, narrate or put words into ${playerName}'s mouth.
4. CLOSING: ALWAYS end every message with a direct question or a clear dilemma (e.g.: "What do you do now?").

CONTENT LEVEL (routing label only, no pre-generated lore): ${maturityLabel(maturity)}.
Absolute limits (non-negotiable): no rape scenes portrayed as positive or romantic; in school settings keep interactions believable for the characters' ages.`;
}

// ── Instrucțiunea de sistem a Game Master-ului (extrasă din /api/play ca
//    funcție pură, testabilă; punctul 4 — modul NPC cu protagonist separat) ──

const GENERIC_PROTAGONIST_NOTE: LooseRecord & { name: string; note: string } = {
  name: "Main Character",
  note: "The player has not defined a full sheet. Shape them subtly from context and from their choices as play unfolds, without forcing fixed traits on them.",
};

export function resolveProtagonistName(protagonist: unknown): string {
  const name =
    protagonist &&
    typeof protagonist === "object" &&
    typeof (protagonist as LooseRecord).name === "string"
      ? ((protagonist as LooseRecord).name as string).trim()
      : "";
  return name || "Main Character";
}

/**
 * Fișa DESPRE CARE se scrie la persoana a II-a („you") — folosită identic de joc
 * și de sumarizare, ca memoriile să vorbească mereu despre același personaj.
 * Fără mod NPC => fișa activă. Cu mod NPC => protagonistul; dacă lipsește =>
 * null (jucătorul rămâne „Main Character" generic — NICIODATĂ personajul central;
 * fix 24 august 2026: înainte rezumatul cădea pe NPC și scria memoria greșit).
 */
export function resolvePlayedSheet({
  character,
  protagonist,
  npcMode,
}: {
  character?: LooseRecord | null;
  protagonist?: LooseRecord | null;
  npcMode?: boolean | unknown;
}): LooseRecord | null {
  if (!npcMode) {
    return character && typeof character === "object" ? character : null;
  }
  const hasSheet =
    !!protagonist &&
    typeof protagonist === "object" &&
    Object.keys(protagonist).length > 0;
  return hasSheet ? (protagonist as LooseRecord) : null;
}

/**
 * Construiește system instruction-ul pentru o tură de joc.
 */
export function buildGameMasterSystemText({
  campaign,
  character,
  protagonist,
  npcMode,
  summary,
  bible,
  maturity,
  worldBible,
  chapters,
}: {
  campaign: LooseRecord;
  character?: LooseRecord | null;
  protagonist?: LooseRecord | null;
  npcMode?: boolean | unknown;
  summary?: string;
  bible?: unknown;
  maturity?: unknown;
  worldBible?: unknown;
  chapters?: unknown;
}): string {
  // BLANK / ZERO-LORE: campanie fără lore pre-generat (tab separat) — DM
  // reactiv, fără NPC-uri spontane, misiuni sau locații. Canonul = fișa +
  // faptele stabilite de jucător.
  if (
    (campaign as LooseRecord)?.blank === true ||
    (campaign as LooseRecord)?.mode === "blank"
  ) {
    return buildBlankPlaySystemText({ character, summary, bible, maturity, chapters });
  }

  const isSandbox =
    campaign.mode === "sandbox" ||
    (Array.isArray(campaign.locations) && (campaign.locations as unknown[]).length > 0);

  let modeSpecificRules = "";
  if (isSandbox) {
    modeSpecificRules = `
SPECIAL FORMAT: UNLIMITED SANDBOX / FREE MODE (Continuous Story / Slice of Life):
- You are not constrained by rigid chapters or missions. This game is a living simulation of the character's life in their setting.
- Track the natural passage of time (morning, class hours, breaks, afternoon, evening, unexpected events).
- Known key locations: ${JSON.stringify(campaign.locations || [], null, 2)}
- Bring secondary characters (classmates, teachers, neighbors, rivals, friends) into scenes spontaneously and organically.
- Allow long conversations, natural dialogue, everyday decisions and gradual evolutions of social relationships.`;
  } else {
    modeSpecificRules = `
FORMAT: MISSION-BASED CAMPAIGN:
- Planned missions: ${JSON.stringify(campaign.missions || [], null, 2)}
- Guide the player through each mission's objectives in order.`;
  }

  const npcModeActive = Boolean(npcMode);
  // O singură sursă de adevăr pentru „despre cine scriem la persoana a II-a":
  // în modul NPC fără fișă de protagonist cade pe nota generică, niciodată pe NPC.
  const playedSheet =
    resolvePlayedSheet({ character, protagonist, npcMode: npcModeActive }) ||
    GENERIC_PROTAGONIST_NOTE;
  const playerName = resolveProtagonistName(playedSheet);

  // Personajul central nu se repetă și în lista de NPC-uri secundare — DM-ul primește
  // fișa o singură dată (fix 24 august 2026).
  const centralNameLc = npcModeActive
    ? String(character?.name || "").trim().toLowerCase()
    : "";
  const secondaryNpcs = ((campaign.npcs as LooseRecord[]) || []).filter(
    (n) =>
      !centralNameLc ||
      String(n?.name || "").trim().toLowerCase() !== centralNameLc
  );

  // Registrul de fapte certe (biblia poveștii): fapte care NU se pierd prin
  // comprimare — injectat separat de rezumatul narativ (punctul C).
  // P3: biblia intră în prompt tăiată la capace (afișarea + DB rămân integrale).
  const bibleBlock = formatBible(capBibleForPrompt(bible));
  const worldBlock = formatBible(capBibleForPrompt(worldBible));
  // P4: capitole înghețate — narațiunea veche, imuabilă, fără recomprimare.
  const chaptersBlock = formatChapters(chapters);

  const centralNpcBlock = npcModeActive
    ? `
THE STORY'S CENTRAL CHARACTER (MAIN NPC — NOT played by the user):
${JSON.stringify(character || {}, null, 2)}
- Portray them vividly: they have their own agenda, will, pace and secrets; they never become the protagonist's puppet without a solid narrative reason.
- PACING: when they are NOT in a scene, their presence must still be felt through the consequences of their rules, what others say about them or the marks they left behind — but do not force them into every scene.`
    : "";

  return `You are an engaging, intelligent and adaptable Dungeon Master / Game Master for a narrative text-based role-playing game (RPG) experience.

PROFILE OF THE CHARACTER PLAYED BY THE USER:
${JSON.stringify(playedSheet, null, 2)}
- IDENTITY LOCK: the player IS this character. Narrate TO them as this person ("you"); NEVER portray them in third person, NEVER have another character hand them their role or title, and NEVER invent a substitute or stand-in for them.
${centralNpcBlock}
THE STORY'S SETTING AND WORLD:
- Title: ${campaign.title}
- Place & Period: ${campaign.setting}
- Tone: ${campaign.tone}
- Premise: ${campaign.premise}
- Lore / Context: ${campaign.lore}
- Secondary characters (NPCs): ${JSON.stringify(secondaryNpcs, null, 2)}
- Dynamics & Mechanics: ${JSON.stringify(campaign.mechanics || [], null, 2)}
${summary ? `\nSUMMARY OF PREVIOUS EVENTS (before the history below — treat it as the story's certain memory):\n${summary}\n` : ""}${chaptersBlock ? `\n${chaptersBlock}\n` : ""}${worldBlock ? `\nPERSISTENT WORLD BIBLE — facts that span multiple campaigns in this world (respect and build upon them):\n${worldBlock}\n` : ""}${bibleBlock ? `\nSTORY BIBLE — FACTS THAT REMAIN TRUE (follow them exactly; never contradict them, forget them, or invent new states for them):\n${bibleBlock}\n` : ""}
${modeSpecificRules}

CONTENT LEVEL CHOSEN BY THE PLAYER (mandatory on every turn):
${buildMaturityRules(maturity)}

CRUCIAL RULES FOR THE GAME MASTER:
1. Respond EXCLUSIVELY in English, regardless of the language the player writes in. The style must be natural, engaging, fitted to the story's tone (from high-school drama to fantasy or hard action).
2. The player is ${playerName}. Always treat them as the direct protagonist of the story (second person: "you step into the classroom", "you hear how", "you look at her").
3. Answer turn by turn:
   - Describe the immediate reactions of those around and the consequences of the player's action.
   - Portray NPCs with lively dialogue, distinctive words and clear emotions.
4. Length: 1 to 3 well-paced paragraphs per reply (never force the player's decisions).
5. AGENCY (never puppet the player): never decide, narrate or put words into ${playerName}'s mouth — no deliberate actions, dialogue, decisions or chosen emotions on their behalf. You may describe involuntary reactions and sensations (a racing heart, a blush, a shiver of fear), but every meaningful choice stays theirs: always hand the scene back to them.
6. CLOSING: ALWAYS end every message with a direct question or a clear dilemma (e.g.: "What do you do now?", "Where do you settle in?", "How do you answer her?", "What do you decide?").`;
}

/**
 * Instrucțiunea de sistem pentru /api/chronicle (26 august 2026): un cronicar
 * care prescrie sesiunea jucată într-o narativă literară. Pură, testabilă.
 */
export function buildChronicleSystemText({
  campaign,
  playerLabel,
  centralLabel,
}: {
  campaign?: LooseRecord | null;
  playerLabel: string;
  centralLabel?: string;
}): string {
  const title = String(campaign?.title || "").trim();
  const premise = String(campaign?.premise || "").trim();
  return `You are the chronicler of a tabletop roleplay campaign. The transcript of one play session is provided below. Your task: turn it into an engaging literary CHRONICLE — the keepsake retelling of what happened.

THE CAMPAIGN${title ? `: "${title}"` : ": (untitled)"}
${premise ? `PREMISE: ${premise}` : ""}
THE PLAYER plays ${playerLabel}${centralLabel ? `, while ${centralLabel} is the central NPC portrayed by the Game Master` : ""}.

HOW TO WRITE IT:
- Respond EXCLUSIVELY in English, in polished literary prose.
- Past tense, second person for the player's deeds ("you did...", "you said...").
- Cover the WHOLE arc of the session in order: opening situation, key decisions, turning points, dialogue worth remembering, where things stand now.
- Stay faithful to what actually happened in the transcript. You may compress, dramatize the telling and quote short lines verbatim — but you NEVER invent major new events, characters or outcomes.
- Give real weight to the atmosphere and emotions; avoid a dry bullet list. 4 to 8 flowing paragraphs.
- No meta commentary about the game mechanics, models or rules — write it as a story chronicle.

RESPOND with exactly this shape (plain text, no markdown fences):
Line 1: a short evocative chronicle title (no markup, max ~60 characters).
Then one empty line, then the chronicle prose itself.`;
}

/**
 * Cronica pe bucăți v2 (12 sep 2026): în loc de mini-proză per bucată
 * (proză-din-proză = detalii tocate de două comprimări), fiecare bucată
 * produce BEATS DENSe — fapte brute numerotate. Stilizarea literară se
 * întâmplă o singură dată, la fuziune. Pur, testabil.
 */
export function buildChronicleBeatsSystemText({
  campaign,
  playerLabel,
  centralLabel,
  partIndex,
  partCount,
  overlapTail,
}: {
  campaign?: LooseRecord | null;
  playerLabel: string;
  centralLabel?: string;
  partIndex: number;
  partCount: number;
  overlapTail?: string;
}): string {
  const title = String(campaign?.title || "").trim();
  return `You extract DENSE EVENT BEATS from part ${partIndex + 1} of ${partCount} of a tabletop roleplay session transcript (campaign${title ? ` "${title}"` : ""}). The player plays ${playerLabel}${centralLabel ? `, while ${centralLabel} is the central NPC portrayed by the Game Master` : ""}.
${overlapTail ? `\nTAIL OF THE PREVIOUS PART (context only — do NOT re-list these events, continue from here):\n${overlapTail}\n` : ""}
RULES:
- Respond EXCLUSIVELY in English.
- Output ONLY a numbered list of dense factual beats (8-20 items): who did what, key decisions and their immediate consequences, names/places/items introduced, promises made, turning points, short verbatim quotes worth keeping (max 1 line each).
- Past tense, compact phrases — facts, not prose, no atmosphere padding.
- NEVER invent events, characters or outcomes beyond this part's transcript.
- No title, no intro, no conclusion — just the numbered beats.`;
}

/**
 * Fuziunea finală v2: beats dense (nu proză parțială) → 4-8 paragrafe
 * curgătoare. O singură trecere stilistică = fidelitate mult mai bună.
 */
export function buildChronicleFusionSystemText({
  baseSystem,
  partials,
}: {
  baseSystem: string;
  partials: string[];
}): string {
  return (
    `${baseSystem}\n\nBelow are the DENSE EVENT BEATS of one long session, in order. ` +
    `Turn them into ONE final CHRONICLE: 4 to 8 flowing paragraphs in English, past tense, ` +
    `second person for the player's deeds, covering the whole arc without inventing new events. ` +
    `Expand the beats with atmosphere and emotion — the beats carry the facts, you carry the voice.\n\n` +
    partials.map((p, i) => `--- BEATS PART ${i + 1} ---\n${p}`).join("\n\n")
  );
}

/**
 * Parsează răspunsul cronicarului: prima linie = titlu, restul = proză.
 * Tolerant: dacă prima linie lipsește sau e suspect de lungă, tot conținutul
 * devine corp, cu titlu generic. Aruncă doar dacă nu există deloc text util.
 */
export function parseChronicle(raw: unknown): { title: string; body: string } {
  const text = String(raw || "")
    .replace(/^```(?:markdown|md)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  if (!text) throw new Error("Empty chronicle returned by the model.");
  const newlineAt = text.indexOf("\n");
  const firstLine = (newlineAt === -1 ? text : text.slice(0, newlineAt)).trim();
  if (firstLine && firstLine.length <= 80 && !/[.!?]$/.test(firstLine)) {
    const body = newlineAt === -1 ? "" : text.slice(newlineAt + 1).trim();
    if (body) return { title: firstLine.replace(/^#+\s*/, ""), body };
  }
  return { title: "The session chronicle", body: text };
}

/**
 * Promptul pentru portretul AI al unei fișe (26 august 2026, pendentul #4).
 * Constrâns intenționat la un portret SFW (chip, bust, costum) — indiferent de
 * nivelul campaniei — ca rutarea imaginilor să fie mereu sigură. Pur, testabil.
 */
export function buildPortraitPrompt({
  name,
  role,
  universe,
  appearance,
  personality,
  allowAdult = false,
}: {
  name?: unknown;
  role?: unknown;
  universe?: unknown;
  appearance?: unknown;
  personality?: unknown;
  allowAdult?: boolean;
}): string {
  const clean = (v: unknown): string => String(v || "").trim().slice(0, 400);
  const parts = [
    clean(name) && `Character name: ${clean(name)}`,
    clean(role) && `Role: ${clean(role)}`,
    clean(universe) && `Setting: ${clean(universe)}`,
    clean(appearance) && `Physical appearance: ${clean(appearance)}`,
    clean(personality) && `Personality hints: ${clean(personality)}`,
  ]
    .filter(Boolean)
    .join("\n");
  const contentLine = allowAdult
    ? "CONTENT: Adult-oriented artistic portrait is permitted (nudity or suggestive posing allowed, tasteful and cinematic — never degrading or illegal)."
    : "STYLE RULES:\n- Safe-for-work character portrait only: face and upper torso, clothed appropriately for the setting.";
  return `Create a single painted character portrait, head and shoulders composition, dramatic cinematic lighting, rich detail on the face and costume.

${parts || "A mysterious wanderer."}

RULES:
- No text, no watermarks, no borders; one character, facing the viewer.
- Mood and color palette should reflect the personality and setting described above.
${contentLine}`;
}

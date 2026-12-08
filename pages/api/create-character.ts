import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { runAiWaterfall, extractJson } from "../../lib/aiWaterfall";
import { validateCharacterSheet } from "../../lib/characters";
import { laraCanonJsonString } from "../../lib/laraCanon";

// Faza 5: transformă o cerință în limbaj liber („vrăjitoare rece din 1872")
// într-o fișă de personaj JSON completă, compatibilă cu generatorul de campanii.
// Cascada obligatorie: la conținut adult (18+/21+, implicit) Gemini e omis;
// continuarea: Groq → Mistral → Ollama local (lib/aiWaterfall.js).

const CANDIDATE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
];

const RATE_LIMIT_PER_MINUTE = 6;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "create-character", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many character creation requests. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  const useLaraCanon = req.body?.useLaraCanon === true;
  if (prompt.length < 10) {
    return res.status(400).json({
      error: "Describe the desired character in at least 10 characters (who they are, where they live, what you want from them).",
    });
  }

  // 23 august 2026: fișele se scriu în engleză (pipeline AI complet EN, decizie
  // utilizator) — ajung ca JSON în prompturile DM-ului și ale generatorului.
  // 27 aug: mod Lara canonic — baza fixă + lore utilizator peste.
  const baseInstruction = `You are an expert character-sheet creator for narrative role-playing games.
You receive a free-form request and turn it into a complete, vivid, playable sheet.
Respond EXCLUSIVELY with a valid JSON object — no markdown, no explanations — written in flawless English, regardless of the language of the request.

Mandatory schema of the JSON object:
{
  "name": "memorable name, credible in the chosen universe",
  "role": "the character's role/occupation",
  "universe": "the universe, the concrete place and period (e.g. \"Athens, 420 BC — a house with a peristyle\")",
  "appearance": "2-3 sentences about the physical look, with memorable details",
  "personality": "3-4 sentences: temperament, how they relate to others, hidden weaknesses",
  "speech": "how they speak: tone, rhythm, distinctive expressions",
  "philosophy": "one punchy sentence summing up their deepest vision or motivation",
  "connections": "2-3 notable ties (allies, enemies, debts, shared secrets)",
  "secrets": "1-2 secrets nobody tells you at first meeting"
}

RULES:
1. Every field is filled with real substance, never with commonplaces or emptiness.
2. If the request does not specify the universe, propose one that stands out and fits the role.
3. Faithfully honor the user's explicit wishes (age, tone, attitude, powers).`;

  const systemInstruction = useLaraCanon
    ? `${baseInstruction}

CANONICAL BASE — LARA (immutable core, you MUST preserve):
${laraCanonJsonString()}

TASK: The user provides ONLY lore/context to layer ON TOP of this canonical Lara base.
- Keep Lara's core identity: name=Lara, archetype, age_range 30-45, core_traits, voice, psychological_profile, disciplinary_framework, relationship_dynamic, interaction_rules, presence, core_quote.
- Adapt ONLY the layerable fields to the user's lore: role/universe/appearance/personality/speech/philosophy/connections/secrets — blend Lara's canon smoothly with the lore (e.g. if lore says "cyberpunk Night City", Lara remains Lara but placed there).
- Never contradict the canon core; lore enriches it, not replaces it.
- If lore conflicts with canon (e.g. "Lara is 19"), keep canon age_range and note youthfulness as appearance detail, not as age change.
- Output still the 9-field JSON in English, but deeply infused with Lara's canon.`
    : baseInstruction;

  const result = await runAiWaterfall({
    logRoute: "create-character",
    label: useLaraCanon ? "Creator personaje (Lara canon + lore)" : "Creator personaje",
    systemText: systemInstruction,
    turns: [{ role: "user", text: useLaraCanon ? `Lore to layer on Lara canon: ${prompt}` : `The user's request: ${prompt}` }],
    jsonMode: true,
    maxTokens: 2048,
    temperature: 0.8,
    geminiModels: CANDIDATE_MODELS,
    maturity:
      typeof req.body?.maturity === "string" && req.body.maturity ? req.body.maturity : "18",
    processText(raw) {
      return validateCharacterSheet(JSON.parse(extractJson(raw)));
    },
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Could not create the character sheet. Recent errors: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  return res.status(200).json({ character: result.value, model: result.provider });
}
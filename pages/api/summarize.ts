import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { formatTranscript, sanitizeBible } from "../../lib/storyMemory";
import { runAiWaterfall, extractJson } from "../../lib/aiWaterfall";
import { resolvePlayedSheet } from "../../lib/prompt";

// Cascade tier 1 (Gemini, only for 13+/16+). For adult content (18+/21+)
// Gemini e omis; continuarea: Groq → Mistral → Ollama local,
// handled transparently by lib/aiWaterfall.js. Maturity comes from client
// (summary of an 18+ story has no business at Gemini).
const CANDIDATE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-latest",
  "gemini-2.5-flash-lite",
];

const RATE_LIMIT_PER_MINUTE = 10;

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rl = await checkRateLimitDb(req, "summarize", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many summarization requests. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  const { character, campaign, messages, previousSummary, previousBible, maturity, npcMode, protagonist, blank } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Missing history to summarize (messages)." });
  }

  // P0: Blank summarization — ZERO pre-generated lore. No NPCs,
  // locations, or premises to track; the only canon is what the player established.
  // Same JSON form (sanitizeBible reused), but NPC sections remain
  // empty if player has not established anyone. New facts are appended at the end.
  const isBlank = blank === true || campaign?.blank === true || campaign?.mode === "blank";
  if (isBlank) {
    return summarizeBlank(req, res, { character, campaign, messages, previousSummary, previousBible, maturity });
  }

  // Second person in summary refers to PROTAGONIST. In NPC mode without protagonist sheet,
  // player is generic "Main Character" — summary writes about them,
  // NU despre personajul central (fix 24 august 2026, vezi resolvePlayedSheet).
  const played = resolvePlayedSheet({ character, protagonist, npcMode: Boolean(npcMode) });
  const charName = played?.name || "the Main Character";
  const storyTitle = campaign?.title || "the current story";
  const bibleText = previousBible
    ? `\nCURRENT FACT LEDGER (update it: add the new facts from the fragment, mark changed states — e.g. a promise fulfilled — and keep everything still valid):\n${JSON.stringify(previousBible)}`
    : "";

  // AI pipeline fully in English (user decision).
  // Model responds with EN keys; sanitizeBible maps them to canonical EN.
  const systemInstruction = `You are a meticulous archivist of an interactive RPG story ("${storyTitle}") whose main character is ${charName}.
You receive an older fragment of the game's transcript${previousSummary ? `, a previously existing summary` : ""}${previousBible ? " and the current fact ledger" : ""}.
Your task: produce ONE updated summary + one updated fact ledger, in English, that will replace everything old.

RULES FOR THE SUMMARY (the "summary" field):
1. ${previousSummary ? "Integrate the previous summary with the new events from the fragment — nothing important from it may be lost. Translate any older Romanian content into English." : "Cover all events from the fragment."}
2. Keep: decisions made by ${charName}, key events, the state of relationships with NPCs, promises, revealed secrets, important items/resources, open narrative threads.
3. Drop long atmospheric descriptions, full quotes and phrasing — substance only.
4. Write in second person ("you met...", "you promised that..."), concise adventure-journal style.
5. Structure the summary into EXACTLY these five sections, each with its label on its own line, followed by the content:
DECISIONS: the important choices made by ${charName} and their consequences.
NPCS: every character met, who they are and your current relationship with them (friendship, hostility, debt).
PROMISES AND SECRETS: what you promised yourself or others, secrets you learn or keep.
ITEMS AND RESOURCES: things acquired, lost or desired; money, favors, documents.
OPEN THREADS: unanswered questions, looming threats, unfulfilled plans.
Do not skip any section; if there is nothing to say for one, write "(nothing yet)".
6. Maximum ~500 words for the summary.

RULES FOR THE FACT LEDGER (the "bible" field): short list, no long sentences; each fact
remains until explicitly replaced or fulfilled; update states (e.g. "active" → "fulfilled",
"held" → "lost") when the fragment shows a change.
P3 (ledger hygiene): append genuinely NEW facts at the END of each list (never reorder old ones);
DROP facts that are fully resolved AND no longer matter (a used-up one-time item, a fulfilled
promise with no consequences) — keep the ledger under ~40 facts total. Never drop: wounds,
debts, obligations, unfulfilled promises, or the central character's state.

RULES FOR THE EVOLVING STATES (also inside the bible):
7. "central_npc": fill it ONLY if the story has a clearly defined CENTRAL NPC portrayed by you (NPC mode) — track how their side of the relationship evolves: current mood toward ${charName}, the progress of their own agenda, which of their secrets have already been revealed, and what happened in the last interaction. Leave empty strings/lists if not applicable.
8. "protagonist": ${charName}'s own evolving condition — wounds & lasting conditions, notable resources carried, current standing/reputation, and obligations others hold over them. Update from the fragment; leave empty if nothing applies.
9. "secondary_npcs": for the 2-4 most important secondary NPCs (from campaign npcs + those met in play, excluding the central NPC), track their evolving mood toward you, current stage/agenda, trust level, current location/whereabouts, relationship, and any secrets revealed. Keep it short, only NPCs that actually changed in this fragment. Leave empty array if none.
The input ledger may arrive with Romanian keys — always respond using the English keys of the shape below.

RESPOND EXCLUSIVELY with a valid JSON object of exactly this shape:
{"summary": "the structured summary text", "bible": {"decisions": ["..."], "npcs": [{"name": "...", "who": "...", "relation": "..."}], "promises_secrets": [{"text": "...", "status": "active|fulfilled|revealed"}], "items": [{"name": "...", "description": "...", "status": "held|lost|wanted"}], "open_threads": ["..."], "central_npc": {"name": "", "mood_toward_you": "", "agenda_progress": "", "revealed_secrets": [], "last_interaction": ""}, "protagonist": {"wounds": [], "resources": [], "reputation": "", "obligations": []}, "secondary_npcs": [{"name": "", "role": "", "mood": "", "stage": "", "trust": "", "location": "", "relationship": "", "secrets": []}]}}`;

  const userPrompt = `${previousSummary ? `PREVIOUS SUMMARY:\n${previousSummary}\n\n` : ""}${bibleText ? `${bibleText}\n\n` : ""}NEW TRANSCRIPT FRAGMENT:\n${formatTranscript(messages)}`;

  const result = await runAiWaterfall({
    logRoute: "summarize",
    label: "Rezumat",
    systemText: systemInstruction,
    turns: [{ role: "user", text: userPrompt }],
    jsonMode: true,
    maxTokens: 4096,
    temperature: 0.4,
    // Summarization runs in background, but not forever.
    maxAttemptMs: 115000,
    budgetMs: 250000,
    geminiModels: CANDIDATE_MODELS,
    maturity: typeof maturity === "string" && maturity ? maturity : "18",
    processText(raw) {
      const parsed = JSON.parse(extractJson(raw));
      const summaryText = typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : null;
      if (!summaryText) throw new Error("missing summary in AI response");
      return { summary: summaryText, bible: sanitizeBible(parsed.bible) };
    },
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Could not generate story summary. Recent errors: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  const value = result.value as any;
  return res.status(200).json({ summary: value.summary, bible: value.bible, model: result.provider });
}

/**
 * P0 — Blank summarization: zero lore. Only canon = what the player established
 * (decisions, places/facts invented by them, people they named). No
 * premature NPC/location sections — remain empty until the player establishes them.
 */
async function summarizeBlank(req: any, res: any, input: {
  character?: any; campaign?: any; messages: any[];
  previousSummary?: string; previousBible?: any; maturity?: unknown;
}) {
  const { character, campaign, messages, previousSummary, previousBible, maturity } = input;
  const charName =
    character && typeof character.name === "string" && character.name.trim()
      ? character.name.trim()
      : "the Main Character";
  const storyTitle = campaign?.title || "the current blank story";
  const bibleText = previousBible
    ? `\nCURRENT FACT LEDGER (update it: add the new player-established facts at the END, mark changed states, keep everything still valid, drop fully resolved trivia):\n${JSON.stringify(previousBible)}`
    : "";
  const systemInstruction = `You are a meticulous archivist of a BLANK / ZERO-LORE interactive roleplay ("${storyTitle}") whose main character is ${charName}. There is NO pre-generated world, no missions, no NPC cast — the ONLY canon is the character sheet plus what the player has established through play.
You receive an older fragment of the game's transcript${previousSummary ? `, a previously existing summary` : ""}${previousBible ? " and the current fact ledger" : ""}.
Your task: produce ONE updated summary + one updated fact ledger, in English, that will replace everything old.

RULES FOR THE SUMMARY (the "summary" field):
1. ${previousSummary ? "Integrate the previous summary with the new events from the fragment — nothing the PLAYER established may be lost. Translate any older Romanian content into English." : "Cover everything the PLAYER established in the fragment."}
2. Keep: the player's decisions and actions, places/facts the PLAYER invented or confirmed, people the PLAYER named or befriended, the player's stated goals and open threads.
3. NEVER record NPCs, places, events or backstory that the Game Master may have floated but the player did NOT confirm — only player-established canon.
4. Drop atmosphere and phrasing — substance only. Second person ("you decided...", "you named..."), concise journal style, max ~300 words.
5. Structure into EXACTLY these three sections, each label on its own line:
ESTABLISHED FACTS: what the player decided, invented or confirmed about the world.
PEOPLE: only people the PLAYER named, befriended or defined (or "(nobody yet)").
OPEN THREADS: the player's goals, unanswered questions, unfulfilled plans (or "(nothing yet)").

RULES FOR THE FACT LEDGER (the "bible" field): short list, no long sentences; new facts appended at the END; drop fully resolved trivia; keep under ~30 facts. Leave "npcs"/"secondary_npcs" EMPTY unless the player established someone.

RESPOND EXCLUSIVELY with a valid JSON object of exactly this shape:
{"summary": "the structured summary text", "bible": {"decisions": ["..."], "npcs": [{"name": "...", "who": "...", "relation": "..."}], "promises_secrets": [{"text": "...", "status": "active|fulfilled|revealed"}], "items": [{"name": "...", "description": "...", "status": "held|lost|wanted"}], "open_threads": ["..."]}}`;

  const userPrompt = `${previousSummary ? `PREVIOUS SUMMARY:\n${previousSummary}\n\n` : ""}${bibleText ? `${bibleText}\n\n` : ""}NEW TRANSCRIPT FRAGMENT:\n${formatTranscript(messages)}`;

  const result = await runAiWaterfall({
    logRoute: "summarize",
    label: "Rezumat-blank",
    systemText: systemInstruction,
    turns: [{ role: "user", text: userPrompt }],
    jsonMode: true,
    maxTokens: 2048,
    temperature: 0.4,
    maxAttemptMs: 115000,
    budgetMs: 250000,
    geminiModels: CANDIDATE_MODELS,
    maturity: typeof maturity === "string" && maturity ? maturity : "18",
    processText(raw) {
      const parsed = JSON.parse(extractJson(raw));
      const summaryText = typeof parsed.summary === "string" && parsed.summary.trim() ? parsed.summary.trim() : null;
      if (!summaryText) throw new Error("missing summary in AI response");
      return { summary: summaryText, bible: sanitizeBible(parsed.bible) };
    },
  });

  if (!result.value) {
    return res.status(502).json({
      error: `Nu s-a putut genera rezumatul sesiunii blank. Ultimele erori: ${result.failures.slice(-2).join(" | ")}`,
    });
  }

  const value = result.value as any;
  return res.status(200).json({ summary: value.summary, bible: value.bible, model: result.provider });
}
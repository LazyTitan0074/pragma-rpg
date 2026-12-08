// Advanced rolling memory — pure, testable helpers.
// P1 verbatim anchors · P2 anti-spiral guard · P3 bible caps · P4 chapters.

import {
  splitForSummarization,
  estimateMessagesTokens,
  SUMMARIZE_AFTER_MESSAGES,
  SUMMARIZE_AFTER_TOKENS,
  KEEP_RECENT_MESSAGES,
  sanitizeBible,
  type StoryMessage,
  type StoryBible,
} from "./storyMemory.ts";

// ── P1: ancore verbatim ──────────────────────────────────────────────
// The opening (first reply) always stays verbatim in the prompt — the DM
// never forgets what scene the story started in, even after hours of play.
export const ANCHOR_COUNT = 1;

export function getAnchorMessages(messages: unknown, count = ANCHOR_COUNT): StoryMessage[] {
  if (!Array.isArray(messages) || count <= 0) return [];
  return (messages as StoryMessage[]).slice(0, count);
}

/**
 * Stitch anchors in front of recent window (after a summarization trim),
 * no duplicates (recent is a slice of the same array — identical references).
 */
export function withAnchors(all: unknown, recent: unknown, count = ANCHOR_COUNT): StoryMessage[] {
  const anchors = getAnchorMessages(all, count);
  const rec = Array.isArray(recent) ? (recent as StoryMessage[]) : [];
  const anchorSet = new Set(anchors);
  const rest = rec.filter((m) => !anchorSet.has(m));
  return [...anchors, ...rest];
}

// ── P2: anti-spiral guard ──
// If summarization fails repeatedly (background 429), history grows unchecked
// toward 413. After N consecutive failures, we locally trim the middle (keep
// anchors + recent window) with notification — the game never dies.
export const SUMMARIZE_FAIL_LIMIT = 3;
export const EMERGENCY_MULTIPLIER = 2;

export function needsEmergencyTrim(messages: unknown): boolean {
  if (!Array.isArray(messages)) return false;
  const list = messages as StoryMessage[];
  return (
    list.length > SUMMARIZE_AFTER_MESSAGES * EMERGENCY_MULTIPLIER ||
    estimateMessagesTokens(list) > SUMMARIZE_AFTER_TOKENS * EMERGENCY_MULTIPLIER
  );
}

export function emergencyTrim(messages: unknown): StoryMessage[] {
  if (!Array.isArray(messages)) return [];
  const list = messages as StoryMessage[];
  const split = splitForSummarization(list);
  const recent = split ? split.recent : list.slice(-KEEP_RECENT_MESSAGES);
  return withAnchors(list, recent);
}

// ── P4: frozen chapters ──
// Single saturated summary (~500 words) loses fidelity on recompression. When it
// passes the threshold, we freeze it as an immutable chapter and restart from zero —
// the cumulative bible keeps facts, chapters keep the narrative.
export const CHAPTER_THRESHOLD_CHARS = 3000;
export const MAX_CHAPTERS = 3;

export function cleanChapters(chapters: unknown): string[] {
  if (!Array.isArray(chapters)) return [];
  return chapters
    .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    .map((c) => c.trim());
}

/**
 * If the fresh summary saturated the threshold, freeze it as a new chapter and
 * signal restart (client clears current summary — next cycle
 * summarizes only the new fragment). Otherwise chapters stay unchanged.
 */
export function maybeFreezeChapter(
  chapters: unknown,
  newSummary: unknown
): { chapters: string[]; restart: boolean } {
  const clean = cleanChapters(chapters);
  const summary = typeof newSummary === "string" ? newSummary.trim() : "";
  if (summary && summary.length > CHAPTER_THRESHOLD_CHARS) {
    return { chapters: [...clean, summary].slice(-MAX_CHAPTERS), restart: true };
  }
  return { chapters: clean, restart: false };
}

/** Render chapters as a block for the DM prompt. null if none. */
export function formatChapters(chapters: unknown): string | null {
  const clean = cleanChapters(chapters);
  if (!clean.length) return null;
  const lines = ["EARLIER CHAPTERS (frozen story so far — respect them, do not contradict):"];
  clean.forEach((c, i) => lines.push(`[Chapter ${i + 1}]\n${c}`));
  return lines.join("\n\n");
}

// ── P3: capace biblie pentru prompt ──────────────────────────────────
// Bible grows monotonically (facts never removed) -> every turn puts everything
// in the prompt. Caps trim for prompt (display/UI + DB stay intact).
// Model is instructed to append new facts at end -> slice(-cap) keeps
// cele mai noi; registrul protagonistului + NPC-ul central trec integral.
export const BIBLE_CAPS: Record<string, number> = {
  decizii: 20,
  npcs: 10,
  promisiuni_secrete: 15,
  obiecte: 15,
  fire_deschise: 10,
  npcs_secundari: 6,
};

export function capBibleForPrompt(bible: unknown): StoryBible | null {
  const clean = sanitizeBible(bible);
  if (!clean) return null;
  const cap = (arr: unknown, n: number): unknown =>
    Array.isArray(arr) && arr.length > n ? arr.slice(-n) : arr;
  return {
    ...clean,
    decizii: cap(clean.decizii, BIBLE_CAPS.decizii) as string[],
    npcs: cap(clean.npcs, BIBLE_CAPS.npcs) as StoryBible["npcs"],
    promisiuni_secrete: cap(clean.promisiuni_secrete, BIBLE_CAPS.promisiuni_secrete) as StoryBible["promisiuni_secrete"],
    obiecte: cap(clean.obiecte, BIBLE_CAPS.obiecte) as StoryBible["obiecte"],
    fire_deschise: cap(clean.fire_deschise, BIBLE_CAPS.fire_deschise) as string[],
    ...(clean.npcs_secundari
      ? { npcs_secundari: cap(clean.npcs_secundari, BIBLE_CAPS.npcs_secundari) as StoryBible["npcs_secundari"] }
      : {}),
  };
}

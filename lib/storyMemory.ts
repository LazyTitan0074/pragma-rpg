// Story memory: thresholds for rolling chat summarization.
// Fiecare salvare include tot istoricul chatului; sesiunile lungi umflau
// records until QuotaExceededError. Solution: when history exceeds
// SUMMARIZE_AFTER_MESSAGES messages, the old part is compressed by AI into a
// summary, and in chat/save only the last KEEP_RECENT_MESSAGES replies remain.
//
// 23 august 2026 (decizie cu utilizatorul): ferestrele modelelor cloud sunt
// huge (131k–1M tokens), and detail loss came from small thresholds,
// not from models. Raised 30->60 and 12->24: practical loss now starts after
// ~60 messages, with last 24 seen verbatim. Cost: larger input per turn
// (free tier quota consumption) — accepted knowingly.

export interface StoryMessage {
  role: string;
  text: string;
}

export const SUMMARIZE_AFTER_MESSAGES = 60;
export const KEEP_RECENT_MESSAGES = 24;

// Buget adaptiv pe tokeni (27 aug 2026, ROADMAP termen lung) — pragurile fixe 60/24
// remain as fallback for short messages, but long messages trigger summarization
// mai devreme pe baza tokenilor reali (4 chars ≈ 1 token EN). Contextul total al
// turului de joc e ~1000 (system) + transcript + bible + output, deci fereastra
// at 6000 tokens for transcript to leave room for Ollama 8192.
export const SUMMARIZE_AFTER_TOKENS = 4000;
export const KEEP_RECENT_TOKENS = 1500;

export function estimateTokens(text: string): number {
  if (!text || typeof text !== "string") return 0;
  return Math.ceil(text.length / 4);
}

export function estimateMessagesTokens(messages: StoryMessage[]): number {
  return estimateTokens(formatTranscript(messages));
}

export interface SplitResult {
  older: StoryMessage[];
  recent: StoryMessage[];
}

/**
 * Decides if history needs compression and returns the two chunks.
 * null = not yet
 * Adaptive logic: triggers if message count >60 OR tokens >6000.
 * Recent window is adaptively trimmed to fit 2000 tokens, but keeps
 * min 12 and max 36 messages (compatible with fixed 24). Short messages -> 60/24,
 * long messages -> earlier with token-based window.
 */
export function splitForSummarization(
  messages: unknown
): SplitResult | null {
  if (!Array.isArray(messages)) return null;
  const list = messages as StoryMessage[];
  const byCount = list.length > SUMMARIZE_AFTER_MESSAGES;
  const byTokens = estimateMessagesTokens(list) > SUMMARIZE_AFTER_TOKENS;
  if (!byCount && !byTokens) return null;

  // Find adaptive cut on tokens: recent <=2000 tokens
  let cut = list.length - KEEP_RECENT_MESSAGES;
  // If fixed recent (24) tokens exceed budget, shrink window down to 12 min
  let recentTokens = estimateMessagesTokens(list.slice(cut));
  while (recentTokens > KEEP_RECENT_TOKENS && cut < list.length - 12) {
    cut += 1;
    recentTokens = estimateMessagesTokens(list.slice(cut));
  }
  if (cut <= 0) return null;

  return {
    older: list.slice(0, cut),
    recent: list.slice(cut),
  };
}

/**
 * Format a message list as readable transcript for summarization prompt.
 * (Labels are model-facing -> English, like all AI context.)
 */
export function formatTranscript(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  return messages
    .map(
      (m: StoryMessage) =>
        `${
          m.role === "user" || m.role === "player" ? "PLAYER" : "GAME MASTER"
        }: ${m.text}`
    )
    .join("\n\n");
}

// ── Transcript splitting for chronicle ──
// 40+ messages in single call = ~20k tokens -> Groq 413 + Mistral 429/403.
// ~10k char chunks (~2500 tok) fit on Groq in 1-2s. Pure, testable.
export const CHRONICLE_CHUNK_CHARS = 10000;
export const CHRONICLE_MAX_CHUNKS = 10;

export function splitMessagesIntoChunks(
  messages: StoryMessage[],
  chunkChars = CHRONICLE_CHUNK_CHARS,
  maxChunks = CHRONICLE_MAX_CHUNKS
): StoryMessage[][] {
  const chunks: StoryMessage[][] = [];
  let current: StoryMessage[] = [];
  let currentLen = 0;
  for (const m of messages) {
    // +12 covers PLAYER:/GAME MASTER: labels + separators from formatTranscript
    const mLen = (m.text || "").length + 12;
    if (current.length > 0 && currentLen + mLen > chunkChars) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(m);
    currentLen += mLen;
  }
  if (current.length) chunks.push(current);
  // Huge session: keep first, last, and middle samples.
  // Number of omitted messages reported in UI — not cut silently.
  if (chunks.length > maxChunks) {
    const first = chunks[0];
    const last = chunks[chunks.length - 1];
    const middle = chunks.slice(1, -1);
    const keepMiddle = maxChunks - 2;
    const step = Math.max(1, Math.floor(middle.length / keepMiddle));
    const sampled: StoryMessage[][] = [];
    for (let i = 0; i < middle.length && sampled.length < keepMiddle; i += step) {
      sampled.push(middle[i]);
    }
    return [first, ...sampled, last];
  }
  return chunks;
}

// ── Amprenta cronicii pentru memoizare (12 sep 2026, P2+P3) ──
// A saved chronicle is valid as long as transcript has not grown: same
// message count + same tail. Avoids full regeneration (N calls +
// fuziune) la fiecare deschidere a panoului. Pur, testabil.
export interface SavedChronicle {
  title: string;
  body: string;
  /** How many messages the transcript had at generation. */
  messages: number;
  /** First 120 chars of last message — catches edits without growth. */
  tail: string;
  model?: string;
  updatedAt?: string;
}

export function chronicleFingerprint(messages: unknown): { count: number; tail: string } {
  const list = Array.isArray(messages) ? (messages as StoryMessage[]) : [];
  const last = list.length ? String((list[list.length - 1] as StoryMessage)?.text || "") : "";
  return { count: list.length, tail: last.slice(0, 120) };
}

export function isChronicleFresh(saved: unknown, messages: unknown): boolean {
  if (!saved || typeof saved !== "object") return false;
  const s = saved as Partial<SavedChronicle>;
  if (typeof s.title !== "string" || !s.title.trim()) return false;
  if (typeof s.body !== "string" || !s.body.trim()) return false;
  if (typeof s.messages !== "number") return false;
  const fp = chronicleFingerprint(messages);
  return s.messages === fp.count && String(s.tail || "") === fp.tail;
}

/** Curăță o cronică venită din salvare/JSON: null dacă nu e o cronică validă. */
export function sanitizeSavedChronicle(v: unknown): SavedChronicle | null {
  if (!v || typeof v !== "object") return null;
  const c = v as Partial<SavedChronicle>;
  if (typeof c.title !== "string" || !c.title.trim()) return null;
  if (typeof c.body !== "string" || !c.body.trim()) return null;
  return {
    title: c.title.trim(),
    body: c.body,
    messages: typeof c.messages === "number" ? c.messages : 0,
    tail: typeof c.tail === "string" ? c.tail : "",
    model: typeof c.model === "string" ? c.model : undefined,
    updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : undefined,
  };
}

// ── Biblia poveștii (punctul C): registrul structurat al faptelor certe ──
// Spre deosebire de rezumatul narativ (proză), registrul e listă de fapte cu
// stare — actualizat la fiecare sumarizare, injectat separat în promptul DM-ului,
// astfel încât promisiunile, NPC-urile și obiectele să nu fie niciodată pierdute.

type LooseRecord = Record<string, unknown>;

const asTrimmedString = (v: unknown): string =>
  typeof v === "string" ? v.trim() : "";

const asCleanList = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(asTrimmedString).filter(Boolean)
    : typeof v === "string" && v.trim()
      ? [v.trim()]
      : [];

// 23 august 2026: pipeline-ul AI scrie în engleză → modelul poate răspunde cu
// cheile EN; stocarea rămâne pe cheile canonice RO (UI, DB, exporturi neatinse).
// Doar stringurile trec (comportamentul istoric: non-string-urile se golesc).
function firstKey(obj: LooseRecord, ...keys: string[]): string {
  for (const k of keys) {
    if (typeof obj[k] === "string") return obj[k] as string;
  }
  return "";
}

function asFactList(v: unknown, keys: string[], aliases: Record<string, string[]> = {}): LooseRecord[] {
  if (!Array.isArray(v)) return [];
  const out: LooseRecord[] = [];
  for (const item of v) {
    if (typeof item === "string") {
      if (item.trim())
        out.push({
          [keys[0]]: item.trim(),
          ...(keys[1] ? { [keys[1]]: "" } : {}),
        });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const rec = item as LooseRecord;
    const fact: LooseRecord = {};
    let hasContent = false;
    keys.forEach((k, i) => {
      fact[k] = asTrimmedString(firstKey(rec, k, ...(aliases[k] || [])));
      if (i === 0 && fact[k]) hasContent = true;
    });
    if (hasContent) out.push(fact);
  }
  return out;
}

// Valorile de stare venite din pipeline-ul EN (24 august 2026) se voltajează pe
// canonicele românești — regula #1: UI-ul și exporturile rămân în română.
// Valorile deja românești sau libere (scrise de utilizator) trec neatinse.
const STARE_PROMISIUNI: Record<string, string> = {
  active: "activă",
  fulfilled: "împlinită",
  revealed: "dezvăluită",
};
const STARE_OBIECTE: Record<string, string> = {
  held: "deținut",
  lost: "pierdut",
  wanted: "dorit",
};

export interface CentralNpcState {
  nume: string;
  dispozitie: string;
  stadiu_agenda: string;
  secrete_dezvaluite: string[];
  ultima_interactiune: string;
}

export interface ProtagonistLedger {
  ranuri: string[];
  resurse: string[];
  reputatie: string;
  obligatiuni: string[];
}

export interface SecondaryNpcState {
  nume: string;
  rol?: string;
  dispozitie: string;
  stadiu: string;
  secrete?: string[];
  incredere?: string;
  locatie?: string;
  relatie?: string;
}

export interface StoryBible {
  decizii: string[];
  npcs: LooseRecord[];
  promisiuni_secrete: LooseRecord[];
  obiecte: LooseRecord[];
  fire_deschise: string[];
  npc_central?: CentralNpcState;
  protagonist_ledger?: ProtagonistLedger;
  npcs_secundari?: SecondaryNpcState[];
}

// 24 august 2026: stările EVOLUTIVE ale relației — dispoziția/agenda NPC-ului central
// (mod NPC) și registrul propriu al protagonistului. Secțiuni opționale: lipsesc din
// biblile vechi și dispar complet când nu au conținut. Acceptă cheile EN de la model.
function asCentralNpcState(v: unknown): CentralNpcState | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const rec = v as LooseRecord;
  const state: CentralNpcState = {
    nume: firstKey(rec, "nume", "name"),
    dispozitie: firstKey(rec, "dispozitie", "mood_toward_you", "mood"),
    stadiu_agenda: firstKey(rec, "stadiu_agenda", "agenda_progress", "agenda"),
    secrete_dezvaluite: asCleanList(
      rec.secrete_dezvaluite ?? rec.revealed_secrets ?? rec.secrets_revealed
    ),
    ultima_interactiune: firstKey(rec, "ultima_interactiune", "last_interaction"),
  };
  const hasContent =
    state.nume ||
    state.dispozitie ||
    state.stadiu_agenda ||
    state.secrete_dezvaluite.length > 0 ||
    state.ultima_interactiune;
  return hasContent ? state : null;
}

function asProtagonistLedger(v: unknown): ProtagonistLedger | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const rec = v as LooseRecord;
  const ledger: ProtagonistLedger = {
    ranuri: asCleanList(rec.ranuri ?? rec.wounds),
    resurse: asCleanList(rec.resurse ?? rec.resources),
    reputatie: firstKey(rec, "reputatie", "reputation"),
    obligatiuni: asCleanList(rec.obligatiuni ?? rec.obligations),
  };
  const hasContent =
    ledger.ranuri.length > 0 ||
    ledger.resurse.length > 0 ||
    ledger.reputatie ||
    ledger.obligatiuni.length > 0;
  return hasContent ? ledger : null;
}

function asSecondaryNpcStates(v: unknown): SecondaryNpcState[] | null {
  if (!Array.isArray(v)) return null;
  const out: SecondaryNpcState[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const rec = item as LooseRecord;
    const state: SecondaryNpcState = {
      nume: firstKey(rec, "nume", "name"),
      rol: firstKey(rec, "rol", "role") || undefined,
      dispozitie: firstKey(rec, "dispozitie", "mood", "mood_toward_you", "disposition"),
      stadiu: firstKey(rec, "stadiu", "stage", "agenda_progress", "progress", "status"),
      secrete: asCleanList(rec.secrete ?? rec.secrets ?? rec.revealed_secrets ?? rec.secrets_revealed),
      incredere: firstKey(rec, "incredere", "trust", "trust_level") || undefined,
      locatie: firstKey(rec, "locatie", "location", "whereabouts") || undefined,
      relatie: firstKey(rec, "relatie", "relationship", "relation") || undefined,
    };
    if (state.nume && (state.dispozitie || state.stadiu || (state.secrete && state.secrete.length) || state.incredere || state.locatie || state.relatie)) {
      out.push(state);
    }
  }
  return out.length ? out : null;
}

/**
 * Coercează tolerant orice venire de la AI la schema bibliei:
 * { decizii: string[], npcs: [{nume,cine,relatie}], promisiuni_secrete: [{text,stare}],
 *   obiecte: [{nume,descriere,stare}], fire_deschise: string[] }
 * Acceptă și cheile englezești produse de pipeline-ul EN (decizii/decisions etc.);
 * ieșirea e mereu pe cheile canonice românești.
 * null dacă nu există nicio faptă utilă
 */
export function sanitizeBible(parsed: unknown): StoryBible | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const src = parsed as LooseRecord;
  const bible: StoryBible = {
    decizii: asCleanList(src.decizii ?? src.decisions),
    npcs: asFactList(src.npcs, ["nume", "cine", "relatie"], {
      nume: ["name"],
      cine: ["who", "description"],
      relatie: ["relation", "relationship"],
    }),
    promisiuni_secrete: asFactList(
      src.promisiuni_secrete ?? src.promises_secrets ?? src.promises_and_secrets,
      ["text", "stare"],
      { stare: ["status", "state"] }
    ),
    obiecte: asFactList(src.obiecte ?? src.items, ["nume", "descriere", "stare"], {
      nume: ["name"],
      descriere: ["description"],
      stare: ["status", "state"],
    }),
    fire_deschise: asCleanList(src.fire_deschise ?? src.open_threads),
  };
  // Secțiunile evolutive se atașează DOAR când au conținut — biblile vechi și
  // răspunsurile fără mod NPC rămân identice cu schema clasică.
  const npcCentral = asCentralNpcState(
    src.npc_central ?? src.central_npc ?? src.central_character
  );
  if (npcCentral) bible.npc_central = npcCentral;
  const ledger = asProtagonistLedger(src.protagonist_ledger ?? src.protagonist);
  if (ledger) bible.protagonist_ledger = ledger;
  const secondary = asSecondaryNpcStates(
    src.npcs_secundari ?? src.secondary_npcs ?? src.secondary_npc_states ?? src.important_npcs
  );
  if (secondary) bible.npcs_secundari = secondary;
  for (const p of bible.promisiuni_secrete) {
    const ro = STARE_PROMISIUNI[String(p.stare || "").toLowerCase()];
    if (ro) p.stare = ro;
  }
  for (const o of bible.obiecte) {
    const ro = STARE_OBIECTE[String(o.stare || "").toLowerCase()];
    if (ro) o.stare = ro;
  }
  const total =
    bible.decizii.length +
    bible.npcs.length +
    bible.promisiuni_secrete.length +
    bible.obiecte.length +
    bible.fire_deschise.length +
    (bible.npc_central ? 1 : 0) +
    (bible.protagonist_ledger ? 1 : 0) +
    (bible.npcs_secundari ? bible.npcs_secundari.length : 0);
  return total > 0 ? bible : null;
}

/**
 * Randează biblia ca bloc lizibil pentru promptul DM-ului (nu JSON brut).
 * null dacă biblia lipsește sau e goală
 */
export function formatBible(bible: unknown): string | null {
  const clean = sanitizeBible(bible);
  if (!clean) return null;
  const lines: string[] = [];
  if (clean.decizii.length) {
    lines.push("DECISIONS MADE:");
    for (const d of clean.decizii) lines.push(`- ${d}`);
  }
  if (clean.npcs.length) {
    lines.push("NPCS MET:");
    for (const n of clean.npcs)
      lines.push(
        `- ${n.nume}${n.cine ? ` (${n.cine})` : ""}${
          n.relatie ? ` — relationship: ${n.relatie}` : ""
        }`
      );
  }
  if (clean.promisiuni_secrete.length) {
    lines.push("PROMISES AND SECRETS:");
    for (const p of clean.promisiuni_secrete)
      lines.push(`- ${p.text}${p.stare ? ` [${p.stare}]` : ""}`);
  }
  if (clean.obiecte.length) {
    lines.push("ITEMS AND RESOURCES:");
    for (const o of clean.obiecte)
      lines.push(
        `- ${o.nume}${o.descriere ? ` (${o.descriere})` : ""}${
          o.stare ? ` [${o.stare}]` : ""
        }`
      );
  }
  if (clean.fire_deschise.length) {
    lines.push("OPEN THREADS:");
    for (const f of clean.fire_deschise) lines.push(`- ${f}`);
  }
  if (clean.npc_central) {
    lines.push("THE CENTRAL CHARACTER'S STATE (how their side of the story evolves):");
    if (clean.npc_central.nume) lines.push(`- Name: ${clean.npc_central.nume}`);
    if (clean.npc_central.dispozitie)
      lines.push(`- Mood toward you: ${clean.npc_central.dispozitie}`);
    if (clean.npc_central.stadiu_agenda)
      lines.push(`- Agenda progress: ${clean.npc_central.stadiu_agenda}`);
    if (clean.npc_central.secrete_dezvaluite.length)
      lines.push(
        `- Secrets already revealed to you: ${clean.npc_central.secrete_dezvaluite.join("; ")}`
      );
    if (clean.npc_central.ultima_interactiune)
      lines.push(`- Last interaction: ${clean.npc_central.ultima_interactiune}`);
  }
  if (clean.protagonist_ledger) {
    lines.push("YOUR OWN STATE:");
    if (clean.protagonist_ledger.ranuri.length)
      lines.push(`- Wounds & conditions: ${clean.protagonist_ledger.ranuri.join("; ")}`);
    if (clean.protagonist_ledger.resurse.length)
      lines.push(`- Resources: ${clean.protagonist_ledger.resurse.join("; ")}`);
    if (clean.protagonist_ledger.reputatie)
      lines.push(`- Reputation: ${clean.protagonist_ledger.reputatie}`);
    if (clean.protagonist_ledger.obligatiuni.length)
      lines.push(
        `- Obligations on you: ${clean.protagonist_ledger.obligatiuni.join("; ")}`
      );
  }
  if (clean.npcs_secundari && clean.npcs_secundari.length) {
    lines.push("IMPORTANT SECONDARY NPCS (track how they change):");
    for (const s of clean.npcs_secundari) {
      const parts = [`- ${s.nume}${s.rol ? ` (${s.rol})` : ""}`];
      if (s.dispozitie) parts.push(`mood: ${s.dispozitie}`);
      if (s.stadiu) parts.push(`stage: ${s.stadiu}`);
      if (s.incredere) parts.push(`trust: ${s.incredere}`);
      if (s.locatie) parts.push(`location: ${s.locatie}`);
      if (s.relatie) parts.push(`relationship: ${s.relatie}`);
      if (s.secrete && s.secrete.length) parts.push(`secrets: ${s.secrete.join("; ")}`);
      lines.push(parts.join(" — "));
    }
  }
  return lines.length ? lines.join("\n") : null;
}

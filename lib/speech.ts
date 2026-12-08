// Voce (26 august 2026, pendentul #2): helperi puri pentru citirea replicilor
// DM-ului cu Web Speech API. Sinteza/recunoașterea vocală trăiește în
// GameSection; aici e doar logica testabilă fără browser.

export interface SpeechTurn {
  role: string;
  text: string;
}

/**
 * Curăță textul pentru sinteza vocală: scoate gardurile și marcajele markdown,
 * emoji-urile (citite urât de voci) și comprimă spațiile.
 */
export function cleanForSpeech(raw: unknown): string {
  let s = String(raw || "");
  s = s.replace(/```[\s\S]*?```/g, " "); // blocuri de cod întregi
  s = s.replace(/`([^`]*)`/g, "$1"); // cod inline — păstrează conținutul
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1"); // bold
  s = s.replace(/\*([^*\n]+)\*/g, "$1"); // italic
  s = s.replace(/^#{1,6}\s*/gm, ""); // headere markdown
  s = s.replace(
    /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu,
    ""
  ); // emoji + simboluri
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Ce replică trebuie citită acum? Doar când EXACT o replică nouă a apărut
 * față de contorul deja vorbit ȘI e de la GM (niciodată mesajele jucătorului).
 * Sărituri mai mari (restaurare salvare, reset) sau scăderi → nimic, doar se
 * realiniază contorul în componentă. Returnează null când nu e cazul.
 */
export function pickNewDmText(
  messages: unknown,
  spokenCount: number
): string | null {
  if (!Array.isArray(messages)) return null;
  if (messages.length !== spokenCount + 1) return null;
  const last = messages[messages.length - 1] as Partial<SpeechTurn> | undefined;
  if (!last || last.role === "user" || last.role === "player") return null;
  const text = typeof last.text === "string" ? last.text.trim() : "";
  return text || null;
}

// Voce per personaj (01 sep 2026): fiecare NPC primește pitch/rate distinct
// determinist din hash-ul numelui — fără dependențe, testabil, 0.8-1.2 pitch, 0.9-1.1 rate
export function voiceParamsForSpeaker(name: unknown): { pitch: number; rate: number } {
  const n = String(name || "").trim().toLowerCase() || "dm";
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  // pitch 0.85 - 1.15 (Lara mai gravă, Alex mai acută), rate 0.92 - 1.08
  const pitch = 0.85 + (h % 30) / 100; // 0.85-1.14
  const rate = 0.92 + ((h >> 5) % 16) / 100; // 0.92-1.07
  return { pitch: Math.round(pitch * 100) / 100, rate: Math.round(rate * 100) / 100 };
}

export function detectSpeaker(text: unknown, candidates: unknown): string | null {
  const t = String(text || "");
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const lower = t.toLowerCase();
  for (const c of candidates as any[]) {
    const n = String(c?.name || c?.nume || "").trim();
    if (!n) continue;
    // caută „Lara:" sau „**Lara**" sau „— Lara" la început sau în dialog
    const pat = n.toLowerCase();
    if (lower.includes(pat + ":") || lower.includes(`**${pat}**`) || lower.includes(`— ${pat}`) || lower.startsWith(pat + " ")) return n;
  }
  return null;
}

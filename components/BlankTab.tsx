import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ThemeContext, THEMES, loadSavedThemeId, MATURITY_COLORS, useSyncedThemeId } from "../lib/uiTheme";
import { MATURITY_LEVELS } from "../lib/prompt";
import { splitForSummarization } from "../lib/storyMemory";
import { withAnchors, needsEmergencyTrim, emergencyTrim, maybeFreezeChapter, SUMMARIZE_FAIL_LIMIT } from "../lib/rollingMemory";
import { postJsonRetry } from "../lib/clientFetch";
import CharactersLibrary from "./CharactersLibrary";
import CharacterCreator from "./CharacterCreator";
import GameSection from "./GameSection";
import ChroniclePanel from "./ChroniclePanel";
import { getDeviceId, syncSaveToServer } from "../lib/campaignHelpers";
import { planSync, isBlankRecord } from "../lib/savesSync";
import { mergeCampaignLists } from "../lib/exporters";

const CHARACTERS_KEY = "pragma_saved_characters_v1";
const STORAGE_KEY_BLANK = "pragma_blank_campaigns_v1";
const MAX_SAVED = 30;

// BLANK / ZERO-LORE — separate tab: only the sheet + 2-4 sentence opening,
// no pre-generated lore/NPCs/missions. Canon = sheet + what the player establishes.
// Maturity is used ONLY for cascade routing.
export default function BlankTab() {
  // Synced hook: initializer + mount guard —
  // entering from history on a saved session no longer sticks on default theme.
  const [themeId, setThemeId] = useSyncedThemeId();
  const theme = (THEMES[themeId] || THEMES.dark_gold).vars;

  useEffect(() => {
    const sync = () => {
      try {
        const id = loadSavedThemeId();
        if (id !== themeId && (THEMES as any)[id]) setThemeId(id);
      } catch {}
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "pragma_theme_v1" && e.newValue && (THEMES as any)[e.newValue]) setThemeId(e.newValue);
    };
    const onCustom = (e: any) => {
      const id = e.detail?.themeId || e.detail;
      if (typeof id === "string" && (THEMES as any)[id]) setThemeId(id);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", sync);
    window.addEventListener("pragma_theme_change", onCustom as any);
    document.addEventListener("visibilitychange", sync);
    const interval = setInterval(sync, 1000);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", sync); window.removeEventListener("pragma_theme_change", onCustom as any); document.removeEventListener("visibilitychange", sync); clearInterval(interval); };
  }, [themeId]);

  const [sheet, setSheet] = useState<any>(null);
  const [maturity, setMaturity] = useState("18");
  const [showLibrary, setShowLibrary] = useState(false);
  const [showCreator, setShowCreator] = useState(false);
  const [savedCharacters, setSavedCharacters] = useState<any[]>([]);
  const [campaign, setCampaign] = useState<any>(null);
  const [usedModel, setUsedModel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [showGame, setShowGame] = useState(false);
  const [gameMessages, setGameMessages] = useState<any[]>([]);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  // Session chronicle (on-demand panel, same as normal mode).
  // P2: persists in Blank slot + memoized by transcript.
  const [showChronicle, setShowChronicle] = useState(false);
  const [chronicle, setChronicle] = useState<any>(null);
  // P0: rolling blank memory — summary + bible + chapters (player facts only)
  const [storySummary, setStorySummary] = useState("");
  const [storyBible, setStoryBible] = useState<any>(null);
  const [storyChapters, setStoryChapters] = useState<string[]>([]);
  // P2: consecutive summarization failures -> local safety trim
  const summarizeFailRef = useRef(0);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHARACTERS_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setSavedCharacters(list);
      }
    } catch {}
    // load active session from separate Blank slot (when coming from /blank-history)
    try {
      const activeId = localStorage.getItem("pragma_blank_active_id");
      if (activeId) {
        const rawBlank = localStorage.getItem(STORAGE_KEY_BLANK);
        if (rawBlank) {
          const list = JSON.parse(rawBlank);
          const found = Array.isArray(list) ? list.find((x: any) => x.id === activeId) : null;
          if (found) {
            if (found.character) setSheet(found.character);
            if (found.campaign) setCampaign(found.campaign);
            setUsedModel(found.usedModel || null);
            setCurrentId(found.id);
            setMaturity(found.maturity || "18");
            setGameMessages(Array.isArray(found.gameMessages) ? found.gameMessages : []);
            setStorySummary(found.storySummary || "");
            setStoryBible(found.storyBible && typeof found.storyBible === "object" ? found.storyBible : null);
            setStoryChapters(Array.isArray(found.storyChapters) ? found.storyChapters.filter((c: any) => typeof c === "string" && c.trim()) : []);
            setChronicle(found.chronicle && typeof found.chronicle === "object" && typeof found.chronicle.title === "string" ? found.chronicle : null);
            if (Array.isArray(found.gameMessages) && found.gameMessages.length > 0) setShowGame(true);
          }
        }
        localStorage.removeItem("pragma_blank_active_id");
      }
    } catch {}
    // Sync slot Blank cu serverul (telefon ↔ PC): doar recordurile blank,
    // LWW + tombstones via planSync. Main list never sees them.
    (async () => {
      try {
        const res = await fetch("/api/saves");
        if (!res.ok) return;
        const data = await res.json();
        const blankMetas: any[] = (Array.isArray(data.campaigns) ? data.campaigns : []).filter((c: any) => isBlankRecord(c));
        const tombstones: any[] = Array.isArray(data.tombstones) ? data.tombstones : [];
        let localList: any[] = [];
        try {
          const raw = localStorage.getItem(STORAGE_KEY_BLANK);
          const parsed = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) localList = parsed;
        } catch {}
        const { toPush, toFetch, toDeleteLocally } = planSync(localList, blankMetas, tombstones);
        if (toDeleteLocally.length > 0) {
          const dead = new Set(toDeleteLocally.map((x: any) => x.id));
          localList = localList.filter((x: any) => !dead.has(x.id));
          try { localStorage.setItem(STORAGE_KEY_BLANK, JSON.stringify(localList)); } catch {}
        }
        await Promise.allSettled(toPush.map((item: any) => syncSaveToServer({ ...item, deviceId: getDeviceId() })));
        const pulled: any[] = [];
        for (const meta of toFetch.slice(0, MAX_SAVED)) {
          try {
            const r = await fetch(`/api/saves?id=${encodeURIComponent(meta.id)}`);
            if (!r.ok) break;
            const d = await r.json();
            if (d.record && isBlankRecord(d.record)) pulled.push(d.record);
          } catch { break; }
        }
        if (pulled.length > 0) {
          const merged = mergeCampaignLists(localList, pulled).slice(0, MAX_SAVED);
          try { localStorage.setItem(STORAGE_KEY_BLANK, JSON.stringify(merged)); } catch {}
        }
      } catch {}
    })();
  }, []);

  async function handleStart() {
    if (!sheet) {
      setError("Choose or create a character sheet first.");
      return;
    }
    setLoading(true);
    setError(null);
    setCampaign(null);
    setUsedModel(null);
    setShowGame(false);
    setGameMessages([]);
    setStorySummary("");
    setStoryBible(null);
    setStoryChapters([]);
    setChronicle(null);
    setShowChronicle(false);
    summarizeFailRef.current = 0;
    setStatus("Se deschide scena… (≈1–2s via Groq)");
    try {
      const result = await postJsonRetry("/api/blank-open", { character: sheet, maturity }, { retries: 2 });
      const data: any = result.data;
      if (!result.ok || !data?.reply) throw new Error(data?.error || `Eroare server (${result.status})`);
      const blankCampaign: any = {
        title: `Blank — ${sheet.name || "Untitled"}`,
        setting: sheet.universe || "Open world",
        tone: "blank",
        premise: "",
        lore: "",
        missions: [],
        npcs: [],
        mechanics: [],
        endings: [],
        locations: [],
        mode: "blank",
        blank: true,
        maturity_rating: maturity,
      };
      const newId = `blank_${Date.now()}`;
      setCampaign(blankCampaign);
      setUsedModel(data.model || null);
      setCurrentId(newId);
      setGameMessages([{ role: "model", text: data.reply }]);
      setShowGame(true);
    } catch (e) {
      setError((e as Error).message || "Eroare la deschidere.");
    } finally {
      setLoading(false);
      setStatus("");
    }
  }

  async function sendGameAction(actionText: string, customHistory: any[] | null = null) {
    if (!actionText.trim() || !campaign) return;
    const history = customHistory !== null ? customHistory : gameMessages;
    const newMessages = [...history, { role: "user", text: actionText.trim() }];
    setGameMessages(newMessages);
    setGameLoading(true);
    setGameError(null);
    try {
      // Streaming SSE first (first token ~0.3s) — fallback to
      // classic route if SSE fails, same as normal mode.
      const sseBody = {
        character: sheet, campaign, messages: newMessages, maturity,
        summary: storySummary || undefined,
        bible: storyBible || undefined,
        chapters: storyChapters.length ? storyChapters : undefined,
      };
      let replyText = "";
      let streamSucceeded = false;
      try {
        const res = await fetch("/api/play-stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sseBody),
          signal: AbortSignal.timeout(170000),
        });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          const baseChat = [...newMessages, { role: "model", text: "" }];
          setGameMessages(baseChat);
          let acc = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const obj = JSON.parse(raw);
                if (obj.token) {
                  acc += obj.token;
                  setGameMessages([...baseChat.slice(0, -1), { role: "model", text: acc }]);
                }
                if (obj.error) throw new Error(obj.error);
                if (obj.done) {
                  replyText = obj.text || acc;
                  streamSucceeded = true;
                }
              } catch {}
            }
          }
          if (acc) {
            replyText = acc;
            streamSucceeded = true;
          }
        } else {
          throw new Error("no sse");
        }
      } catch (streamErr) {
        if (!streamSucceeded) {
          const result = await postJsonRetry("/api/play", sseBody, { retries: 2 });
          const data: any = result.data;
          if (!result.ok || !data?.reply) throw new Error(data?.error || "Eroare la play");
          replyText = data.reply;
          streamSucceeded = true;
        }
      }
      if (!streamSucceeded || !replyText) throw new Error("No response was received from the Game Master.");
      let updatedChat = [...newMessages, { role: "model", text: replyText }];

      // P0: rolling blank memory (only player-established facts).
      // P1 anchors · P4 chapters · P2 anti-spiral guard.
      let currentSummary = storySummary;
      let currentBible = storyBible;
      let currentChapters = storyChapters;
      const split = splitForSummarization(updatedChat);
      if (split) {
        let summarized = false;
        try {
          const sresult = await postJsonRetry("/api/summarize", {
            character: sheet, campaign, blank: true,
            previousSummary: storySummary || undefined,
            previousBible: storyBible || undefined,
            messages: split.older, maturity,
          }, { retries: 1 });
          if (sresult.ok) {
            const sdata: any = sresult.data;
            if (sdata?.summary) {
              currentSummary = sdata.summary;
              if (sdata.bible) currentBible = sdata.bible;
              summarized = true;
              const frozen = maybeFreezeChapter(currentChapters, currentSummary);
              currentChapters = frozen.chapters;
              if (frozen.restart) currentSummary = "";
            }
          }
        } catch {}
        if (summarized) {
          summarizeFailRef.current = 0;
          updatedChat = withAnchors(updatedChat, split.recent);
        } else {
          summarizeFailRef.current += 1;
          if (summarizeFailRef.current >= SUMMARIZE_FAIL_LIMIT && needsEmergencyTrim(updatedChat)) {
            updatedChat = emergencyTrim(updatedChat);
            setStatus("⚠️ Memory is temporarily blocked — kept the beginning and recent messages.");
            setTimeout(() => setStatus(""), 6000);
          }
        }
      }
      setStorySummary(currentSummary);
      setStoryBible(currentBible);
      setStoryChapters(currentChapters);
      setGameMessages(updatedChat);
      // auto-save in Blank slot (local + server)
      const recId = currentId || `blank_${Date.now()}`;
      if (!currentId) setCurrentId(recId);
      persistBlank(buildBlankRec(recId, updatedChat, currentSummary, currentBible, currentChapters, chronicle));
    } catch (err) {
      setGameError((err as Error).message || "Eroare la trimitere.");
    } finally {
      setGameLoading(false);
    }
  }

  // Separate Blank slot: writes local + uploads to server (phone <-> PC).
  // Main list ignores blank records (filtered in useCampaignSync).
  function persistBlank(rec: any) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BLANK);
      const list = raw ? JSON.parse(raw) : [];
      const upd = [rec, ...(Array.isArray(list) ? list.filter((x: any) => x.id !== rec.id) : [])].slice(0, MAX_SAVED);
      localStorage.setItem(STORAGE_KEY_BLANK, JSON.stringify(upd));
    } catch {}
    syncSaveToServer(rec).catch(() => {});
  }

  // EXPLICIT save to Blank slot (local + server).
  async function handleSave() {
    if (!campaign || gameMessages.length === 0) return;
    const recId = currentId || `blank_${Date.now()}`;
    if (!currentId) setCurrentId(recId);
    persistBlank(buildBlankRec(recId, gameMessages, storySummary, storyBible, storyChapters, chronicle));
    setStatus("💾 Saved in the Blank slot (phone + PC).");
    setTimeout(() => setStatus(""), 2000);
  }

  function buildBlankRec(recId: string, chat: any[], summary?: string, bible?: any, chapters?: string[], chron?: any): any {
    return {
      id: recId, deviceId: getDeviceId(),
      title: campaign.title, setting: campaign.setting, tone: campaign.tone,
      mode: "blank", blank: true, maturity, usedModel,
      character: sheet, campaign, gameMessages: chat,
      storySummary: summary || "",
      storyBible: bible || null,
      storyChapters: Array.isArray(chapters) ? chapters : [],
      chronicle: chron && typeof chron === "object" ? chron : null,
      updatedAt: new Date().toISOString(),
    };
  }

  function handleReset() {
    setGameMessages([]);
    setCampaign(null);
    setShowGame(false);
    setShowChronicle(false);
    setChronicle(null);
    setCurrentId(null);
    setUsedModel(null);
    setGameError(null);
    setStorySummary("");
    setStoryBible(null);
    setStoryChapters([]);
  }

  return (
    <ThemeContext.Provider value={theme}>
      <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text }}>
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "24px 20px 60px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
            <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, margin: 0, color: theme.textBright }}>⬜ BLANK MODE — Zero lore</h1>
            <Link href="/blank-history" className="laramono" style={{ background: theme.panel, color: theme.gold, border: `1px solid ${theme.gold}`, padding: "8px 14px", fontSize: 12, textDecoration: "none", borderRadius: 4 }}>📜 BLANK HISTORY</Link>
            <Link href="/" className="laramono" style={{ background: theme.btnSecondary, color: theme.text, border: `1px solid ${theme.border}`, padding: "8px 14px", fontSize: 12, textDecoration: "none", borderRadius: 4 }}>← Back to game</Link>
          </div>

          <p style={{ fontSize: 13, color: theme.textDim, lineHeight: 1.6, margin: "0 0 16px" }}>
            Only the character sheet → a 2-4 sentence opening message → from there you lead, the DM only reacts.
            No pre-generated world, no NPCs, no missions. Your first reply becomes the lore.
          </p>

          <div style={{ background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 14, marginBottom: 16 }}>
            <div className="laramono" style={{ fontSize: 11, color: theme.gold, letterSpacing: "0.08em", marginBottom: 8 }}>🧑 YOUR SHEET — the only canon</div>
            {sheet ? (
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: theme.textBright }}>{sheet.name}</div>
                <div style={{ fontSize: 12, color: theme.textDim }}>{[sheet.role, sheet.universe].filter(Boolean).join(" · ") || "—"}</div>
              </div>
            ) : (
              <div style={{ fontSize: 13, color: theme.textMuted, fontStyle: "italic" }}>No sheet selected</div>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <button onClick={() => { setShowLibrary(true); setShowCreator(false); }} className="laramono" style={{ flex: 1, background: theme.btnSecondary, color: theme.text, border: `1px solid ${theme.border}`, padding: "8px 10px", fontSize: 11 }}>📚 Alege</button>
              <button onClick={() => { setShowCreator(true); setShowLibrary(false); }} className="laramono" style={{ flex: 1, background: theme.panel, color: theme.gold, border: `1px solid ${theme.gold}`, padding: "8px 10px", fontSize: 11 }}>🎭 Create</button>
            </div>
          </div>

          {showLibrary && (
            <CharactersLibrary characters={savedCharacters} activeName={sheet?.name || ""} onClose={() => setShowLibrary(false)} onUse={(item: any) => { setSheet(item); setShowLibrary(false); }} onDelete={() => {}} onExport={() => {}} />
          )}
          {showCreator && (
            <div style={{ marginBottom: 16, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 12, background: theme.panel }}>
              <CharacterCreator maturity={maturity} onApply={(s: any) => { setSheet(s); setShowCreator(false); }} onError={setError} />
            </div>
          )}

          <div style={{ display: "flex", gap: 6, marginBottom: 16, alignItems: "center", flexWrap: "wrap" }} title="Used only for cascade routing — no lore or rules are injected into the prompt.">
            <span className="laramono" style={{ fontSize: 11, color: theme.textMuted }}>Maturitate (doar rutare):</span>
            {MATURITY_LEVELS.map((m: any) => {
              const active = maturity === m.id;
              // @ts-ignore — culori semantice per nivel, identice pe toate temele
              const pill = MATURITY_COLORS[m.id];
              return <button key={m.id} onClick={() => setMaturity(m.id)} className="laramono" style={{ background: active ? pill : theme.panel, color: active ? "#fff" : theme.textMuted, border: `1px solid ${active ? pill : theme.border}`, padding: "8px 10px", fontSize: 11, borderRadius: 20 }}>{m.label}</button>;
            })}
          </div>

          <button onClick={handleStart} disabled={loading} className="laramono" style={{ width: "100%", background: loading ? theme.border : theme.gold, color: "#fff", border: `1px solid ${theme.gold}`, padding: "14px 20px", fontSize: 13, fontWeight: 700, borderRadius: 6, marginBottom: 12 }}>
            {loading ? "⏳ OPENING…" : "⬜ ENTER SCENE"}
          </button>
          {status && <div className="laramono" style={{ fontSize: 11, color: theme.textMuted, textAlign: "center", marginBottom: 12 }}>{status}</div>}
          {error && <div style={{ border: `1px solid ${theme.danger}`, background: theme.dangerBg, color: theme.dangerText, padding: "10px 14px", marginBottom: 12, fontSize: 13 }}>{error}</div>}

          {showGame && campaign && (
            <GameSection campaign={campaign} characterName={sheet?.name || "Tu"} messages={gameMessages} storySummary={storySummary} storyBible={storyBible} storyChapters={storyChapters} loading={gameLoading} error={gameError} sectionRef={{ current: null } as any} onSend={sendGameAction} onSave={handleSave} onReset={handleReset} onChronicle={() => setShowChronicle(true)} onRelations={() => {}} hideRelations={true} />
          )}

          {/* 📖 CRONICA BLANK — cronicarul scrie povestirea transcriptului curent + export .md/PDF (12 sep).
              Uses the same /api/chronicle as normal mode (title + transcript + maturity-for-routing-only).
              P2: persists in the Blank slot; P3: reopening shows the saved version if you have not played more. */}
          {showGame && showChronicle && campaign && (
            <ChroniclePanel
              campaign={campaign}
              characterLabel={sheet?.name || "Tu"}
              maturity={maturity}
              messages={gameMessages}
              initialChronicle={chronicle}
              onSaved={(c) => {
                setChronicle(c);
                if (currentId) persistBlank(buildBlankRec(currentId, gameMessages, storySummary, storyBible, storyChapters, c));
              }}
              onClose={() => setShowChronicle(false)}
            />
          )}
        </div>
      </div>
    </ThemeContext.Provider>
  );
}

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { ThemeContext, THEMES, loadSavedThemeId, MATURITY_COLORS, useSyncedThemeId } from "../lib/uiTheme";
import { VARIANTS, MATURITY_LEVELS } from "../lib/prompt";
import { splitForSummarization } from "../lib/storyMemory";
import { withAnchors, needsEmergencyTrim, emergencyTrim, maybeFreezeChapter, SUMMARIZE_FAIL_LIMIT } from "../lib/rollingMemory";
import { postJsonRetry } from "../lib/clientFetch";
import { downloadFile } from "../lib/exporters";
import CharactersLibrary from "./CharactersLibrary";
import CharacterCreator from "./CharacterCreator";
import GameSection from "./GameSection";
import ChroniclePanel from "./ChroniclePanel";
import { getDeviceId } from "../lib/campaignHelpers";

const CHARACTERS_KEY = "pragma_saved_characters_v1";
const STORAGE_KEY = "pragma_saved_campaigns_v1";
const STORAGE_KEY_NPC = "pragma_npc_campaigns_v1";
const MAX_SAVED_CAMPAIGNS = 30;

const DEFAULT_LARA: any = {
  name: "Lara",
  role: "Domina — Mistress of the House of Columns",
  universe: "Ancient Greece, Athens, 420 BC.",
  appearance: "Tall, black hair pulled back severely, a gaze that measures",
  personality: "Calm authority, discipline as care",
  speech: "Low, measured",
};

export default function NpcModeTab() {
  // Synced hook (same as BlankTab).
  const [themeId, setThemeId] = useSyncedThemeId();
  const theme = (THEMES[themeId] || THEMES.dark_gold).vars;

  // Sync theme with main page (localStorage + storage + focus + custom event + polling)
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
      if (id && (THEMES as any)[id]) setThemeId(id);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", sync);
    window.addEventListener("pragma_theme_change", onCustom as any);
    document.addEventListener("visibilitychange", sync);
    const interval = setInterval(sync, 1000);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", sync); window.removeEventListener("pragma_theme_change", onCustom as any); document.removeEventListener("visibilitychange", sync); clearInterval(interval); };
  }, [themeId]);

  const [playerSheet, setPlayerSheet] = useState<any>(null);
  const [aiSheet, setAiSheet] = useState<any>(DEFAULT_LARA);
  const [variant, setVariant] = useState("politic");
  const [length, setLength] = useState("sandbox");
  const [maturity, setMaturity] = useState("18");
  const [showCreatorFor, setShowCreatorFor] = useState<"player" | "ai" | null>(null);
  const [showLibraryFor, setShowLibraryFor] = useState<"player" | "ai" | null>(null);
  const [savedCharacters, setSavedCharacters] = useState<any[]>([]);
  const [campaign, setCampaign] = useState<any>(null);
  const [usedModel, setUsedModel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [showGame, setShowGame] = useState(false);
  const [gameMessages, setGameMessages] = useState<any[]>([]);
  const [storySummary, setStorySummary] = useState("");
  const [storyBible, setStoryBible] = useState<any>(null);
  // P4: frozen chapters — rolling memory like Blank/normal mode
  const [storyChapters, setStoryChapters] = useState<string[]>([]);
  // P2: consecutive summarization failures -> local safety trim
  const summarizeFailRef = useRef(0);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  // NPC Chronicle (same as normal mode — with npcMode + AI sheet).
  // P2: persists in local record + memoized by transcript.
  const [showChronicle, setShowChronicle] = useState(false);
  const [chronicle, setChronicle] = useState<any>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHARACTERS_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setSavedCharacters(list);
      }
    } catch {}
    // sync characters in background (best-effort)
    fetch("/api/characters").then(r=>r.json()).then(d=>{ if(Array.isArray(d.characters)) {
      const map = new Map(savedCharacters.map((c:any)=>[c.id,c]));
    }}).catch(()=>{});
    // load active campaign from separate NPC history (when coming from /npc-history)
    try {
      const activeId = localStorage.getItem("pragma_npc_active_id");
      if (activeId) {
        const rawNpc = localStorage.getItem(STORAGE_KEY_NPC);
        if (rawNpc) {
          const list = JSON.parse(rawNpc);
          const found = Array.isArray(list) ? list.find((x:any)=>x.id===activeId) : null;
          if (found) {
            setCampaign(found.campaign);
            setUsedModel(found.usedModel || null);
            setCurrentId(found.id);
            setVariant(found.variant || "politic");
            setLength(found.length || "sandbox");
            setMaturity(found.maturity || "18");
            // restore sheets
            if (found.character) setAiSheet(found.character);
            if (found.protagonist) setPlayerSheet(found.protagonist);
            // variant no longer matters — both slots are pure JSON
            setGameMessages(Array.isArray(found.gameMessages) ? found.gameMessages : []);
            setStorySummary(found.storySummary || "");
            setStoryBible(found.storyBible || null);
            setStoryChapters(Array.isArray(found.storyChapters) ? found.storyChapters.filter((c: any) => typeof c === "string" && c.trim()) : []);
            setChronicle(found.chronicle && typeof found.chronicle === "object" && typeof found.chronicle.title === "string" ? found.chronicle : null);
            if (Array.isArray(found.gameMessages) && found.gameMessages.length > 0) setShowGame(true);
          }
        }
        localStorage.removeItem("pragma_npc_active_id");
      }
    } catch {}
  }, []);

  const laraVariants = savedCharacters.filter((c:any) => /lara/i.test(c.name || ""));

  function applySheet(sheet: any, target: "player" | "ai") {
    if (target === "player") setPlayerSheet(sheet);
    else setAiSheet(sheet);
    setShowCreatorFor(null);
    setShowLibraryFor(null);
  }

  async function handleGenerate() {
    if (!playerSheet || !aiSheet) {
      setError("Choose/create both sheets: you and the AI (each with their own JSON).");
      return;
    }
    const pSheet = playerSheet;
    const aSheet = aiSheet;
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
    const newId = `camp_${Date.now()}`;
    setCurrentId(newId);
    const t0 = Date.now();
    setStatus(length === "long" ? "Generating long campaign… (~2 min)" : "Generating campaign…");
    try {
      // In both variants, character = aiSheet (central NPC), protagonist = playerSheet
      // Difference is just the "Lara" label (playerIsLara decides which sheet is Lara)
      const character = aSheet;
      const protagonist = pSheet;
      const result = await postJsonRetry("/api/generate", { character, variant, length, maturity, npcMode: true, protagonist }, { retries: 1 });
      const data: any = result.data;
      if (!result.ok || !data) throw new Error(data?.error || `Eroare server (${result.status})`);
      setCampaign(data.campaign);
      setUsedModel(data.usedModel);
      // local + server save (compatible with CampaignGenerator)
      const record: any = {
        id: newId,
        deviceId: getDeviceId(),
        title: data.campaign.title || "Campanie NPC",
        setting: data.campaign.setting || "",
        tone: data.campaign.tone || "",
        mode: data.campaign.mode || (length === "sandbox" ? "sandbox" : "missions"),
        variant, length, maturity, usedModel: data.usedModel,
        character, campaign: data.campaign, gameMessages: [], storySummary: "", storyBible: null, storyChapters: [], chronicle: null,
        npcMode: true, protagonist,
        updatedAt: new Date().toISOString(),
      };
      try {
        const raw = localStorage.getItem(STORAGE_KEY_NPC);
        const list = raw ? JSON.parse(raw) : [];
        const updated = [record, ...(Array.isArray(list) ? list.filter((x:any)=>x.id!==newId) : [])].slice(0, MAX_SAVED_CAMPAIGNS);
        localStorage.setItem(STORAGE_KEY_NPC, JSON.stringify(updated));
      } catch {}
    } catch (e) {
      setError((e as Error).message || "Eroare la generare.");
    } finally {
      setLoading(false);
      setStatus("");
    }
  }

  // Game helpers (simplificate, reuse din CampaignGenerator)
  async function startGame() {
    setShowGame(true);
    if (gameMessages.length === 0) {
      const who = `I am playing ${playerSheet?.name || "my character"}`;
      const initialPrompt = campaign?.mode === "sandbox"
        ? `Begin the free story "${campaign.title}". ${who} — put me into the opening scene AS that character.`
        : `Begin the campaign "${campaign.title}". ${who} — put me into Mission 1 AS that character.`;
      await sendGameAction(initialPrompt, []);
    }
  }

  async function sendGameAction(actionText: string, customHistory: any[] | null = null) {
    if (!actionText.trim()) return;
    const history = customHistory !== null ? customHistory : gameMessages;
    const newMessages = actionText && history.length === 0 ? history : [...history, { role: "user", text: actionText.trim() }];
    if (!(actionText && history.length === 0)) setGameMessages(newMessages);
    setGameLoading(true);
    setGameError(null);
    try {
      const result = await postJsonRetry("/api/play", { character: aiSheet, campaign, messages: newMessages, summary: storySummary || undefined, bible: storyBible || undefined, maturity, npcMode: true, protagonist: playerSheet, chapters: storyChapters.length ? storyChapters : undefined }, { retries: 2 });
      const data: any = result.data;
      if (!result.ok || !data) throw new Error(data?.error || "Eroare la play");
      let updatedChat = [...(actionText && history.length === 0 ? [] : newMessages), { role: "model", text: data.reply }];

      // NPC rolling memory (same model as Blank): summarization with
      // npcMode + protagonist (summary writes about protagonist, never
      // despre NPC-ul central) + ancore P1 + capitole P4 + gard P2.
      let currentSummary = storySummary;
      let currentBible = storyBible;
      let currentChapters = storyChapters;
      const split = splitForSummarization(updatedChat);
      if (split) {
        let summarized = false;
        try {
          const sresult = await postJsonRetry("/api/summarize", {
            character: aiSheet, campaign, npcMode: true, protagonist: playerSheet,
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
          }
        }
      }
      setStorySummary(currentSummary);
      setStoryBible(currentBible);
      setStoryChapters(currentChapters);
      setGameMessages(updatedChat);
      // auto-save
      const recId = currentId || `camp_${Date.now()}`;
      const rec: any = { id: recId, deviceId: getDeviceId(), title: campaign.title, setting: campaign.setting, tone: campaign.tone, mode: campaign.mode, variant, length, maturity, usedModel, character: aiSheet, campaign, gameMessages: updatedChat, storySummary: currentSummary, storyBible: currentBible, storyChapters: currentChapters, chronicle, npcMode: true, protagonist: playerSheet, updatedAt: new Date().toISOString() };
      try { const raw = localStorage.getItem(STORAGE_KEY_NPC); const list = raw ? JSON.parse(raw) : []; const upd = [rec, ...list.filter((x:any)=>x.id!==recId)].slice(0, MAX_SAVED_CAMPAIGNS); localStorage.setItem(STORAGE_KEY_NPC, JSON.stringify(upd)); } catch {}
    } catch (err) {
      setGameError((err as Error).message || "Eroare la trimitere.");
    } finally { setGameLoading(false); }
  }

  function sheetPreview(sheet: any): string {
    const parts = [
      String(sheet.appearance || sheet.looks || "").trim(),
      String(sheet.personality || "").trim(),
      String(sheet.speech || "").trim(),
      String(sheet.philosophy || sheet.worldview || "").trim(),
      String(sheet.connections || sheet.relationships || "").trim(),
    ].filter(Boolean).join(" · ");
    return parts || String(sheet.role || sheet.universe || "").trim() || "No description — complete the sheet";
  }

  function SheetCard({ sheet, label, onPick, onCreate }: { sheet: any; label: string; onPick: () => void; onCreate: () => void }) {
    return (
      <div style={{ background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="laramono" style={{ fontSize: 11, color: theme.gold, letterSpacing: "0.08em" }}>{label}</div>
        {sheet ? (
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: theme.textBright }}>{sheet.name}</div>
            <div style={{ fontSize: 12, color: theme.textDim, lineHeight: 1.3 }}>{[sheet.role, sheet.universe].filter(Boolean).join(" · ").slice(0,120) || "—"}</div>
            <div style={{ fontSize: 11, color: theme.textMuted, marginTop: 6, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }} title={sheetPreview(sheet)}>
              {sheetPreview(sheet).slice(0, 220)}
            </div>
            <div style={{ fontSize: 10, color: theme.textMuted, marginTop: 4, opacity: 0.8 }}>{[sheet.speech && `🗣️ ${String(sheet.speech).slice(0,40)}`, sheet.philosophy && `💭 ${String(sheet.philosophy).slice(0,40)}`].filter(Boolean).join(" · ")}</div>
          </div>
        ) : (
          <div style={{ fontSize: 13, color: theme.textMuted, fontStyle: "italic" }}>No sheet selected</div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onPick} className="laramono" style={{ flex: 1, background: theme.btnSecondary, color: theme.text, border: `1px solid ${theme.border}`, padding: "8px 10px", fontSize: 11 }}>📚 Alege</button>
          <button onClick={onCreate} className="laramono" style={{ flex: 1, background: theme.panel, color: theme.gold, border: `1px solid ${theme.gold}`, padding: "8px 10px", fontSize: 11 }}>🎭 Create</button>
        </div>
      </div>
    );
  }

  return (
    <ThemeContext.Provider value={theme}>
      <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text }}>
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "24px 20px 60px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, margin: 0, color: theme.textBright }}>🎭 MOD NPC — Tab separat</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/npc-history" className="laramono" style={{ background: theme.panel, color: theme.gold, border: `1px solid ${theme.gold}`, padding: "8px 14px", fontSize: 12, textDecoration: "none", borderRadius: 4 }}>📜 ISTORIC NPC</Link>
          <Link href="/" className="laramono" style={{ background: theme.btnSecondary, color: theme.text, border: `1px solid ${theme.border}`, padding: "8px 14px", fontSize: 12, textDecoration: "none", borderRadius: 4 }}>← Back to game</Link>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <SheetCard sheet={playerSheet} label="🧑 You play — your JSON" onPick={() => setShowLibraryFor("player")} onCreate={() => setShowCreatorFor("player")} />
        <SheetCard sheet={aiSheet} label="🤖 AI plays — AI JSON" onPick={() => setShowLibraryFor("ai")} onCreate={() => setShowCreatorFor("ai")} />
      </div>

      {laraVariants.length > 0 && (
        <div className="laramono" style={{ fontSize: 11, color: theme.textMuted, marginBottom: 12 }}>
          Lara disponibile: {laraVariants.map((v:any)=>v.name).join(", ").slice(0,120)}
        </div>
      )}

      {/* Biblioteca / Creator */}
      {showLibraryFor && (
        <CharactersLibrary characters={savedCharacters} activeName={(showLibraryFor==="player"?playerSheet:aiSheet)?.name || ""} onClose={()=>setShowLibraryFor(null)} onUse={(item:any)=>applySheet(item, showLibraryFor)} onDelete={()=>{}} onExport={()=>{}} />
      )}
      {showCreatorFor && (
        <div style={{ marginBottom: 16, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 12, background: theme.panel }}>
          <div className="laramono" style={{ fontSize: 11, color: theme.gold, marginBottom: 8 }}>Create sheet for {showCreatorFor==="player" ? "YOU" : "AI"} — with 🧱 LARA BASE available</div>
          <CharacterCreator maturity={maturity} onApply={(sheet:any)=>applySheet(sheet, showCreatorFor)} onError={setError} />
        </div>
      )}

      {/* Config campanie */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
        <select value={variant} onChange={(e)=>setVariant(e.target.value)} className="laramono" style={{ background: theme.panel, color: theme.text, border: `1px solid ${theme.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4 }}>
          {VARIANTS.map((v:any)=><option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
        <select value={length} onChange={(e)=>setLength(e.target.value)} className="laramono" style={{ background: theme.panel, color: theme.text, border: `1px solid ${theme.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4 }}>
          <option value="sandbox">🌟 Sandbox</option>
          <option value="long">Long (6 missions)</option>
          <option value="scurta">One-shot (3)</option>
        </select>
        <div style={{ display: "flex", gap: 6 }}>
          {MATURITY_LEVELS.map((m:any)=>{
            const active=maturity===m.id;
            // @ts-ignore — culori semantice per nivel, identice pe toate temele
            const pill = MATURITY_COLORS[m.id];
            return <button key={m.id} onClick={()=>setMaturity(m.id)} className="laramono" style={{ background: active ? pill : theme.panel, color: active ? "#fff" : theme.textMuted, border: `1px solid ${active ? pill : theme.border}`, padding: "8px 10px", fontSize: 11, borderRadius: 20 }}>{m.label}</button>;
          })}
        </div>
      </div>

      <button onClick={handleGenerate} disabled={loading} className="laramono" style={{ width: "100%", background: loading ? theme.border : theme.gold, color: "#fff", border: `1px solid ${theme.gold}`, padding: "14px 20px", fontSize: 13, fontWeight: 700, borderRadius: 6, marginBottom: 12 }}>
        {loading ? "⏳ GENERATING…" : "✨ GENERATE NPC WORLD"}
      </button>
      {status && <div className="laramono" style={{ fontSize: 11, color: theme.textMuted, textAlign: "center", marginBottom: 12 }}>{status}</div>}
      {error && <div style={{ border: `1px solid ${theme.danger}`, background: theme.dangerBg, color: theme.dangerText, padding: "10px 14px", marginBottom: 12, fontSize: 13 }}>{error}</div>}

      {campaign && (
        <div className="pragma-fade-in" style={{ background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 16, marginBottom: 16 }}>
          <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, margin: "0 0 8px", color: theme.textBright }}>{campaign.title}</h2>
          <div style={{ fontSize: 13, color: theme.textDim, marginBottom: 12 }}>{campaign.setting} · {campaign.tone} · {usedModel || ""}</div>
          <button onClick={startGame} className="laramono" style={{ background: theme.gold, color: theme.bg, border: `1px solid ${theme.goldBright}`, padding: "10px 18px", fontSize: 12, fontWeight: 700, borderRadius: 4 }}>🎮 START NPC GAME</button>
        </div>
      )}

      {showGame && (
        <GameSection campaign={campaign} characterName={playerSheet?.name || "Tu"} npcMode={true} centralName={aiSheet?.name || "Lara"} messages={gameMessages} storySummary={storySummary} storyBible={storyBible} storyChapters={storyChapters} loading={gameLoading} error={gameError} sectionRef={{ current: null } as any} onSend={sendGameAction} onSave={()=>{}} onReset={()=>{ setGameMessages([]); setShowGame(false); setShowChronicle(false); setChronicle(null); }} onChronicle={()=>setShowChronicle(true)} onRelations={()=>{}} />
      )}

      {/* 📖 NPC CHRONICLE: same panel as normal mode, with npcMode + central AI sheet. */}
      {showGame && showChronicle && campaign && (
        <ChroniclePanel
          campaign={campaign}
          characterLabel={playerSheet?.name || "Tu"}
          centralName={aiSheet?.name || "Lara"}
          npcMode={true}
          maturity={maturity}
          messages={gameMessages}
          initialChronicle={chronicle}
          onSaved={(c) => {
            setChronicle(c);
            try {
              const raw = localStorage.getItem(STORAGE_KEY_NPC);
              const list = raw ? JSON.parse(raw) : [];
              const upd = (Array.isArray(list) ? list : []).map((x: any) => x.id === currentId ? { ...x, chronicle: c, updatedAt: new Date().toISOString() } : x);
              localStorage.setItem(STORAGE_KEY_NPC, JSON.stringify(upd));
            } catch {}
          }}
          onClose={() => setShowChronicle(false)}
        />
      )}
        </div>
      </div>
    </ThemeContext.Provider>
  );
}

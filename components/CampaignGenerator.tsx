import React, { useState, useRef, useEffect, useContext } from "react";
import Link from "next/link";
import { VARIANTS, MATURITY_LEVELS } from "../lib/prompt";
import { splitForSummarization } from "../lib/storyMemory";
import { withAnchors, needsEmergencyTrim, emergencyTrim, maybeFreezeChapter, SUMMARIZE_FAIL_LIMIT } from "../lib/rollingMemory";
import { MAX_SAVED_CAMPAIGNS, campaignToMarkdown, campaignToObsidian, campaignToFoundryVTT, campaignToPrintHtml, downloadFile, libraryToObsidianVault, libraryToNotionJson } from "../lib/exporters";
import { postJsonRetry } from "../lib/clientFetch";
import { THEMES, ThemeContext, loadSavedThemeId, saveThemeId, MATURITY_COLORS } from "../lib/uiTheme";
import { usePersistentSync } from "../lib/useCampaignSync";
import { saveCampaignLocally as _saveCampaignLocally, deleteSavedCampaign as _deleteSavedCampaign, duplicateSavedCampaign as _duplicateSavedCampaign, loadSavedCampaign as _loadSavedCampaign, exportCampaignJSON as _exportCampaignJSON, exportCharacterJSON as _exportCharacterJSON, exportSavedItem as _exportSavedItem, exportCharacterFile as _exportCharacterFile, saveCharacterToLibrary as _saveCharacterToLibrary, applyDraftCharacter as _applyDraftCharacter, useSavedCharacter as _useSavedCharacter, deleteSavedCharacter as _deleteSavedCharacter } from "../lib/campaignActions";
import SavedCampaignsModal from "./SavedCampaignsModal";
import CharactersLibrary from "./CharactersLibrary";
import CharacterCreator from "./CharacterCreator";
import ChroniclePanel from "./ChroniclePanel";
import RelationshipGraphPanel from "./RelationshipGraphPanel";
import PortraitPanel from "./PortraitPanel";
import AiHealthPanel from "./AiHealthPanel";
import OpsDashboardPanel from "./OpsDashboardPanel";
import AmbientAudio from "./AmbientAudio";
import GameSection from "./GameSection";
import PwaInstallPrompt from "./PwaInstallPrompt";
import { shortModel, getDeviceId, syncSaveToServer, recordFromSheet, pushCharacterToServer, deleteCharacterOnServer } from "../lib/campaignHelpers";
// Culorile pastilelor selectorului de maturitate (Faza 2) — semantice,
// identical across themes; single source is lib/uiTheme.ts MATURITY_COLORS.

const STORAGE_KEY = "pragma_saved_campaigns_v1";
const CHARACTERS_KEY = "pragma_saved_characters_v1";
const MAX_SAVED_CHARACTERS = 60;

const DEFAULT_CHARACTER: any = {
  name: "Lara",
  role: "Domina — Mistress of the House of Columns",
  universe: "Ancient Greece, Athens, 420 BC. A large house with peristyle and columns. Slaves, courtiers, and free people who come for counsel.",
  philosophy: "Power is not about making someone afraid. It is about making them want to be better.",
  household: "Villa near the Pnyx: 12 rooms, inner garden, secret room. 15 slaves, 5 free people, 3 guards, all loyal out of respect.",
  connections: "A Spartan general, a Phoenician merchant, a philosopher of justice, an archon.",
  speech: "Low, calm, measured. She does not raise her voice, does not explain twice.",
};

// NPC Mode demo: the loaded sheet becomes the central character
// (NPC), and the player gets a separate, minimal protagonist.
// AI pipeline uses English.
// iar demo-ul e prima impresie a utilizatorului.
const DEMO_NPC_SHEET = {
  name: "Lara Enache",
  role: "The faculty dean's right hand — head of student affairs",
  universe: "Present-day Bucharest, a prestigious university with echoing corridors",
  appearance: "Around forty, immaculate: tailored suits, precise heels, a gaze that weighs you from the very first second.",
  personality: "Authoritative yet charming. Controls everything through finely dosed favor and fear; she remembers absolutely everything she is told.",
  speech: "Calm, refined, full of questions that sound innocent and are not.",
  philosophy: "Order is sacred. Whoever controls access controls people.",
  connections: "The rector, the head secretary, a few professors who owe her their careers.",
  secrets: "Keeps compromise files on half of the faculty council.",
};

const DEMO_PROTAGONIST_SHEET = {
  name: "Alex",
  role: "Second-year student, scholarship holder",
  universe: "The same university, present day",
  appearance: "Everyday: a heavy backpack full of books, headphones around the neck, eyes tired from lost sleep.",
  personality: "Curious and stubborn, with an unspoken sense of justice that keeps getting him into trouble.",
  speech: "Direct, sometimes too direct for his own good.",
  philosophy: "He came here to learn, not to obey — but obedience is the mandatory first-year lesson.",
  connections: "A groupmate who knows every rumor, an evasive thesis advisor.",
  secrets: "The scholarship depends on the dean of students' signature — which gives Alex a personal stake in playing along.",
};

function MissionCard({ mission, index, isSandbox }: any) {
  const t = useContext(ThemeContext);
  const [open, setOpen] = useState(true);
  return (
    <div style={{ border: `1px solid ${t.border}`, marginBottom: 10, background: t.panel }}>
      <div onClick={() => setOpen(!open)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", cursor: "pointer" }}>
        <span className="laramono" style={{ color: t.gold, fontSize: 12 }}>{isSandbox ? "🏁" : `${index + 1}.`}</span>
        <span style={{ flex: 1, fontSize: 16 }}>{mission.title}</span>
        <span className="laramono" style={{ fontSize: 10, color: t.green, letterSpacing: "0.1em" }}>
          {mission.difficulty?.toUpperCase()}
        </span>
        <span style={{ color: t.gold }}>{open ? "−" : "+"}</span>
      </div>
      {open && (
        <div style={{ padding: "0 14px 16px", fontSize: 14, lineHeight: 1.7, color: t.textDim }}>
          <p>{mission.description}</p>
          {mission.objectives?.length > 0 && (
            <>
              <b style={{ color: t.text }}>{isSandbox ? "Exploration opportunities" : "Objectives"}</b>
              <ul>{mission.objectives.map((o: any, i: any) => <li key={i}>{o}</li>)}</ul>
            </>
          )}
          {mission.encounters?.length > 0 && (
            <>
              <b style={{ color: t.text }}>Encounters / Events</b>
              <ul>{mission.encounters.map((e: any, i: any) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
          {mission.rewards?.length > 0 && (
            <>
              <b style={{ color: t.text }}>{isSandbox ? "Social consequences" : "Rewards"}</b>
              <ul>{mission.rewards.map((r: any, i: any) => <li key={i}>{r}</li>)}</ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function CampaignGenerator() {
  const [character, setCharacter] = useState(DEFAULT_CHARACTER);
  const [fileName, setFileName] = useState("Lara (implicit)");
  const [variant, setVariant] = useState("politic");
  const [length, setLength] = useState("sandbox");
  const [maturity, setMaturity] = useState("18");

  // NPC Mode: the active JSON sheet becomes the central character of the story
  // (an NPC played by the DM), and the user plays a separate protagonist. Persisted
  // per campanie (decizie de design 23 aug).
  const [npcMode, setNpcMode] = useState(false);
  const [protagonist, setProtagonist] = useState<any>(null);
  const [variantPick, setVariantPick] = useState("");
const [showAiHealth, setShowAiHealth] = useState(false);
const [showOps, setShowOps] = useState(false);
  const [showChronicle, setShowChronicle] = useState(false);
  // Chronicle persists in save + memoized by transcript.
  const [chronicle, setChronicle] = useState<any>(null);
const [showRelations, setShowRelations] = useState(false);
const [showPortrait, setShowPortrait] = useState(false);
const [showLibraryMenu, setShowLibraryMenu] = useState(false);
  const [creatorTarget, setCreatorTarget] = useState("character");

  // Visual theme: persisted in localStorage, applied via ThemeContext
  const [themeId, setThemeId] = useState(() => loadSavedThemeId());
  const theme = THEMES[themeId] || THEMES.dark_gold;
  const [hideFrame, setHideFrame] = useState(() => { try { return localStorage.getItem("pragma_hide_frame_v1") === "1"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("pragma_hide_frame_v1", hideFrame ? "1" : "0"); } catch {} }, [hideFrame]);
  // Persistent world — world selector injected into prompts
  const [worlds, setWorlds] = useState<any[]>([]);
  const [worldId, setWorldId] = useState<string | null>(() => { try { return localStorage.getItem("pragma_world_id_v1") || null; } catch { return null; } });
  useEffect(() => { try { if (worldId) localStorage.setItem("pragma_world_id_v1", worldId); else localStorage.removeItem("pragma_world_id_v1"); } catch {} }, [worldId]);
  const [campaign, setCampaign] = useState<any>(null);
  useEffect(() => {
    fetch("/api/worlds").then(r => r.json()).then(d => { if (Array.isArray(d.worlds)) setWorlds(d.worlds); }).catch(()=>{});
  }, []);
  const [usedModel, setUsedModel] = useState<string | null>(null);
  const [genDurationMs, setGenDurationMs] = useState<number | null>(null);
  const genTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const genRateWaitRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  // ID-ul campaniei curente pentru salvare / sincronizare
  const [currentId, setCurrentId] = useState<string | null>(null);

  // Gameplay state
  const [showGame, setShowGame] = useState(false);
  const [gameMessages, setGameMessages] = useState<any[]>([]);
  const [storySummary, setStorySummary] = useState("");
  const [storyBible, setStoryBible] = useState<any>(null);
  // P4: frozen chapters — immutable narrative, no recompression
  const [storyChapters, setStoryChapters] = useState<string[]>([]);
  // P2: consecutive summarization failures — at limit, local safety trim
  const summarizeFailRef = useRef(0);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);
  const gameSectionRef = useRef<HTMLDivElement | null>(null);

  const [saveNotification, setSaveNotification] = useState("");
  // Sync persistent — extras in hook (01 sep, monolit 1719→~1480L)
  const { savedCampaigns, setSavedCampaigns, savedCharacters, setSavedCharacters, persistCharacters, syncCharactersWithServer } = usePersistentSync({
    currentId,
    showGame,
    onNotify: (msg: string) => { setSaveNotification(msg); setTimeout(() => setSaveNotification(""), 6000); },
  });
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [showCreator, setShowCreator] = useState(false);
  const [showCharModal, setShowCharModal] = useState(false);

  // Persistence helpers — delegated to lib/campaignActions.ts
  function saveCampaignLocally(customCampaign: any = null, customMessages: any = null, manual = true, overrides: any = {}) {
    return _saveCampaignLocally({ campaign, gameMessages, currentId, character, variant, length, maturity, usedModel, storySummary, storyBible, storyChapters, chronicle, npcMode, protagonist, savedCampaigns, worlds, worldId, setCurrentId, setSavedCampaigns, setSaveNotification, setWorlds }, customCampaign, customMessages, manual, overrides);
  }
  function deleteSavedCampaign(id: any, e: any) { return _deleteSavedCampaign({ savedCampaigns, setSavedCampaigns, currentId, setCurrentId }, id, e); }
  function duplicateSavedCampaign(item: any, e: any) { return _duplicateSavedCampaign({ savedCampaigns, setSavedCampaigns, setSaveNotification }, item, e); }
  function loadSavedCampaign(item: any) { return _loadSavedCampaign({ setCurrentId, setCharacter, setFileName, setVariant, setLength, setMaturity, setNpcMode, setProtagonist, setCampaign, setUsedModel, setGameMessages, setStorySummary, setStoryBible, setStoryChapters, setChronicle, setShowGame, setShowSavedModal, setError, setSaveNotification }, item, DEFAULT_CHARACTER); }
  function exportCampaignJSON() { return _exportCampaignJSON(campaign, character, gameMessages, storySummary, storyBible, variant, length, maturity, usedModel, npcMode, protagonist, storyChapters, chronicle); }
  function exportCharacterJSON() { return _exportCharacterJSON(character); }
  function exportSavedItem(item: any) { return _exportSavedItem(item); }
  function exportCharacterFile(item: any) { return _exportCharacterFile(item); }
  function saveCharacterToLibrary(sheet: any) { return _saveCharacterToLibrary({ savedCharacters, persistCharacters, setSaveNotification }, sheet); }


  function applyDraftCharacter(sheet: any) { return _applyDraftCharacter({ savedCharacters, persistCharacters, setSaveNotification, creatorTarget, setProtagonist, setCharacter, setFileName, setShowCreator }, sheet); }
  function loadDemoNpcPair() {
    setCharacter(DEMO_NPC_SHEET);
    setFileName("Lara — university dean (demo NPC)");
    setProtagonist(DEMO_PROTAGONIST_SHEET);
    setNpcMode(true);
    setVariant("slice_of_life");
    setLength("sandbox");
    setError(null);
    setSaveNotification("🎬 Demo loaded: Lara is the central NPC, you play Alex, the student!");
    setTimeout(() => setSaveNotification(""), 3500);
  }
  function useSavedCharacter(item: any) { return _useSavedCharacter({ setCharacter, setFileName, setShowCharModal, setSaveNotification }, item); }
  function deleteSavedCharacter(id: any, e: any) { return _deleteSavedCharacter({ savedCharacters, persistCharacters }, id, e); }

  // Load universal JSON files (auto-detect: Character or Campaign save)
  // Strict input validation.
  function handleUploadJSON(e: any) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("File is too large (max 5 MB). It does not look like a Pragma save.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      let parsed: any = null;
      try {
        parsed = JSON.parse(ev.target?.result as string);
      } catch {
        setError("The selected file is not valid JSON.");
        return;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setError("JSON must be an object (character sheet or campaign save).");
        return;
      }

      // Case 1: complete Pragma campaign save (structure verified)
      const campanieValida =
        parsed.campaign && typeof parsed.campaign === "object" && !Array.isArray(parsed.campaign) &&
        typeof parsed.campaign.title === "string" &&
        parsed.character && typeof parsed.character === "object" && !Array.isArray(parsed.character);
      if (campanieValida) {
          const loadedId = `camp_${Date.now()}`;
          setCurrentId(loadedId);
          setCharacter(parsed.character);
          setFileName(parsed.character.name ? `${parsed.character.name} (din JSON)` : file.name);
          setVariant(parsed.variant || "politic");
          setLength(parsed.length || "sandbox");
          setMaturity(parsed.maturity || "18");
          setNpcMode(Boolean(parsed.npcMode));
          setProtagonist(parsed.protagonist && typeof parsed.protagonist === "object" && Object.keys(parsed.protagonist).length ? parsed.protagonist : null);
          setCampaign(parsed.campaign);
          setUsedModel(parsed.usedModel || null);
          const msgs = Array.isArray(parsed.gameMessages) ? parsed.gameMessages : [];
          setGameMessages(msgs);
          setStorySummary(parsed.storySummary || "");
          setStoryBible(parsed.storyBible && typeof parsed.storyBible === "object" ? parsed.storyBible : null);
          setStoryChapters(Array.isArray(parsed.storyChapters) ? parsed.storyChapters.filter((c: any) => typeof c === "string" && c.trim()) : []);
          setChronicle(parsed.chronicle && typeof parsed.chronicle === "object" && typeof parsed.chronicle.title === "string" ? parsed.chronicle : null);
          setShowGame(msgs.length > 0);
          setError(null);

          // Auto-save in local list (with freshly parsed values)
          saveCampaignLocally(parsed.campaign, msgs, false, {
            id: loadedId,
            character: parsed.character,
            variant: parsed.variant || "politic",
            length: parsed.length || "sandbox",
            maturity: parsed.maturity || "18",
            usedModel: parsed.usedModel,
            storySummary: parsed.storySummary || "",
            storyBible: parsed.storyBible || null,
            storyChapters: Array.isArray(parsed.storyChapters) ? parsed.storyChapters : [],
            npcMode: Boolean(parsed.npcMode),
            protagonist: parsed.protagonist,
          });

          setSaveNotification(`📥 Restored full campaign: "${parsed.campaign.title}"`);
          setTimeout(() => setSaveNotification(""), 3500);
          return;
        }

        // Case 2: just a character sheet (e.g. Lara or custom character)
        const nume = typeof parsed.name === "string" ? parsed.name.trim() : "";
        const rol = typeof parsed.role === "string" ? parsed.role.trim() : "";
        const univers = typeof parsed.universe === "string" ? parsed.universe.trim() : "";
        if (nume || rol || univers) {
          setCharacter(parsed);
          setFileName(nume ? `${nume} (din JSON)` : file.name);
          if (rol.toLowerCase().includes("liceu") || rol.toLowerCase().includes("elev") || rol.toLowerCase().includes("student")) {
            setVariant("slice_of_life");
            setLength("sandbox");
          }
          setSaveNotification(`👤 Character "${nume || "Anonymous"}" was loaded!`);
          setTimeout(() => setSaveNotification(""), 3500);
          return;
        }

        // If it had save keys but broken structure, show a more specific message.
        setError(
          parsed.campaign || parsed.character
            ? "The campaign save is incomplete or corrupted (missing required fields)."
            : "JSON format was not recognized (expected a character sheet or campaign save)."
        );
      };
    reader.readAsText(file);
    // Reset input value to allow reloading the same file
    e.target.value = "";
  }

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setCampaign(null);
    setUsedModel(null);
    setGenDurationMs(null);
    setShowGame(false);
    setGameMessages([]);
    setStorySummary("");
    setStoryBible(null);
    setStoryChapters([]);
    setChronicle(null);
    const newId = `camp_${Date.now()}`;
    setCurrentId(newId);
    // Honest expectation: long campaigns produce large JSON that may not fit under
    // plafonul de tokeni al furnizorului rapid → merg pe furnizorul lent (Mistral,
    // ~1–2 min measured live). The user should know this up front.
    const t0 = Date.now();
    setStatus(
      length === "lunga"
        ? "Generating long campaign… (detailed JSON — may take up to ~2 minutes)"
        : "Generating campaign…"
    );
    if (genTimerRef.current) clearInterval(genTimerRef.current);
    genTimerRef.current = setInterval(() => {
      const s = Math.round((Date.now() - t0) / 1000);
      if (s >= 8) {
        const rateNote =
          genRateWaitRef.current > 0
            ? `rate limit — retrying automatically in ${genRateWaitRef.current}s · `
            : "";
        setStatus(
          length === "lunga"
            ? `Generating… ${s}s (${rateNote}slow provider, detailed — normal up to ~2 min)`
            : `Generating… ${s}s (${rateNote}still working)`
        );
      }
    }, 1000);
    try {
      const worldBible = worldId ? worlds.find((w: any) => w.id === worldId)?.bible : undefined;
      const result = await postJsonRetry(
        "/api/generate",
        { character, variant, length, maturity, npcMode, protagonist, worldBible },
        {
          retries: 1,
          onWait: (s) => {
            genRateWaitRef.current = s;
          },
        }
      );
      setStatus("Validating campaign structure...");
      const data: any = result.data;
      if (!result.ok || !data) throw new Error(data?.error || `Eroare server (${result.status})`);
      setCampaign(data.campaign);
      setUsedModel(data.usedModel);
      setGenDurationMs(Date.now() - t0);

      // Auto-save locally immediately after generation
      // (id + usedModel proaspete — fix R7: altfel a doua campanie suprascrie prima)
      saveCampaignLocally(data.campaign, [], false, { id: newId, usedModel: data.usedModel, maturity, npcMode, protagonist });
    } catch (e) {
      setError((e as Error).message || "Unexpected generation error.");
    } finally {
      clearInterval(genTimerRef.current);
      genTimerRef.current = null;
      genRateWaitRef.current = 0;
      setLoading(false);
      setStatus("");
    }
  }

  async function handleInstantStart() {
    // Free chat mode with no predefined frame — does not go through /api/generate
    setError(null);
    setLoading(false);
    const instantCampaign: any = {
      title: "Chat Liber",
      setting: character?.universe || "Open world",
      tone: "liber",
      premise: "Free chat with no predefined story",
      lore: "",
      missions: [],
      npcs: [],
      mechanics: [],
      endings: [],
      locations: [],
      mode: "sandbox",
      maturity_rating: maturity,
    };
    const newId = `camp_${Date.now()}`;
    setCampaign(instantCampaign);
    setUsedModel(null);
    setGenDurationMs(null);
    setCurrentId(newId);
    setGameMessages([]);
    setStorySummary("");
    setStoryBible(null);
    setStoryChapters([]);
    setChronicle(null);
    setShowGame(true);
    setHideFrame(true);
    setTimeout(() => gameSectionRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    const who = `I am playing ${character?.name || "my character"}`;
    const intro = `${who} — Start a completely freeform roleplay with NO predefined story. Create an immersive opening scene for this character in ${character?.universe || "an open world"} and let me drive the story from there. No missions, no fixed plot — just react to what I do.`;
    // direct call with instantCampaign (avoids stale closure on campaign)
    setGameLoading(true);
    setGameError(null);
    try {
      const worldBible = worldId ? worlds.find((w: any) => w.id === worldId)?.bible : undefined;
      let replyText = "";
      let ok = false;
      try {
        const res = await fetch("/api/play-stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ character, campaign: instantCampaign, messages: [], maturity, npcMode, protagonist, worldBible }),
          signal: AbortSignal.timeout(170000),
        });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let acc = "";
          setGameMessages([{ role: "model", text: "" }]);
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
                if (obj.token) { acc += obj.token; setGameMessages([{ role: "model", text: acc }]); }
                if (obj.error) throw new Error(obj.error);
                if (obj.done) { replyText = obj.text || acc; ok = true; }
              } catch {}
            }
          }
          if (acc) { replyText = acc; ok = true; }
        } else throw new Error("no sse");
      } catch {}
      if (!ok) {
        const result = await postJsonRetry("/api/play", { character, campaign: instantCampaign, messages: [], maturity, npcMode, protagonist, worldBible }, { retries: 2 });
        const data: any = result.data;
        if (!result.ok || !data) throw new Error(data?.error || "Error receiving the response.");
        replyText = data.reply;
      }
      const updatedChat = [{ role: "model", text: replyText }];
      setGameMessages(updatedChat);
      saveCampaignLocally(instantCampaign, updatedChat, false, { id: newId, storySummary: "", storyBible: null });
    } catch (err) {
      setGameError((err as Error).message || "Nu s-a putut porni chat-ul liber.");
    } finally {
      setGameLoading(false);
    }
  }

  async function startGame() {
    setShowGame(true);
    setTimeout(() => {
      gameSectionRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 100);

    if (gameMessages.length === 0) {
      // Opening seeds in English + identity anchor
      // DM must enter the scene AS the played character.
      const who = `I am playing ${character?.name || "my character"}`;
      const initialPrompt = storySummary
        ? `Resume the story "${campaign.title}" exactly where it left off, starting from the story summary events. ${who} — narrate the next scene to me as that character. Describe what happens next.`
        : campaign?.mode === "sandbox"
          ? `Begin the free story "${campaign.title}". ${who} — put me straight into the opening setting AS that character and describe the first scene.`
          : `Begin the campaign "${campaign.title}". ${who} — put me into the opening scene of Mission 1 AS that character.`;
      await sendGameAction(initialPrompt, []);
    }
  }

  async function sendGameAction(actionText: string, customHistory: any[] | null = null) {
    if (!actionText || !actionText.trim()) return;
    const currentAction = actionText.trim();
    setGameLoading(true);
    setGameError(null);

    const history = customHistory !== null ? customHistory : gameMessages;
    const newMessages = actionText && history.length === 0 
      ? history 
      : [...history, { role: "user", text: currentAction }];

    if (!(actionText && history.length === 0)) {
      setGameMessages(newMessages);
    }

    try {
      const worldBible = worldId ? worlds.find((w: any) => w.id === worldId)?.bible : undefined;
      // Try SSE streaming for perceived low latency — fallback to classic JSON if it fails
      let replyText = "";
      let streamSucceeded = false;
      try {
        const res = await fetch("/api/play-stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ character, campaign, messages: newMessages, summary: storySummary || undefined, bible: storyBible || undefined, maturity, npcMode, protagonist, worldBible, chapters: storyChapters.length ? storyChapters : undefined }),
          signal: AbortSignal.timeout(170000),
        });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("text/event-stream") && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          // placeholder in chat for streaming
          const baseChat = [...(actionText && history.length === 0 ? [] : newMessages), { role: "model", text: "" }];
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
          // nu e SSE — fallback
          throw new Error("no sse");
        }
      } catch (streamErr) {
        // fallback to classic route with 429 retry
        if (!streamSucceeded) {
          const result = await postJsonRetry(
            "/api/play",
            { character, campaign, messages: newMessages, summary: storySummary || undefined, bible: storyBible || undefined, maturity, npcMode, protagonist, worldBible, chapters: storyChapters.length ? storyChapters : undefined },
            {
              retries: 2,
              onWait: (s) => {
                setGameError(null);
                setSaveNotification(`⏳ Rate limit hit — retrying automatically in ${s}s...`);
                setTimeout(() => setSaveNotification(""), s * 1000);
              },
            }
          );
          const data: any = result.data;
          if (!result.ok || !data) throw new Error(data?.error || "Error receiving the response.");
          replyText = data.reply;
          streamSucceeded = true;
        }
      }
      if (!streamSucceeded || !replyText) throw new Error("No response was received from the Game Master.");

      let updatedChat: any[] = [
        ...(actionText && history.length === 0 ? [] : newMessages),
        { role: "model", text: replyText },
      ];

      // Rolling summarization: when history grows too much, the older part
      // is compressed by AI into a summary, and chat/save keeps
      // only the recent window. If summarization fails, the game continues unaffected.
      // P1: opening remains a verbatim anchor. P4: saturated summary
      // freezes as a chapter. P2: after N consecutive failures, local trim.
      let currentSummary = storySummary;
      let currentBible = storyBible;
      let currentChapters = storyChapters;
      const split = splitForSummarization(updatedChat);
      if (split) {
        let summarized = false;
        try {
          // One polite retry: if still 429, history remains intact
          // și retry-ul natural vine la tura următoare.
          const sresult = await postJsonRetry(
            "/api/summarize",
            {
              character,
              campaign,
              previousSummary: storySummary || undefined,
              previousBible: storyBible || undefined,
              messages: split.older,
              maturity,
              npcMode,
              protagonist,
            },
            { retries: 1 }
          );
          if (sresult.ok) {
            const sdata: any = sresult.data;
            if (sdata?.summary) {
              currentSummary = sdata.summary;
              if (sdata.bible) currentBible = sdata.bible;
              summarized = true;
              // P4: saturated summary -> frozen chapter + restart from zero
              const frozen = maybeFreezeChapter(currentChapters, currentSummary);
              currentChapters = frozen.chapters;
              if (frozen.restart) currentSummary = "";
            }
          } else {
            console.warn("Summarization deferred (status " + sresult.status + ") — history remains intact.");
          }
        } catch (sumErr) {
          console.warn("Summarization deferred (network error) — history remains intact:", sumErr);
        }
        if (summarized) {
          summarizeFailRef.current = 0;
          // P1: anchor (opening) + recent window
          updatedChat = withAnchors(updatedChat, split.recent);
        } else {
          summarizeFailRef.current += 1;
          // P2: anti-spiral guard — history no longer grows unchecked toward 413
          if (summarizeFailRef.current >= SUMMARIZE_FAIL_LIMIT && needsEmergencyTrim(updatedChat)) {
            updatedChat = emergencyTrim(updatedChat);
            setSaveNotification("⚠️ Summarization is temporarily blocked — kept beginning + recent, archived the old middle locally.");
            setTimeout(() => setSaveNotification(""), 6000);
          }
        }
      }

      setStorySummary(currentSummary);
      setStoryBible(currentBible);
      setStoryChapters(currentChapters);
      setGameMessages(updatedChat);

      // Auto-save during chat
      saveCampaignLocally(campaign, updatedChat, false, { storySummary: currentSummary, storyBible: currentBible, storyChapters: currentChapters });

    } catch (err) {
      setGameError((err as Error).message || "Could not send the action.");
    } finally {
      setGameLoading(false);
    }
  }

  function resetGame() {
    if (!confirm("Are you sure you want to reset the game session from the beginning?")) return;
    setGameMessages([]);
    setStorySummary("");
    setStoryBible(null);
    setStoryChapters([]);
    setChronicle(null);
    setGameError(null);
    const initialPrompt = campaign?.mode === "sandbox"
      ? `Restart the story from the beginning in the initial setting.`
      : `Start the campaign over from the beginning.`;
    sendGameAction(initialPrompt, []);
  }

  const isSandbox = campaign?.mode === "sandbox" || length === "sandbox";
  const t = theme.vars;

  // Lara variants saved in the library (local + server-synced) —
  // for quick central NPC switching.
  const laraVariants = savedCharacters.filter((c) => /lara/i.test(c.name || ""));

  function applyLaraVariant(id: any) {
    const sheet = laraVariants.find((c) => c.id === id);
    if (!sheet) return;
    const swapCentralNpc = () => {
      setCharacter(sheet);
      setFileName(`${sheet.name} (from library)`);
      setSaveNotification(`🎭 NPC-ul central e acum "${sheet.name}".`);
      setTimeout(() => setSaveNotification(""), 3500);
    };
    // Mid-session swap: you change the story anchor — ask for confirmation (like NPC switch).
    if (campaign && gameMessages.length > 0 && !window.confirm(
      `You are switching the central NPC to "${sheet.name}" in the middle of an active session.\n\n` +
      "The story started with a different central NPC — the DM will continue with the new sheet, but existing memory remains about the old one.\n\nContinue?"
    )) {
      setVariantPick("");
      return;
    }
    swapCentralNpc();
    setVariantPick("");
  }

  function exportPdf() {
    const win = window.open("", "_blank");
    if (!win) {
      setError("The browser blocked the print window — allow pop-ups for this site and try again.");
      return;
    }
    win.document.write(campaignToPrintHtml(campaign, character.name));
    win.document.close();
  }

  return (
    <ThemeContext.Provider value={t}>
    <div style={{ minHeight: "100vh", background: t.bg, color: t.text, fontFamily: "'Crimson Pro', Georgia, serif" }}>
      <style>
        {`
          @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Crimson+Pro:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap');
          * { box-sizing: border-box; }
          .laramono { font-family: 'IBM Plex Mono', monospace; }
          button:focus, select:focus, input:focus, textarea:focus { outline: 2px solid ${t.goldBright}; outline-offset: 2px; }
          button { cursor: pointer; transition: all 0.2s ease; }
          button:hover { filter: brightness(1.15); }
          ul { margin: 4px 0 12px 18px; padding: 0; }
          li { margin-bottom: 3px; }
          .suggestion-chip {
            background: ${t.btnSecondary};
            border: 1px solid ${t.borderSoft};
            color: ${t.textMid};
            padding: 6px 12px;
            font-size: 13px;
            border-radius: 4px;
            cursor: pointer;
            text-align: left;
          }
          .suggestion-chip:hover {
            background: ${t.cardActive};
            border-color: ${t.gold};
            color: ${t.textBright};
          }
          .card-hover:hover {
            border-color: ${t.gold} !important;
            transform: translateY(-2px);
          }
          @keyframes pragma-pulse {
            0%, 100% { box-shadow: 0 0 0 0 rgba(107, 42, 42, 0.55); }
            50% { box-shadow: 0 0 0 8px rgba(107, 42, 42, 0); }
          }
          @keyframes pragma-fade-in {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .pragma-fade-in { animation: pragma-fade-in 0.35s ease; }
          .skeleton { background: linear-gradient(90deg, ${t.panel} 25%, ${t.btnSecondary} 50%, ${t.panel} 75%); background-size: 200% 100%; animation: skeleton 1.2s infinite; }
          @keyframes skeleton { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
        `}
      </style>

      {/* HEADER 2 NIVELE — 28 aug UI polish A */}
      <header style={{ borderBottom: `1px solid ${t.border}`, background: `linear-gradient(180deg, ${t.panel} 0%, ${t.bg} 100%)` }}>
        {/* ROW 1 */}
        <div style={{ padding: "18px 24px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
          <div>
            <div className="laramono" style={{ fontSize: 11, letterSpacing: "0.28em", color: t.gold, opacity: 0.9 }}>PRAGMA</div>
            <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, margin: "4px 0 0", fontWeight: 700, letterSpacing: "-0.02em" }}>
              Generator & Simulator de Aventuri RPG
            </h1>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <PwaInstallPrompt />
            <AmbientAudio themeId={themeId} />
            <button onClick={() => setShowAiHealth(!showAiHealth)} className="laramono" style={{ background: showAiHealth ? t.borderSoft : t.btnSecondary, color: t.text, border: `1px solid ${t.border}`, padding: "9px 14px", fontSize: 12, letterSpacing: "0.08em", borderRadius: 4 }} title="Last cascade calls + provider stats (24h)">⚙ AI HEALTH</button>
            <button onClick={() => setShowOps(!showOps)} className="laramono" style={{ background: showOps ? t.borderSoft : t.btnSecondary, color: t.text, border: `1px solid ${t.border}`, padding: "9px 14px", fontSize: 12, letterSpacing: "0.08em", borderRadius: 4 }} title="Ops dashboard — DB/SD/RAM/uptime">⏱ OPS</button>
            <select value={themeId} onChange={(e) => { setThemeId(e.target.value); saveThemeId(e.target.value); try { window.dispatchEvent(new CustomEvent("pragma_theme_change", { detail: e.target.value })); } catch {} }} className="laramono" title="Change visual theme" style={{ background: t.btnSecondary, color: t.textMid, border: `1px solid ${t.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4 }}>
              {Object.entries(THEMES).map(([id, th]) => (<option key={id} value={id}>{th.label}</option>))}
            </select>
          </div>
        </div>
        {/* ROW 2 */}
        <div style={{ padding: "0 24px 14px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {/* LIBRARY dropdown */}
          <div style={{ position: "relative" }}>
            <button onClick={() => setShowLibraryMenu(!showLibraryMenu)} className="laramono" style={{ background: showLibraryMenu ? t.borderSoft : t.btnSecondary, color: t.goldBright, border: `1px solid ${t.gold}`, padding: "9px 14px", fontSize: 12, letterSpacing: "0.08em", borderRadius: 4, display: "flex", alignItems: "center", gap: 8 }}>
              📚 LIBRARY {showLibraryMenu ? "▴" : "▾"} <span style={{ background: t.gold, color: t.bg, padding: "2px 6px", borderRadius: 10, fontSize: 10, fontWeight: 700 }}>{savedCampaigns.length}/{savedCharacters.length}</span>
            </button>
            {showLibraryMenu && (
              <div style={{ position: "absolute", top: "calc(100% + 8px)", left: 0, background: t.modalBg, border: `1px solid ${t.borderSoft}`, borderRadius: 6, minWidth: 260, zIndex: 30, boxShadow: `0 12px 28px ${t.overlay}`, overflow: "hidden" }} onMouseLeave={() => setShowLibraryMenu(false)}>
                <button onClick={() => { setShowSavedModal(true); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: "transparent", color: t.text, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12, display: "flex", justifyContent: "space-between" }}><span>📂 CAMPANII SALVATE</span><span style={{ background: t.gold, color: t.bg, padding: "2px 7px", borderRadius: 10, fontSize: 10 }}>{savedCampaigns.length}</span></button>
                <Link href="/history" className="laramono" style={{ display: "flex", justifyContent: "space-between", color: t.text, padding: "11px 14px", fontSize: 12, textDecoration: "none", borderBottom: `1px solid ${t.borderFaint}` }} onClick={() => setShowLibraryMenu(false)}><span>📜 ISTORIC</span><span style={{ color: t.textMuted }}>→</span></Link>
                <button onClick={() => { setShowCharModal(true); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: "transparent", color: t.text, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12, display: "flex", justifyContent: "space-between" }}><span>👥 PERSONAJE</span><span style={{ background: t.borderSoft, color: t.textBright, padding: "2px 7px", borderRadius: 10, fontSize: 10 }}>{savedCharacters.length}</span></button>
                <button onClick={() => { exportCharacterJSON(); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: "transparent", color: t.textDim, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12 }}>👤 EXPORT PERSONAJ</button>
                <button onClick={() => { setShowPortrait(!showPortrait); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: showPortrait ? t.cardActive : "transparent", color: t.text, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12 }}>🎨 PORTRET</button>
                <button onClick={() => { setCreatorTarget("character"); setShowCreator(!showCreator); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: showCreator ? t.cardActive : "transparent", color: t.text, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12 }}>🎭 CREATOR PERSONAJ</button>
                <button onClick={() => { const md = libraryToObsidianVault(savedCharacters, savedCampaigns); downloadFile(`pragma-vault-${new Date().toISOString().slice(0,10)}.md`, md, "text/markdown"); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: "transparent", color: t.textDim, border: "none", borderBottom: `1px solid ${t.borderFaint}`, padding: "11px 14px", fontSize: 12 }}>📦 VAULT OBSIDIAN ({savedCharacters.length}+{savedCampaigns.length})</button>
                <button onClick={() => { const j = libraryToNotionJson(savedCharacters, savedCampaigns); downloadFile(`pragma-notion-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(j, null, 2), "application/json"); setShowLibraryMenu(false); }} className="laramono" style={{ width: "100%", textAlign: "left", background: "transparent", color: t.textDim, border: "none", padding: "11px 14px", fontSize: 12 }}>🗒️ NOTION JSON</button>
              </div>
            )}
          </div>
          {campaign && (<>
            <span style={{ width: 1, height: 28, background: t.border, margin: "0 2px" }} />
            <button onClick={() => saveCampaignLocally(null, null, true)} className="laramono" style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "9px 14px", fontSize: 12, letterSpacing: "0.08em", borderRadius: 4 }}>💾 SAVE</button>
            <button onClick={exportCampaignJSON} className="laramono" style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.border}`, padding: "9px 14px", fontSize: 12, letterSpacing: "0.08em", borderRadius: 4 }} title="Download full save">📥 EXPORT JSON</button>
          </>)}
        </div>
      </header>

      {/* NOTIFICARE SALVARE / RESTAURARE */}
      {saveNotification && (
        <div style={{
          background: t.successBg,
          color: t.greenBrightText,
          borderBottom: `1px solid ${t.green}`,
          padding: "10px 20px",
          textAlign: "center",
          fontSize: 14,
          fontWeight: 500,
        }}>
          {saveNotification}
        </div>
      )}

      {/* MODAL / MANAGER CAMPANII SALVATE */}
      {showSavedModal && (
        <SavedCampaignsModal
          campaigns={savedCampaigns}
          currentId={currentId}
          onClose={() => setShowSavedModal(false)}
          onLoad={loadSavedCampaign}
          onDuplicate={duplicateSavedCampaign}
          onDelete={deleteSavedCampaign}
          onExport={exportSavedItem}
        />
      )}

      {/* MODAL / BIBLIOTECA DE PERSONAJE (FAZA 5) */}
      {showCharModal && (
        <CharactersLibrary
          characters={savedCharacters}
          activeName={character.name}
          onClose={() => setShowCharModal(false)}
          onUse={useSavedCharacter}
          onDelete={deleteSavedCharacter}
          onExport={exportCharacterFile}
        />
      )}

      {/* MAIN WORK AREA */}
      <div style={{ maxWidth: 840, margin: "0 auto", padding: "28px 20px 80px" }}>
        {/* SETUP BAR */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 24, alignItems: "center" }}>
          {/* UNIFIED JSON LOAD BUTTON */}
          <label className="laramono" style={{ border: `1px solid ${t.border}`, padding: "10px 16px", fontSize: 12, letterSpacing: "0.08em", background: t.panel, cursor: "pointer", borderRadius: 4 }}>
            📥 LOAD JSON
            <input type="file" accept=".json" onChange={handleUploadJSON} style={{ display: "none" }} />
          </label>
          <span className="laramono" style={{ fontSize: 12, color: t.gold }}>{fileName}</span>

          <select value={variant} onChange={(e) => setVariant(e.target.value)} className="laramono"
            style={{ background: t.panel, color: t.text, border: `1px solid ${t.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4, maxWidth: "100%", minWidth: 0 }}>
            {VARIANTS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>

          <select value={length} onChange={(e) => setLength(e.target.value)} className="laramono"
            style={{ background: t.panel, color: t.text, border: `1px solid ${t.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4, maxWidth: "100%", minWidth: 0 }}>
            <option value="sandbox">🌟 Mod Liber / Sandbox</option>
            <option value="long">Long campaign (6 missions)</option>
            <option value="scurta">One-shot (3 misiuni)</option>
          </select>

          <select value={worldId || ""} onChange={(e) => setWorldId(e.target.value || null)} className="laramono"
            style={{ background: t.panel, color: t.text, border: `1px solid ${t.border}`, padding: "10px 12px", fontSize: 12, borderRadius: 4, maxWidth: 180, minWidth: 0 }} title="Persistent world — facts persist across campaigns">
            <option value="">🌍 No persistent world</option>
            {worlds.map((w: any) => <option key={w.id} value={w.id}>🌍 {w.name}</option>)}
          </select>
          <button onClick={async () => {
            const name = prompt("New world name:");
            if (!name?.trim()) return;
            const r = await fetch("/api/worlds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ world: { name: name.trim(), setting: variant, bible: {} } }) });
            const d = await r.json().catch(()=>({}));
            if (d.applied === false) { alert(d.reason || "Nu s-a creat lumea."); return; }
            const r2 = await fetch("/api/worlds"); const d2 = await r2.json().catch(()=>({}));
            if (Array.isArray(d2.worlds)) setWorlds(d2.worlds);
            const created = d2.worlds?.find((w: any) => w.name === name.trim());
            if (created) setWorldId(created.id);
          }} className="laramono" style={{ background: t.btnSecondary, color: t.text, border: `1px solid ${t.border}`, padding: "9px 12px", fontSize: 11, borderRadius: 4 }} title="Create a new persistent world">+ WORLD</button>

          {/* SELECTOR VIZUAL NIVEL DE MATURITATE (FAZA 2) — 28 aug polish D */}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }} title={MATURITY_LEVELS.find((m) => m.id === maturity)?.desc || ""}>
            {MATURITY_LEVELS.map((m) => {
              const active = maturity === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => setMaturity(m.id)}
                  className="laramono"
                  style={{
                  // @ts-ignore
                    background: active ? MATURITY_COLORS[m.id] : t.btnSecondary,
                    color: active ? "#fff" : t.textMuted,
                  // @ts-ignore
                    border: `1px solid ${active ? MATURITY_COLORS[m.id] : t.border}`,
                    padding: active ? "10px 14px" : "9px 12px",
                    fontSize: active ? 13 : 12,
                    fontWeight: active ? 700 : 400,
                    letterSpacing: "0.06em",
                    borderRadius: 20,
                  // @ts-ignore
                    boxShadow: active ? `0 2px 10px ${MATURITY_COLORS[m.id]}66` : "none",
                    transform: active ? "scale(1.05)" : "none",
                    transition: "all 0.15s ease",
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* NPC MODE SWITCH: the active sheet becomes the central character, you play a separate protagonist. The label always shows the current mode and who plays whom. */}
          <button
            onClick={() => {
              // Fix 24 august 2026: comutarea mid-sesiune poate rupe coerența poveștii
              // (premisa a fost generată sub altă cadrare, memoria există despre alt protagonist).
              if (
                campaign &&
                gameMessages.length > 0 &&
                !window.confirm(
                  "You are switching NPC mode in the middle of an active session.\n\n" +
                    "The campaign premise and story memory were built under the current framing — " +
                    "switching now may make the story inconsistent.\n\nContinue anyway?"
                )
              ) {
                return;
              }
              setNpcMode(!npcMode);
            }}
            className="laramono"
            title="SIMPLE mode: you personally play the active sheet. NPC mode: the active JSON sheet becomes the CENTRAL character (an NPC played by the DM), and you get a separate protagonist — optional, with their own sheet. The mode stays active for the next generated campaign!"
            style={{
              display: "none",
              background: npcMode ? MATURITY_COLORS["16"] : t.panel,
              color: npcMode ? t.textBright : t.text,
              border: `1px solid ${npcMode ? MATURITY_COLORS["16"] : t.border}`,
              padding: "9px 12px",
              fontSize: 12,
              fontWeight: npcMode ? 700 : 400,
              letterSpacing: "0.05em",
              borderRadius: 4,
              maxWidth: "100%",
            }}
          >
            {npcMode
              ? `🎭 NPC MODE · you are ${protagonist?.name || "generic character"} · ${character.name || "active sheet"} = central NPC`
              : `👤 SIMPLE MODE · you are ${character.name || "active character"}`}
          </button>
          <Link href="/npc" className="laramono" style={{ background: t.gold, color: "#fff", border: `1px solid ${t.gold}`, padding: "9px 14px", fontSize: 12, fontWeight: 700, borderRadius: 4, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }} title="NPC mode in a separate tab — 2 variants: You are Lara / AI is Lara">
            🎭 NPC MODE — Separate tab
          </Link>
          <Link href="/blank" className="laramono" style={{ background: t.panel, color: t.goldBright, border: `1px solid ${t.gold}`, padding: "9px 14px", fontSize: 12, fontWeight: 700, borderRadius: 4, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }} title="Blank mode — zero lore: only the sheet + 2-4 sentence opening, you lead from there">
            ⬜ BLANK MODE — Zero lore
          </Link>

          <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 220 }}>
              <button onClick={handleGenerate} disabled={loading} className="laramono"
                style={{ background: loading ? t.border : `linear-gradient(135deg, ${t.danger} 0%, ${t.danger} 100%)`, color: t.textBright, border: `1px solid ${t.gold}`, padding: "13px 28px", fontSize: 13, letterSpacing: "0.12em", fontWeight: 700, borderRadius: 6, boxShadow: loading ? "none" : `0 6px 18px rgba(122, 88, 189, 0.35), 0 2px 6px rgba(0,0,0,0.4)`, transform: loading ? "none" : "translateY(-1px)", minWidth: 200 }}>
                {loading ? "GENERATING…" : "✨ GENERATE WORLD"}
              </button>
              <span className="laramono" style={{ fontSize: 10, color: t.textMuted, letterSpacing: "0.04em", textAlign: "center" }}>
                {loading && status ? status : "≈1–3s via Groq · 5s Mistral pe mare"}
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 180 }}>
              <button onClick={handleInstantStart} disabled={loading || gameLoading} className="laramono"
                style={{ background: t.panel, color: t.textBright, border: `1px solid ${t.gold}`, padding: "13px 22px", fontSize: 13, letterSpacing: "0.08em", fontWeight: 600, borderRadius: 6, boxShadow: `0 4px 12px ${t.overlay}` }}
                title="No predefined story — the AI creates the entry directly in chat">
                💬 FREE CHAT
              </button>
              <span className="laramono" style={{ fontSize: 10, color: t.textMuted, letterSpacing: "0.04em", textAlign: "center" }}>
                no frame · direct chat entry
              </span>
            </div>
          </div>
        </div>

        {/* PANOU MOD NPC (punctul 4): protagonist separat + exemplu demo */}
        {npcMode && (
          <div style={{ border: `1px solid ${MATURITY_COLORS["16"]}`, background: t.panel, borderRadius: 4, padding: "14px 16px", marginBottom: 20, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <span style={{ fontSize: 13, color: t.textDim, flex: 1, minWidth: 240 }}>
              🎭 <b style={{ color: t.gold }}>{character.name || "Active sheet"}</b> is the central character of the story (NPC). You play:{" "}
              <b style={{ color: t.green }}>{protagonist?.name || "generic character (no sheet)"}</b>
            </span>
            <button onClick={() => { setCreatorTarget("protagonist"); setShowCreator(true); }} className="laramono"
              style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.border}`, padding: "8px 12px", fontSize: 11, letterSpacing: "0.08em", borderRadius: 4 }}>
              {protagonist ? "SWITCH PROTAGONIST" : "CREATE PROTAGONIST"}
            </button>
            {protagonist && (
              <button onClick={() => setProtagonist(null)} className="laramono"
                title="Delete the protagonist sheet — the DM shapes them generically along the way."
                style={{ background: t.panel, color: t.textMuted, border: `1px solid ${t.borderSoft}`, padding: "8px 12px", fontSize: 11, letterSpacing: "0.08em", borderRadius: 4 }}>
                NO SHEET
              </button>
            )}
            {laraVariants.length > 0 && (
              <select
                value={variantPick}
                onChange={(e) => applyLaraVariant(e.target.value)}
                className="laramono"
                title={`Quickly switch the central NPC to a saved Lara variant in the library (${laraVariants.length} available).`}
                style={{ background: t.panel, color: t.gold, border: `1px solid ${t.gold}`, padding: "8px 12px", fontSize: 11, letterSpacing: "0.08em", borderRadius: 4, maxWidth: 260 }}
              >
                <option value="">🔄 VARIANTE LARA ({laraVariants.length})</option>
                {laraVariants.map((v) => (
                  <option key={v.id} value={v.id}>{v.name}{v.role ? ` — ${String(v.role).slice(0, 40)}` : ""}</option>
                ))}
              </select>
            )}
            <button onClick={loadDemoNpcPair} className="laramono"
              title="Load the demo example: Lara = university dean (NPC), you = Alex, the student."
              style={{ background: t.panel, color: t.gold, border: `1px solid ${t.gold}`, padding: "8px 12px", fontSize: 11, letterSpacing: "0.08em", borderRadius: 4 }}>
              🎬 DEMO LARA
            </button>
          </div>
        )}

        {/* VISUAL CHARACTER CREATOR — logic in CharacterCreator */}
        {showCreator && (
          <CharacterCreator maturity={maturity} onApply={applyDraftCharacter} onError={setError} applyTitle={creatorTarget === "protagonist" ? "Target: YOUR PROTAGONIST (NPC mode)." : ""} />
        )}

        {/* AI HEALTH — cascade log + stats */}
        {showAiHealth && (
          <AiHealthPanel onClose={() => setShowAiHealth(false)} />
        )}

        {/* OPS DASHBOARD — DB/SD/RAM/uptime (01 sep 2026) */}
        {showOps && (
          <OpsDashboardPanel onClose={() => setShowOps(false)} />
        )}

        {/* AI PORTRAIT — painted portrait of the active sheet + NPCs */}
        {showPortrait && (
          <PortraitPanel
            character={character}
            npcs={campaign?.npcs || []}
            maturity={maturity}
            onClose={() => setShowPortrait(false)}
          />
        )}

        {error && (
          <div style={{ border: `1px solid ${t.danger}`, background: t.dangerBg, color: t.dangerText, padding: "12px 16px", marginBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 14 }}>
            <span>{error}</span>
            <button onClick={handleGenerate} className="laramono"
              style={{ background: t.danger, color: t.text, border: "none", padding: "6px 14px", fontSize: 11, letterSpacing: "0.08em", whiteSpace: "nowrap" }}>
              TRY AGAIN
            </button>
          </div>
        )}

        {loading && !campaign && (
          <div className="pragma-fade-in" style={{ padding: "24px", background: t.panel, border: `1px solid ${t.border}`, borderRadius: 6, marginBottom: 20 }}>
            <div className="skeleton" style={{ height: 28, width: "60%", marginBottom: 12, borderRadius: 4 }} />
            <div className="skeleton" style={{ height: 14, width: "90%", marginBottom: 8, borderRadius: 4 }} />
            <div className="skeleton" style={{ height: 14, width: "75%", marginBottom: 8, borderRadius: 4 }} />
            <div className="skeleton" style={{ height: 14, width: "85%", borderRadius: 4 }} />
            <div className="laramono" style={{ fontSize: 11, color: t.textMuted, marginTop: 12, textAlign: "center" }}>{status || "Generating…"}</div>
          </div>
        )}

        {!campaign && !loading && (
          <div style={{ padding: "36px 28px", background: `radial-gradient(700px 400px at 50% -10%, ${t.borderSoft}18 0%, ${t.panel} 65%)`, border: `1px solid ${t.gold}55`, borderRadius: 8, textAlign: "center", boxShadow: `0 8px 24px ${t.overlay}`, position: "relative", overflow: "hidden" }}>
            <div style={{ fontSize: 28, marginBottom: 12 }}>✨</div>
            <p style={{ color: t.textBright, fontFamily: "'Cormorant Garamond', serif", fontSize: 20, margin: "0 0 10px", fontWeight: 600 }}>
              Choose the desired atmosphere and format, then press <b style={{ color: t.goldBright }}>GENERATE WORLD</b> or <b style={{ color: t.goldBright }}>FREE CHAT</b>.
            </p>
            <p style={{ color: t.textMid, fontSize: 14, margin: "0 0 14px", lineHeight: 1.6 }}>
              In <b>Free Mode (Sandbox)</b>, the story has no chapter limit and you can play as long as you like through messages!
            </p>
            <p style={{ color: t.green, fontSize: 13, margin: 0, opacity: 0.95 }}>
              💡 <i>All campaigns and Game Master conversations are automatically saved on your computer.</i>
            </p>
          </div>
        )}

        {campaign && (
          <div className="pragma-fade-in">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
              <div>
                <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, margin: "0 0 6px" }}>{campaign.title}</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
                  {[
                    campaign.setting, 
                    campaign.tone, 
                    campaign.mode === "sandbox" ? "🌟 MOD LIBER / SANDBOX" : `${campaign.missions?.length} misiuni`, 
                    campaign.maturity_rating || "16+", 
                    usedModel ? `⚙ ${shortModel(usedModel)}${genDurationMs ? ` · ${Math.round(genDurationMs / 1000)}s` : ""}` : null
                  ].filter(Boolean).map((tag, i) => (
                    <span key={i} className="laramono" style={{ fontSize: 10, letterSpacing: "0.08em", border: `1px solid ${t.border}`, padding: "4px 10px", color: t.green }}>{tag}</span>
                  ))}
                </div>
              </div>

              {/* MAIN ACTION BUTTONS */}
              <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
                <button onClick={startGame} className="laramono"
                  style={{ background: t.gold, color: t.bg, border: `1px solid ${t.goldBright}`, padding: "12px 24px", fontSize: 13, fontWeight: 700, letterSpacing: "0.08em", boxShadow: "0 4px 12px rgba(138,109,59,0.3)" }}>
                  🎮 {campaign.mode === "sandbox" ? "START THE STORY IN REAL TIME" : "PLAY THE CAMPAIGN NOW"}
                </button>
                <button onClick={() => saveCampaignLocally(null, null, true)} className="laramono"
                  style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}>
                  💾 SAVE
                </button>
                <button onClick={exportCampaignJSON} className="laramono"
                  style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}
                  title="Download complete JSON file">
                  📥 EXPORT JSON
                </button>
                <button onClick={() => downloadFile(`${campaign.title}.md`, campaignToMarkdown(campaign), "text/markdown")} className="laramono"
                  style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}>
                  EXPORT MARKDOWN
                </button>
                <button onClick={() => downloadFile(`${campaign.title}_obsidian.md`, campaignToObsidian(campaign), "text/markdown")} className="laramono"
                  style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}
                  title="Markdown with tags and [[NPC]] links for Obsidian">
                  🌿 OBSIDIAN
                </button>
                <button onClick={() => downloadFile(`${campaign.title}_foundry.json`, JSON.stringify(campaignToFoundryVTT(campaign, character.name), null, 2), "application/json")} className="laramono"
                  style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}
                  title="Journals + NPC sheets in Foundry VTT adventure format">
                  🎲 FOUNDRY VTT
                </button>
                <button onClick={exportPdf} className="laramono"
                  style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em" }}
                  title="Open the print version — choose “Save as PDF” in the print dialog">
                  📄 PDF
                </button>
                {showGame && (
                  <button onClick={() => setHideFrame(!hideFrame)} className="laramono"
                    style={{ background: hideFrame ? t.gold : t.btnSecondary, color: hideFrame ? t.bg : t.textBright, border: `1px solid ${hideFrame ? t.goldBright : t.border}`, padding: "12px 18px", fontSize: 12, letterSpacing: "0.08em", fontWeight: hideFrame ? 700 : 400 }}
                    title={hideFrame ? "Show the campaign frame (premise, lore, missions)" : "Hide the frame — chat only"}>
                    {hideFrame ? "📖 SHOW FRAME" : "🖥️ FOCUS CHAT"}
                  </button>
                )}
              </div>
            </div>

            {/* CAMPAIGN FRAME — hidden in Focus Chat mode */}
            <div style={{ display: hideFrame && showGame ? "none" : "block" }}>
            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em" }}>PREMISE</h3>
            <p style={{ lineHeight: 1.75, marginBottom: 20 }}>{campaign.premise}</p>

            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em" }}>CONTEXT & LORE</h3>
            <p style={{ lineHeight: 1.75, marginBottom: 20 }}>{campaign.lore}</p>

            {/* LOCATIONS IN SANDBOX MODE */}
            {campaign.locations && campaign.locations.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em", marginBottom: 10 }}>📍 KEY LOCATIONS</h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
                  {campaign.locations.map((loc: any, idx: any) => (
                    <div key={idx} style={{ background: t.panel, border: `1px solid ${t.border}`, padding: "12px 14px", borderRadius: 4 }}>
                      <div style={{ fontWeight: 600, color: t.textBright, fontSize: 15, marginBottom: 4 }}>{loc.name}</div>
                      <div style={{ fontSize: 13, color: t.textDimmer, lineHeight: 1.5 }}>{loc.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em", marginBottom: 10 }}>
              {campaign.mode === "sandbox" ? "PUNCTUL DE PLECARE" : "MISIUNI"}
            </h3>
            {campaign.missions?.map((m: any, i: any) => (
              <MissionCard key={i} mission={m} index={i} isSandbox={campaign.mode === "sandbox"} />
            ))}

            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em", marginTop: 24 }}>PERSONAJE DIN ANTURAJ (NPC-URI)</h3>
            {campaign.npcs?.map((n: any, i: any) => {
              const conn = n.connection || n.connection_to_lara || n.connection_to_character || "";
              return (
                <div key={i} style={{ marginBottom: 10, fontSize: 14 }}>
                  <b>{n.name}</b> — {n.role}<br />
                  <span style={{ color: t.textDimmer }}>{n.personality} {conn ? `(${conn})` : ""}</span>
                </div>
              );
            })}

            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em", marginTop: 20 }}>MECANICI & DINAMICI</h3>
            <ul>{campaign.mechanics?.map((m: any, i: any) => <li key={i}>{m}</li>)}</ul>

            <h3 style={{ color: t.gold, fontSize: 14, letterSpacing: "0.08em" }}>FUTURE DIRECTIONS</h3>
            <ul>{campaign.endings?.map((e: any, i: any) => <li key={i}>{e}</li>)}</ul>
            </div>

            {/* FOCUS CHAT banner when the frame is hidden */}
            {hideFrame && showGame && (
              <div style={{ background: t.panel, border: `1px dashed ${t.gold}`, borderRadius: 6, padding: "10px 14px", marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span className="laramono" style={{ fontSize: 11, color: t.textMuted }}>🖥️ Focus Chat — cadrul campaniei e ascuns</span>
                <button onClick={() => setHideFrame(false)} className="laramono" style={{ background: t.gold, color: t.bg, border: "none", padding: "6px 12px", fontSize: 11, borderRadius: 4 }}>📖 SHOW FRAME</button>
              </div>
            )}

            {/* GAMEPLAY SECTION — UI in GameSection, logic stays here */}
            {showGame && (
              <GameSection
                storyBible={storyBible}
                campaign={campaign}
                characterName={npcMode ? (protagonist?.name || "Main Character") : character.name}
                npcMode={npcMode}
                centralName={character.name}
                messages={gameMessages}
                storySummary={storySummary}
                storyChapters={storyChapters}
                loading={gameLoading}
                error={gameError}
                sectionRef={gameSectionRef}
                onSend={sendGameAction}
                onSave={() => saveCampaignLocally(null, null, true)}
                onReset={resetGame}
                onChronicle={() => setShowChronicle(true)}
                onRelations={() => setShowRelations(true)}
              />
            )}

            {/* NPC RELATIONSHIP GRAPH */}
            {showGame && showRelations && (
              <RelationshipGraphPanel
                campaign={campaign}
                bible={storyBible}
                npcMode={npcMode}
                characterLabel={npcMode ? (protagonist?.name || "Main Character") : character.name}
                centralNpc={npcMode ? { name: character.name, role: character.role, personality: character.personality } : null}
                onClose={() => setShowRelations(false)}
              />
            )}

            {/* CRONICA CAMPANIEI — povestirea sesiunii + export .md/PDF (26 aug 2026) */}
            {showGame && showChronicle && (
              <ChroniclePanel
                campaign={campaign}
                characterLabel={npcMode ? (protagonist?.name || "Main Character") : character.name}
                centralName={character.name}
                npcMode={npcMode}
                maturity={maturity}
                messages={gameMessages}
                initialChronicle={chronicle}
                onSaved={(c) => { setChronicle(c); saveCampaignLocally(null, null, false, { chronicle: c }); }}
                onClose={() => setShowChronicle(false)}
              />
            )}
          </div>
        )}
      </div>
      {/* FOOTER stats — 28 aug polish E */}
      <footer style={{ borderTop: `1px solid ${t.borderFaint}`, padding: "16px 24px", textAlign: "center", color: t.textMuted, fontSize: 11, letterSpacing: "0.04em" }} className="laramono">
        <span>📦 {savedCampaigns.length} campanii · 👥 {savedCharacters.length} personaje · ✅ 150 teste</span>
        <span style={{ margin: "0 8px", opacity: 0.4 }}>·</span>
        <span style={{ color: t.textDim }}>Groq→Mistral 30s · OR 10s</span>
        <span style={{ margin: "0 8px", opacity: 0.4 }}>·</span>
        <span>🔒 private network</span>
        <span style={{ margin: "0 8px", opacity: 0.4 }}>·</span>
        <a href="https://github.com/LazyTitan0074/pragma-rpg" target="_blank" rel="noopener noreferrer" style={{ color: t.gold, textDecoration: "none" }}>pragma-rpg v2.0</a>
      </footer>
    </div>
    </ThemeContext.Provider>
  );
}
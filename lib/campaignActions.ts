// Helpers extrași din monolitul CampaignGenerator.tsx:174 (01 sep 2026)
// Scop: reduce 1467L → <1200L, logică pură + side-effects izolate, testabilă
// Toate funcțiile primesc un ctx cu state/settere — componenta rămâne orchestator subțire.

import { getDeviceId, syncSaveToServer, pushCharacterToServer, deleteCharacterOnServer } from "./campaignHelpers";
import { downloadFile } from "./exporters";

const STORAGE_KEY = "pragma_saved_campaigns_v1";
const CHARACTERS_KEY = "pragma_saved_characters_v1";
const MAX_SAVED_CAMPAIGNS = 20;
const MAX_SAVED_CHARACTERS = 60;

// Lume persistentă — merge bible (extras din saveCampaignLocally 28 aug)
export function mergeWorldBible(worldBible: any, storyBible: any) {
  const wb: any = worldBible || {};
  const cb: any = storyBible || {};
  const uniq = (arr: any[]) => [...new Set(arr.filter(Boolean).map((s: any) => String(s).trim()).filter(Boolean))];
  const merged: any = { ...wb };
  merged.decizii = uniq([...(wb.decizii || []), ...(cb.decizii || [])]).slice(0, 30);
  merged.fire_deschise = uniq([...(wb.fire_deschise || []), ...(cb.fire_deschise || [])]).slice(0, 20);
  const byName = new Map<string, any>();
  for (const n of [...(wb.npcs || []), ...(cb.npcs || [])]) { const k = String(n?.nume || n?.name || "").toLowerCase().trim(); if (k && !byName.has(k)) byName.set(k, n); }
  merged.npcs = [...byName.values()].slice(0, 20);
  const hasText = (arr: any[], text: string) => arr.some((x: any) => String(x?.text || x?.nume || "").trim().toLowerCase() === text.trim().toLowerCase());
  merged.promisiuni_secrete = [...(wb.promisiuni_secrete || [])];
  for (const p of cb.promisiuni_secrete || []) if (!hasText(merged.promisiuni_secrete, String(p.text || ""))) merged.promisiuni_secrete.push(p);
  merged.obiecte = [...(wb.obiecte || [])];
  for (const o of cb.obiecte || []) if (!hasText(merged.obiecte, String(o.nume || o.name || ""))) merged.obiecte.push(o);
  const secByName = new Map<string, any>();
  for (const s of wb.npcs_secundari || []) { const k = String(s?.nume || s?.name || "").toLowerCase().trim(); if (k) secByName.set(k, s); }
  for (const s of cb.npcs_secundari || []) { const k = String(s?.nume || s?.name || "").toLowerCase().trim(); if (k) secByName.set(k, s); }
  if (secByName.size) merged.npcs_secundari = [...secByName.values()].slice(0, 8);
  if (cb.npc_central) merged.npc_central = cb.npc_central;
  if (cb.protagonist_ledger) merged.protagonist_ledger = cb.protagonist_ledger;
  return merged;
}

export interface SaveCampaignCtx {
  campaign: any;
  gameMessages: any[];
  currentId: string | null;
  character: any;
  variant: string;
  length: string;
  maturity: string;
  usedModel: string | null;
  storySummary: string;
  storyBible: any;
  storyChapters: string[];
  chronicle?: any;
  npcMode: boolean;
  protagonist: any;
  savedCampaigns: any[];
  worlds: any[];
  worldId: string | null;
  setCurrentId: (v: string | null) => void;
  setSavedCampaigns: (v: any[] | ((p: any[]) => any[])) => void;
  setSaveNotification: (v: string) => void;
  setWorlds: (v: any[]) => void;
}

export function saveCampaignLocally(ctx: SaveCampaignCtx, customCampaign: any = null, customMessages: any = null, manual = true, overrides: any = {}) {
  const campToSave = customCampaign || ctx.campaign;
  if (!campToSave) return;
  const msgsToSave = customMessages !== null ? customMessages : ctx.gameMessages;
  const saveId = overrides.id || ctx.currentId || `camp_${Date.now()}`;
  if (!overrides.id && !ctx.currentId) ctx.setCurrentId(saveId);

  const recCharacter = overrides.character !== undefined ? overrides.character : ctx.character;
  const recVariant = overrides.variant !== undefined ? overrides.variant : ctx.variant;
  const recLength = overrides.length !== undefined ? overrides.length : ctx.length;
  const recMaturity = overrides.maturity !== undefined ? overrides.maturity : ctx.maturity;
  const recUsedModel = overrides.usedModel !== undefined ? overrides.usedModel : ctx.usedModel;
  const recSummary = overrides.storySummary !== undefined ? overrides.storySummary : ctx.storySummary;
  const recBible = overrides.storyBible !== undefined ? overrides.storyBible : ctx.storyBible;
  const recChapters = overrides.storyChapters !== undefined ? overrides.storyChapters : ctx.storyChapters;
  const recNpcMode = overrides.npcMode !== undefined ? Boolean(overrides.npcMode) : ctx.npcMode;
  const recProtagonist = overrides.protagonist !== undefined ? overrides.protagonist : ctx.protagonist;
  // P2 (12 sep): cronica persistată + amprenta transcriptului (memoizare P3).
  const recChronicle = overrides.chronicle !== undefined ? overrides.chronicle : (ctx as any).chronicle;

  const record = {
    id: saveId,
    deviceId: getDeviceId(),
    title: campToSave.title || "Untitled Campaign",
    setting: campToSave.setting || "Necunoscut",
    tone: campToSave.tone || "General",
    mode: campToSave.mode || (recLength === "sandbox" ? "sandbox" : "missions"),
    variant: recVariant,
    length: recLength,
    maturity: recMaturity,
    usedModel: recUsedModel,
    character: recCharacter,
    campaign: campToSave,
    gameMessages: msgsToSave,
    storySummary: recSummary || "",
    storyBible: recBible || null,
    storyChapters: Array.isArray(recChapters) ? recChapters : [],
    npcMode: recNpcMode,
    protagonist: recProtagonist,
    chronicle: recChronicle && typeof recChronicle === "object" ? recChronicle : null,
    updatedAt: new Date().toISOString(),
  };

  const buildUpdatedList = () => {
    const existing = ctx.savedCampaigns.filter((item) => item.id !== saveId);
    return [record, ...existing].slice(0, MAX_SAVED_CAMPAIGNS);
  };

  try {
    const updatedList = buildUpdatedList();
    ctx.setSavedCampaigns(updatedList);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedList));
    if (manual) {
      ctx.setSaveNotification("✅ Campaign saved on this computer!");
      setTimeout(() => ctx.setSaveNotification(""), 3500);
    }
  } catch (e) {
    console.error("Error saving to localStorage:", e);
    try {
      const trimmed = buildUpdatedList().slice(0, Math.ceil(MAX_SAVED_CAMPAIGNS / 2));
      ctx.setSavedCampaigns(trimmed);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      if (manual) {
        ctx.setSaveNotification("⚠️ Insufficient space — only the most recent campaigns were kept.");
        setTimeout(() => ctx.setSaveNotification(""), 3500);
      }
    } catch (e2) {
      console.error("The truncated save failed too:", e2);
      if (manual) {
        ctx.setSaveNotification("❌ Local save error.");
        setTimeout(() => ctx.setSaveNotification(""), 3500);
      }
    }
  }

  syncSaveToServer(record);
  if (ctx.worldId && recBible && typeof recBible === "object" && Object.keys(recBible as object).length) {
    const world = ctx.worlds.find((w: any) => w.id === ctx.worldId);
    if (world) {
      try {
        const merged = mergeWorldBible((world as any).bible, recBible);
        fetch("/api/worlds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ world: { id: world.id, name: world.name, setting: world.setting, bible: merged } }) })
          .then(() => fetch("/api/worlds").then(r => r.json()).then(d => { if (Array.isArray(d.worlds)) ctx.setWorlds(d.worlds); }).catch(()=>{}))
          .catch(()=>{});
      } catch {}
    }
  }
}

export function deleteSavedCampaign(ctx: { savedCampaigns: any[]; setSavedCampaigns: (v: any[]) => void; currentId: string | null; setCurrentId: (v: string | null) => void }, id: any, e: any) {
  if (e) e.stopPropagation();
  if (!confirm("Are you sure you want to delete this saved campaign? It will be deleted from ALL devices.")) return;
  const updated = ctx.savedCampaigns.filter((item) => item.id !== id);
  ctx.setSavedCampaigns(updated);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); } catch (err) { console.error(err); }
  fetch(`/api/saves?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  if (ctx.currentId === id) ctx.setCurrentId(null);
}

export function duplicateSavedCampaign(ctx: { savedCampaigns: any[]; setSavedCampaigns: (v: any[]) => void; setSaveNotification: (v: string) => void }, item: any, e: any) {
  if (e) e.stopPropagation();
  const newId = `camp_${Date.now()}`;
  const cloned = { ...item, id: newId, title: `${item.title} (Copie)`, updatedAt: new Date().toISOString() };
  const updatedList = [cloned, ...ctx.savedCampaigns];
  ctx.setSavedCampaigns(updatedList);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedList));
    ctx.setSaveNotification("📋 Campaign duplicated successfully!");
    setTimeout(() => ctx.setSaveNotification(""), 3500);
  } catch (err) { console.error(err); }
  syncSaveToServer({ ...cloned, deviceId: getDeviceId() });
}

export interface LoadCampaignCtx {
  setCurrentId: (v: string | null) => void;
  setCharacter: (v: any) => void;
  setFileName: (v: string) => void;
  setVariant: (v: string) => void;
  setLength: (v: string) => void;
  setMaturity: (v: string) => void;
  setNpcMode: (v: boolean) => void;
  setProtagonist: (v: any) => void;
  setCampaign: (v: any) => void;
  setUsedModel: (v: string | null) => void;
  setGameMessages: (v: any[]) => void;
  setStorySummary: (v: string) => void;
  setStoryBible: (v: any) => void;
  setStoryChapters: (v: string[]) => void;
  setChronicle: (v: any) => void;
  setShowGame: (v: boolean) => void;
  setShowSavedModal: (v: boolean) => void;
  setError: (v: string | null) => void;
  setSaveNotification: (v: string) => void;
}

export function loadSavedCampaign(ctx: LoadCampaignCtx, item: any, defaultChar: any) {
  ctx.setCurrentId(item.id);
  ctx.setCharacter(item.character || defaultChar);
  ctx.setFileName(item.character?.name ? `${item.character.name} (din salvare)` : "Personaj salvat");
  ctx.setVariant(item.variant || "politic");
  ctx.setLength(item.length || "sandbox");
  ctx.setMaturity(item.maturity || "18");
  ctx.setNpcMode(Boolean(item.npcMode));
  ctx.setProtagonist(item.protagonist && typeof item.protagonist === "object" && Object.keys(item.protagonist).length ? item.protagonist : null);
  ctx.setCampaign(item.campaign);
  ctx.setUsedModel(item.usedModel || null);
  ctx.setGameMessages(Array.isArray(item.gameMessages) ? item.gameMessages : []);
  ctx.setStorySummary(item.storySummary || "");
  ctx.setStoryBible(item.storyBible && typeof item.storyBible === "object" ? item.storyBible : null);
  ctx.setStoryChapters(Array.isArray(item.storyChapters) ? item.storyChapters.filter((c: any) => typeof c === "string" && c.trim()) : []);
  ctx.setChronicle(item.chronicle && typeof item.chronicle === "object" && typeof item.chronicle.title === "string" && typeof item.chronicle.body === "string" ? item.chronicle : null);
  ctx.setShowGame(Array.isArray(item.gameMessages) && item.gameMessages.length > 0);
  ctx.setShowSavedModal(false);
  ctx.setError(null);
  ctx.setSaveNotification(`📖 Loaded campaign: "${item.title}"`);
  setTimeout(() => ctx.setSaveNotification(""), 3500);
}

export function exportCampaignJSON(campaign: any, character: any, gameMessages: any[], storySummary: string, storyBible: any, variant: string, length: string, maturity: string, usedModel: string | null, npcMode: boolean, protagonist: any, storyChapters: string[] = [], chronicle: any = null) {
  if (!campaign) return;
  const payload = { version: "1.0", type: "pragma_campaign_save", exportedAt: new Date().toISOString(), character, campaign, gameMessages, storySummary: storySummary || "", storyBible, storyChapters: Array.isArray(storyChapters) ? storyChapters : [], chronicle: chronicle || null, variant, length, maturity, usedModel, npcMode, protagonist };
  const safeTitle = (campaign.title || "campanie").toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  downloadFile(`${safeTitle}_salvare.json`, JSON.stringify(payload, null, 2), "application/json");
}

export function exportCharacterJSON(character: any) {
  const safeName = (character.name || "personaj").toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  downloadFile(`personaj_${safeName}.json`, JSON.stringify(character, null, 2), "application/json");
}

export function exportSavedItem(item: any) {
  const payload = { version: "1.0", type: "pragma_campaign_save", exportedAt: new Date().toISOString(), character: item.character, campaign: item.campaign, gameMessages: item.gameMessages || [], storySummary: item.storySummary || "", storyBible: item.storyBible || null, storyChapters: Array.isArray(item.storyChapters) ? item.storyChapters : [], chronicle: item.chronicle || null, variant: item.variant, length: item.length, maturity: item.maturity || "18", usedModel: item.usedModel, npcMode: Boolean(item.npcMode), protagonist: item.protagonist };
  const safe = (item.title || "campanie").toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  downloadFile(`${safe}_salvare.json`, JSON.stringify(payload, null, 2), "application/json");
}

export function exportCharacterFile(item: any) {
  const safe = (item.name || "fara_nume").toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
  downloadFile(`personaj_${safe}.json`, JSON.stringify(item, null, 2), "application/json");
}

export interface CharacterLibraryCtx {
  savedCharacters: any[];
  persistCharacters: (list: any[]) => boolean;
  setSaveNotification: (v: string) => void;
  localStorageKey?: string;
}

export function saveCharacterToLibrary(ctx: CharacterLibraryCtx, sheet: any) {
  const previous = ctx.savedCharacters.find((c) => c.name === sheet.name);
  const filtered = ctx.savedCharacters.filter((c) => c.name !== sheet.name);
  const updated = [{ ...sheet, id: `char_${Date.now()}`, updatedAt: new Date().toISOString() }, ...filtered].slice(0, MAX_SAVED_CHARACTERS);
  ctx.persistCharacters(updated);
  pushCharacterToServer(updated[0]).then((ok) => {
    if (!ok) return;
    const fresh = updated.map((c) => (c.id === updated[0].id ? { ...c, serverSynced: true } : c));
    localStorage.setItem(CHARACTERS_KEY, JSON.stringify(fresh));
  });
  if (previous && previous.id && previous.id !== updated[0].id) deleteCharacterOnServer(previous.id);
  return updated[0];
}

export function applyDraftCharacter(ctx: { savedCharacters: any[]; persistCharacters: (l: any[]) => boolean; setSaveNotification: (v: string) => void; creatorTarget: string; setProtagonist: (v: any) => void; setCharacter: (v: any) => void; setFileName: (v: string) => void; setShowCreator: (v: boolean) => void }, sheet: any) {
  if (!sheet?.name?.trim()) return;
  const saved = saveCharacterToLibrary({ savedCharacters: ctx.savedCharacters, persistCharacters: ctx.persistCharacters, setSaveNotification: ctx.setSaveNotification }, sheet);
  if (ctx.creatorTarget === "protagonist") {
    ctx.setProtagonist(sheet);
    ctx.setShowCreator(false);
    ctx.setSaveNotification(`🧑 Protagonist "${saved.name}" is active and saved in the library!`);
    setTimeout(() => ctx.setSaveNotification(""), 3500);
    return;
  }
  ctx.setCharacter(sheet);
  ctx.setFileName(`${saved.name} (creat cu AI)`);
  ctx.setShowCreator(false);
  ctx.setSaveNotification(`🎭 Character "${saved.name}" is active and saved in the library!`);
  setTimeout(() => ctx.setSaveNotification(""), 3500);
}

export function useSavedCharacter(ctx: { setCharacter: (v: any) => void; setFileName: (v: string) => void; setShowCharModal: (v: boolean) => void; setSaveNotification: (v: string) => void }, item: any) {
  ctx.setCharacter(item);
  ctx.setFileName(`${item.name} (from library)`);
  ctx.setShowCharModal(false);
  ctx.setSaveNotification(`👤 Personajul activ e acum "${item.name}".`);
  setTimeout(() => ctx.setSaveNotification(""), 3500);
}

export function deleteSavedCharacter(ctx: { savedCharacters: any[]; persistCharacters: (l: any[]) => boolean }, id: any, e: any) {
  if (e) e.stopPropagation();
  if (!confirm("Delete this character from the library?")) return;
  ctx.persistCharacters(ctx.savedCharacters.filter((c) => c.id !== id));
  deleteCharacterOnServer(id);
}

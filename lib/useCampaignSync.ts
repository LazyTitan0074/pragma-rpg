// Hook extras din monolitul CampaignGenerator.tsx:173 — sync persistent campaigns + characters
// 01 sep 2026 — reduce monolitul 1719L → <1500L, logica testabilă via savesSync.test
// Păstrează 100% comportamentul: localStorage LWW + tombstones + planSync + polling 25s + visibilitate

import { useState, useEffect, useRef } from "react";
import { planSync, isBlankRecord } from "./savesSync";
import { mergeCampaignLists } from "./exporters";
import { getDeviceId, syncSaveToServer, pushCharacterToServer } from "./campaignHelpers";

const STORAGE_KEY = "pragma_saved_campaigns_v1";
const CHARACTERS_KEY = "pragma_saved_characters_v1";
const MAX_SAVED_CAMPAIGNS = 20;
const MAX_SAVED_CHARACTERS = 60;

export interface PersistentSyncOptions {
  currentId?: string | null;
  showGame?: boolean;
  onNotify?: (msg: string) => void;
}

export function usePersistentSync(opts: PersistentSyncOptions = {}) {
  const { currentId = null, showGame = false, onNotify } = opts;
  const [savedCampaigns, setSavedCampaigns] = useState<any[]>([]);
  const [savedCharacters, setSavedCharacters] = useState<any[]>([]);

  const syncingRef = useRef(false);
  const lastSyncRef = useRef(0);
  const syncWithServerRef = useRef<(() => void) | null>(null);
  const activeSessionRef = useRef<{ id: string | null; open: boolean }>({ id: null, open: false });
  const charactersSyncStarted = useRef(false);

  useEffect(() => {
    activeSessionRef.current = { id: currentId, open: showGame };
  }, [currentId, showGame]);

  // Campanii: load local + sync bidirecțional planSync + tombstones
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setSavedCampaigns(list);
      }
    } catch (e) {
      console.warn("Could not load saves from localStorage:", e);
    }

    async function runServerSync() {
      if (syncingRef.current) return;
      const now = Date.now();
      if (now - lastSyncRef.current < 3000) return;
      syncingRef.current = true;
      lastSyncRef.current = now;
      try {
        const res = await fetch("/api/saves");
        if (!res.ok) return;
        const data = await res.json();
        const serverList: any[] = Array.isArray(data.campaigns) ? data.campaigns : [];
        const tombstones: any[] = Array.isArray(data.tombstones) ? data.tombstones : [];
        // Slot separat Blank (12 sep 2026): sesiunile blank nu intră niciodată
        // în lista principală — le gestionează tab-ul Blank din propriul slot.
        const mainServerList = serverList.filter((c) => !isBlankRecord(c));

        let localList: any[] = [];
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) localList = parsed;
          }
        } catch {}

        const { toPush, toFetch, toDeleteLocally } = planSync(localList, mainServerList, tombstones);

        if (toDeleteLocally.length > 0) {
          const deadIds = new Set(toDeleteLocally.map((x) => x.id));
          const remaining = localList.filter((item) => !deadIds.has(item.id));
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining)); } catch {}
          setSavedCampaigns(remaining);
          const session = activeSessionRef.current;
          const killedOpen = toDeleteLocally.find((x) => x.id === session.id);
          if (session.open && killedOpen && onNotify) {
            onNotify(`🗑️ "${killedOpen.title}" was deleted from another device.`);
          }
        }

        await Promise.allSettled(toPush.map((item) => syncSaveToServer({ ...item, deviceId: getDeviceId() })));

        const pulled: any[] = [];
        for (const meta of toFetch.slice(0, MAX_SAVED_CAMPAIGNS)) {
          try {
            const r = await fetch(`/api/saves?id=${encodeURIComponent(meta.id)}`);
            if (!r.ok) break;
            const d = await r.json();
            if (d.record) pulled.push(d.record);
          } catch { break; }
        }

        if (pulled.length > 0) {
          setSavedCampaigns((prev) => {
            const merged = mergeCampaignLists(prev, pulled);
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch {}
            return merged;
          });
          const session = activeSessionRef.current;
          if (session.open) {
            const activeHit = pulled.find((rec) => rec.id === session.id);
            if (activeHit && onNotify) {
              onNotify(`🔄 "${activeHit.title}" has a newer version from another device — find it in SAVED CAMPAIGNS.`);
            }
          }
        }
      } catch (e) {
        console.warn("Server sync failed — working locally only:", (e as Error).message);
      } finally {
        syncingRef.current = false;
      }
    }
    syncWithServerRef.current = runServerSync;
    runServerSync();
  }, []); // onNotify stabil via ref? păstrăm deps goale ca originalul — notificația folosește closure-ul inițial

  // Polling + visibility
  useEffect(() => {
    const onWake = () => {
      if (document.visibilityState === "visible") syncWithServerRef.current?.();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      syncWithServerRef.current?.();
    }, 25000);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      clearInterval(interval);
    };
  }, []);

  // Personaje: load + sync LWW + tombstones
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CHARACTERS_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setSavedCharacters(list);
      }
    } catch (e) {
      console.warn("Could not load saved characters:", e);
    }
    if (!charactersSyncStarted.current) {
      charactersSyncStarted.current = true;
      syncCharactersWithServer();
    }
  }, []);

  function persistCharacters(list: any) {
    setSavedCharacters(list);
    try {
      localStorage.setItem(CHARACTERS_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      console.error("Eroare la salvarea bibliotecii de personaje:", e);
      return false;
    }
  }

  async function syncCharactersWithServer() {
    let local: any[] = [];
    try {
      const raw = localStorage.getItem(CHARACTERS_KEY);
      local = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(local)) local = [];
    } catch { local = []; }

    let remoteRecords: any[] = [];
    let tombstones: any[] = [];
    try {
      const res = await fetch("/api/characters");
      if (res.ok) {
        const data = await res.json();
        remoteRecords = Array.isArray(data.characters) ? data.characters : [];
        tombstones = Array.isArray(data.tombstones) ? data.tombstones : [];
      }
    } catch (e) {
      console.warn("Character library: server unavailable, local ones only:", e);
      return;
    }

    const graveById = new Map(
      tombstones.filter((t) => t && t.id).map((t) => [t.id, typeof t.deletedAt === "number" ? t.deletedAt : Date.parse(t.deletedAt) || 0])
    );
    const isDead = (sheet: any) => {
      const grave = graveById.get(sheet.id);
      return grave !== undefined && (Date.parse(sheet.updatedAt) || 0) <= grave;
    };
    const isResurrected = (sheet: any) => {
      const grave = graveById.get(sheet.id);
      return grave !== undefined && (Date.parse(sheet.updatedAt) || 0) > grave;
    };

    const pushedNow = new Set<string>();
    for (const sheet of local) {
      if (isDead(sheet)) continue;
      if (isResurrected(sheet)) sheet.serverSynced = false;
      if (sheet.serverSynced) continue;
      const ok = await pushCharacterToServer(sheet);
      if (ok) {
        sheet.serverSynced = true;
        pushedNow.add(sheet.id);
      }
    }
    if (local.some((s) => s.serverSynced)) persistCharacters(local);

    const byId = new Map(local.map((s) => [s.id, s]));
    let merged = false;
    for (const rec of remoteRecords) {
      const existing = byId.get(rec.id);
      const remoteTime = typeof rec.updatedAt === "number" ? rec.updatedAt : Date.parse(rec.updatedAt) || 0;
      const localTime = existing ? Date.parse(existing.updatedAt) || 0 : -1;
      if (!existing || remoteTime > localTime) {
        byId.set(rec.id, { ...rec.character, id: rec.id, serverSynced: true, ...(Number.isFinite(remoteTime) ? { updatedAt: new Date(remoteTime).toISOString() } : {}) });
        merged = true;
      }
    }

    const remoteIds = new Set(remoteRecords.map((r) => r.id));
    for (const id of pushedNow) remoteIds.add(id);
    for (const sheet of [...byId.values()]) {
      if (!remoteIds.has(sheet.id) && (isDead(sheet) || sheet.serverSynced)) {
        byId.delete(sheet.id);
        merged = true;
      }
    }

    if (merged || local.some((s) => s.serverSynced)) {
      const list = [...byId.values()].slice(0, MAX_SAVED_CHARACTERS);
      persistCharacters(list);
    }
  }

  return {
    savedCampaigns,
    setSavedCampaigns,
    savedCharacters,
    setSavedCharacters,
    persistCharacters,
    syncCharactersWithServer,
  };
}

// Compatibilitate cu importul vechi
export function useCampaignSync(opts: any = {}) {
  return { planSync };
}

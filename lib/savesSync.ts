// Logica pură de planificare a sincronizării salvărilor între device-uri.
// Nu depinde de React sau fetch — poate fi testată direct cu node --test.
//
// Comparăm metadata serverului cu lista locală și calculăm ambele direcții:
// - toPush  — campaniile care există doar local SAU au versiunea locală mai nouă decât ce știe serverul;
// - toFetch — campaniile care există doar pe server SAU au versiunea serverului mai nouă decât
//   copia locală (fix: până acum campaniile existente nu se actualizau niciodată din server).
//
// Timestampurile sosesc în două formate (ISO string de la client, epoch ms număr de la server),
// deci le normalizăm prin Date.

export interface SyncRecord {
  id: string;
  updatedAt?: string | number;
  [key: string]: unknown;
}

export interface TombstoneRecord {
  id: string;
  deletedAt: number | string;
}

export interface SyncPlan {
  toPush: SyncRecord[];
  toFetch: SyncRecord[];
  toDeleteLocally: SyncRecord[];
}

/**
 * Slot separat Blank (12 sep 2026): sesiunile blank trăiesc pe server în
 * același tabel, dar cu `mode: "blank"` / `blank: true`. Sync-ul principal
 * le ignoră complet; tab-ul Blank își sincronizează doar ale lui.
 */
export function isBlankRecord(item: unknown): boolean {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  return r.blank === true || r.mode === "blank";
}

export function recordTime(value: unknown): number {
  if (value == null) return 0;
  const t = new Date(value as string | number).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Ștergerile înregistrate pe server (23 aug 2026) împiedică „învierea”
 * campaniilor șterse pe alt device care ajung să fie re-urcate de un device
 * ce a fost offline la momentul ștergerii.
 */
export function planSync(
  localList: SyncRecord[] = [],
  serverList: SyncRecord[] = [],
  tombstones: TombstoneRecord[] = []
): SyncPlan {
  const locals = Array.isArray(localList)
    ? localList.filter((x) => x && typeof x === "object" && x.id)
    : [];
  const remotes = Array.isArray(serverList)
    ? serverList.filter((x) => x && typeof x === "object" && x.id)
    : [];
  const graves = Array.isArray(tombstones)
    ? tombstones.filter((t) => t && t.id)
    : [];

  const remoteById = new Map(remotes.map((r) => [r.id, r]));
  const graveById = new Map(graves.map((g) => [g.id, recordTime(g.deletedAt)]));
  // Ștergerile se aplică local DOAR dacă copia locală nu e mai nouă decât mormântul
  // (o editare ulterioară ștergerii e intenție conștientă de păstrare/refacere).
  const toDeleteLocally = locals.filter((item) => {
    const deletedAt = graveById.get(item.id);
    return deletedAt !== undefined && recordTime(item.updatedAt) <= deletedAt;
  });

  const toPush = locals.filter((item) => {
    if (toDeleteLocally.includes(item)) return false; // mormânt câștigă
    const deletedAt = graveById.get(item.id);
    if (deletedAt !== undefined && recordTime(item.updatedAt) <= deletedAt)
      return false;
    const remote = remoteById.get(item.id);
    return !remote || recordTime(item.updatedAt) > recordTime(remote.updatedAt);
  });

  const toFetch = remotes.filter((meta) => {
    const local = locals.find((l) => l.id === meta.id);
    return !local || recordTime(meta.updatedAt) > recordTime(local.updatedAt);
  });

  return { toPush, toFetch, toDeleteLocally };
}

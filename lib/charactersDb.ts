// Persistența pe server pentru BIBLIOTECA DE PERSONAJE (23 august 2026):
// până azi personajele trăiau doar în localStorage-ul fiecărui browser; acum
// the same library is available on any device on your private network.
// Același fișier DB ca salvările (data/pragma.db), tabelă separată, zero dependințe.
//
// Strategie de conflict: last-write-wins după updated_at, ca la campanii
// (single-user setup; protection is only against stale overwrites).

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

type LooseRecord = Record<string, unknown>;

interface CharacterRow extends LooseRecord {
  id: string;
  device_id?: string;
  name?: string;
  role?: string;
  universe?: string;
  character_json?: string;
  updated_at?: number;
}

export interface UpsertResult {
  ok: boolean;
  applied: boolean;
  reason?: string;
}

const DATA_DIR =
  process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "pragma.db");

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL DEFAULT 'necunoscut',
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      universe TEXT NOT NULL DEFAULT '',
      character_json TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_characters_updated ON characters(updated_at DESC);
    CREATE TABLE IF NOT EXISTS tombstones (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      deleted_at INTEGER NOT NULL
    );
  `);
  return db;
}

export function initCharactersDb(): void {
  getDb();
}

interface NormalizedRecord {
  device_id: string;
  name: string;
  role: string;
  universe: string;
  character_json: string;
}

function normalizeRecord(input: LooseRecord): NormalizedRecord & { id: string; updated_at: number } {
  if (!input || typeof input !== "object") {
    throw new Error("Record invalid: expected a character sheet.");
  }
  const id =
    typeof input.id === "string" && input.id.trim() ? input.id.trim() : null;
  if (!id) throw new Error("Record invalid: missing character id.");

  const num = (v: unknown): number => {
    if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
    if (typeof v === "string") {
      const parsed = Date.parse(v);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return Date.now();
  };
  const str = (v: unknown, fallback = ""): string =>
    typeof v === "string" ? v : fallback;
  const sheet =
    input.character && typeof input.character === "object"
      ? (input.character as LooseRecord)
      : {};
  const name = str(sheet.name).trim();

  return {
    id,
    device_id: str(input.deviceId, "necunoscut"),
    name: name || "Untitled",
    role: str(sheet.role),
    universe: str(sheet.universe),
    character_json: (() => {
      try {
        return JSON.stringify(sheet);
      } catch {
        return "{}";
      }
    })(),
    updated_at: Math.trunc(num(input.updatedAt)),
  } as unknown as NormalizedRecord & { id: string; updated_at: number };
}

function rowToRecord(row: CharacterRow): LooseRecord {
  let sheet: LooseRecord = {};
  try {
    sheet = JSON.parse(row.character_json ?? "") as LooseRecord;
  } catch {}
  return {
    id: row.id,
    deviceId: row.device_id,
    name: row.name,
    role: row.role,
    universe: row.universe,
    character: sheet,
    updatedAt: row.updated_at,
  };
}

/**
 * Inserează sau actualizează un personaj (last-write-wins după updated_at;
 * la timestamp egal câștigă scrierea primită — retry-uri idempotente).
 * Gardă anti-înviere: tombstone mai nou decât scrierea → respinsă; editare mai
 * nouă decât ștergere → intenție conștientă de refacere, mormântul se eliberează.
 */
export function upsertCharacter(record: LooseRecord): UpsertResult {
  const r = normalizeRecord(record);
  const database = getDb();

  const grave = database
    .prepare(
      "SELECT deleted_at FROM tombstones WHERE id = ? AND kind = 'character'"
    )
    .get(r.id) as CharacterRow | undefined;
  if (grave) {
    if (r.updated_at <= Number(grave.deleted_at)) {
      return {
        ok: true,
        applied: false,
        reason: "recently deleted on another device (tombstone)",
      };
    }
    database
      .prepare("DELETE FROM tombstones WHERE id = ? AND kind = 'character'")
      .run(r.id);
  }

  const existing = database
    .prepare("SELECT updated_at FROM characters WHERE id = ?")
    .get(r.id) as CharacterRow | undefined;
  if (existing && Number(existing.updated_at) > r.updated_at) {
    return {
      ok: true,
      applied: false,
      reason: "older version than the existing one",
    };
  }
  database
    .prepare(
      `INSERT INTO characters (id, device_id, name, role, universe, character_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         device_id = excluded.device_id,
         name = excluded.name,
         role = excluded.role,
         universe = excluded.universe,
         character_json = excluded.character_json,
         updated_at = excluded.updated_at`
    )
    .run(
      r.id,
      r.device_id,
      r.name,
      r.role,
      r.universe,
      r.character_json,
      r.updated_at
    );
  return { ok: true, applied: true };
}

/** Listă completă (fișele sunt mici; biblioteca e o singură colecție partajată). */
export function listCharacters(): LooseRecord[] {
  const rows = getDb()
    .prepare("SELECT * FROM characters ORDER BY updated_at DESC")
    .all() as CharacterRow[];
  return rows.map(rowToRecord);
}

export function getCharacter(id: unknown): LooseRecord | null {
  if (typeof id !== "string" || !id.trim()) return null;
  const row = getDb()
    .prepare("SELECT * FROM characters WHERE id = ?")
    .get(id.trim()) as CharacterRow | undefined;
  return row ? rowToRecord(row) : null;
}

/** Șterge după id și lasă tombstone, ca sync-ul să nu-l învieze de pe alte device-uri. */
export function deleteCharacter(id: unknown): boolean {
  if (typeof id !== "string" || !id.trim()) return false;
  const database = getDb();
  const result = database
    .prepare("DELETE FROM characters WHERE id = ?")
    .run(id.trim());
  if (result.changes > 0) {
    database
      .prepare(
        "INSERT INTO tombstones (id, kind, deleted_at) VALUES (?, 'character', ?) ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at, kind = excluded.kind"
      )
      .run(id.trim(), Date.now());
  }
  return result.changes > 0;
}

/** Tombstone-uri de personaje de la un moment dat (propagarea ștergerilor offline). */
export function listDeletedCharacters(sinceMs: number | unknown = 0): LooseRecord[] {
  return getDb()
    .prepare(
      "SELECT id, deleted_at AS deletedAt FROM tombstones WHERE kind = 'character' AND deleted_at > ? ORDER BY deleted_at DESC"
    )
    .all(Math.trunc(Number(sinceMs) || 0));
}

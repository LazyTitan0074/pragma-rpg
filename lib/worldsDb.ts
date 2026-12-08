// Lume persistentă — universul care trăiește peste mai multe campanii.
// Zero dependințe noi, același pragma.db. Un world = container cu bible persistentă
// care se injectează în prompturile de generare/joc și se acumulează din campanii.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

type LooseRecord = Record<string, unknown>;

const DATA_DIR = process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "pragma.db");

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS worlds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      setting TEXT NOT NULL DEFAULT '',
      bible_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_worlds_updated ON worlds(updated_at DESC);
  `);
  return db;
}

export function initWorldsDb(): void {
  getDb();
}

function normalizeWorld(input: LooseRecord) {
  if (!input || typeof input !== "object") throw new Error("World invalid");
  const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : `world_${Date.now()}`;
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim() : "Untitled World";
  const setting = typeof input.setting === "string" ? input.setting : "";
  const bible = input.bible && typeof input.bible === "object" ? input.bible : {};
  const now = Date.now();
  const created = typeof input.createdAt === "number" ? input.createdAt : typeof input.createdAt === "string" ? Date.parse(input.createdAt) || now : now;
  const updated = typeof input.updatedAt === "number" ? input.updatedAt : typeof input.updatedAt === "string" ? Date.parse(input.updatedAt) || now : now;
  return {
    id,
    name,
    setting,
    bible_json: JSON.stringify(bible),
    created_at: created,
    updated_at: updated,
  };
}

export function upsertWorld(input: LooseRecord) {
  const w = normalizeWorld(input);
  const database = getDb();
  // tombstone check
  const grave = database.prepare("SELECT deleted_at FROM tombstones WHERE id = ? AND kind = 'world'").get(w.id) as any;
  if (grave && w.updated_at <= Number(grave.deleted_at)) {
    return { ok: true, applied: false, reason: "recently deleted" };
  }
  if (grave) database.prepare("DELETE FROM tombstones WHERE id = ? AND kind = 'world'").run(w.id);
  const existing = database.prepare("SELECT updated_at FROM worlds WHERE id = ?").get(w.id) as any;
  if (existing && Number(existing.updated_at) > w.updated_at) {
    return { ok: true, applied: false, reason: "versiune mai veche" };
  }
  database.prepare(`
    INSERT INTO worlds (id, name, setting, bible_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, setting=excluded.setting, bible_json=excluded.bible_json, updated_at=excluded.updated_at
  `).run(w.id, w.name, w.setting, w.bible_json, w.created_at, w.updated_at);
  return { ok: true, applied: true };
}

export function listWorlds(): LooseRecord[] {
  const rows = getDb().prepare("SELECT id, name, setting, bible_json, created_at, updated_at FROM worlds ORDER BY updated_at DESC").all() as any[];
  return rows.map((r: any) => ({
    id: r.id,
    name: r.name,
    setting: r.setting,
    bible: (() => { try { return JSON.parse(r.bible_json); } catch { return {}; } })(),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function getWorld(id: unknown): LooseRecord | null {
  if (typeof id !== "string" || !id.trim()) return null;
  const row = getDb().prepare("SELECT * FROM worlds WHERE id = ?").get(id.trim()) as any;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    setting: row.setting,
    bible: (() => { try { return JSON.parse(row.bible_json); } catch { return {}; } })(),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function deleteWorld(id: unknown): boolean {
  if (typeof id !== "string" || !id.trim()) return false;
  const database = getDb();
  const result = database.prepare("DELETE FROM worlds WHERE id = ?").run(id.trim());
  if (result.changes > 0) {
    database.prepare("INSERT INTO tombstones (id, kind, deleted_at) VALUES (?, 'world', ?) ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at, kind=excluded.kind").run(id.trim(), Date.now());
  }
  return result.changes > 0;
}

export function listDeletedWorlds(sinceMs: unknown = 0): LooseRecord[] {
  return getDb().prepare("SELECT id, deleted_at AS deletedAt FROM tombstones WHERE kind='world' AND deleted_at > ? ORDER BY deleted_at DESC").all(Math.trunc(Number(sinceMs) || 0)) as any;
}

// Merge simplu: decizii/fire deschise dedup, npcs dedup după nume, bible secundară câștigă dacă e mai nouă
export function mergeWorldBible(worldBible: any, campaignBible: any): any {
  if (!campaignBible || typeof campaignBible !== "object") return worldBible;
  if (!worldBible || typeof worldBible !== "object") return campaignBible;
  const out: any = { ...worldBible };
  const uniq = (arr: any[]) => [...new Set(arr.filter(Boolean).map((s: any) => String(s).trim()).filter(Boolean))];
  out.decizii = uniq([...(worldBible.decizii || []), ...(campaignBible.decizii || [])]).slice(0, 30);
  out.fire_deschise = uniq([...(worldBible.fire_deschise || []), ...(campaignBible.fire_deschise || [])]).slice(0, 20);
  // npcs dedup după nume lowercase
  const byName = new Map<string, any>();
  for (const n of [...(worldBible.npcs || []), ...(campaignBible.npcs || [])]) {
    const k = String(n?.nume || n?.name || "").toLowerCase().trim();
    if (!k) continue;
    if (!byName.has(k)) byName.set(k, n);
  }
  out.npcs = [...byName.values()].slice(0, 20);
  // promisiuni/obiecte: adaugă doar cele noi cu text/nume diferit
  const hasText = (arr: any[], text: string) => arr.some((x: any) => String(x?.text || x?.nume || "").trim().toLowerCase() === text.trim().toLowerCase());
  out.promisiuni_secrete = [...(worldBible.promisiuni_secrete || [])];
  for (const p of campaignBible.promisiuni_secrete || []) {
    if (!hasText(out.promisiuni_secrete, String(p.text || ""))) out.promisiuni_secrete.push(p);
  }
  out.obiecte = [...(worldBible.obiecte || [])];
  for (const o of campaignBible.obiecte || []) {
    if (!hasText(out.obiecte, String(o.nume || o.name || ""))) out.obiecte.push(o);
  }
  // npcs_secundari: merge după nume, cel din campanie suprascrie
  const secByName = new Map<string, any>();
  for (const s of worldBible.npcs_secundari || []) {
    const k = String(s?.nume || s?.name || "").toLowerCase().trim();
    if (k) secByName.set(k, s);
  }
  for (const s of campaignBible.npcs_secundari || []) {
    const k = String(s?.nume || s?.name || "").toLowerCase().trim();
    if (k) secByName.set(k, s);
  }
  if (secByName.size) out.npcs_secundari = [...secByName.values()].slice(0, 8);
  return out;
}

// Server persistence layer: campaigns live in SQLite,
// so the same story continues regardless of device (phone / PC).
// Uses native node:sqlite — zero new deps.
//
// Conflict strategy: last-write-wins per id, comparing updated_at (epoch ms).
// Single-user private setup, so real conflicts are unlikely;
// comparison only protects against stale writes arriving out of order.

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

type LooseRecord = Record<string, unknown>;

interface CampaignRow extends LooseRecord {
  id: string;
  device_id?: string;
  title?: string;
  setting?: string;
  tone?: string;
  mode?: string;
  variant?: string;
  length?: string;
  used_model?: string;
  character_json?: string;
  campaign_json?: string;
  game_messages?: string;
  story_summary?: string;
  npc_mode?: number;
  protagonist_json?: string;
  story_bible?: string;
  story_chapters?: string;
  chronicle_json?: string;
  msg_count?: number;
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
    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL DEFAULT 'necunoscut',
      title TEXT NOT NULL,
      setting TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT '',
      variant TEXT NOT NULL DEFAULT '',
      length TEXT NOT NULL DEFAULT '',
      used_model TEXT NOT NULL DEFAULT '',
      character_json TEXT NOT NULL DEFAULT '{}',
      campaign_json TEXT NOT NULL DEFAULT '{}',
      game_messages TEXT NOT NULL DEFAULT '[]',
      story_summary TEXT NOT NULL DEFAULT '',
      msg_count INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_campaigns_updated ON campaigns(updated_at DESC);
    CREATE TABLE IF NOT EXISTS tombstones (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      deleted_at INTEGER NOT NULL
    );
  `);
  migrateSchema(db);
  return db;
}

// Explicit call at boot — makes migration visible in logs, not just on first GET
export function initSavesDb(): void {
  getDb();
}

// Incremental migrations (SQLite has no ADD COLUMN IF NOT EXISTS): new columns
// for NPC mode are politely added over existing databases.
function migrateSchema(database: DatabaseSync): void {
  const columns = new Set(
    (
      database.prepare("PRAGMA table_info(campaigns)").all() as Array<
        LooseRecord & { name?: string }
      >
    ).map((c) => c.name)
  );
  if (!columns.has("npc_mode")) {
    database.exec(
      "ALTER TABLE campaigns ADD COLUMN npc_mode INTEGER NOT NULL DEFAULT 0"
    );
  }
  if (!columns.has("protagonist_json")) {
    database.exec(
      "ALTER TABLE campaigns ADD COLUMN protagonist_json TEXT NOT NULL DEFAULT '{}'"
    );
  }
  if (!columns.has("story_bible")) {
    database.exec(
      "ALTER TABLE campaigns ADD COLUMN story_bible TEXT NOT NULL DEFAULT '{}'"
    );
  }
  // P4: frozen chapters — immutable narrative on marathon sessions.
  if (!columns.has("story_chapters")) {
    database.exec(
      "ALTER TABLE campaigns ADD COLUMN story_chapters TEXT NOT NULL DEFAULT '[]'"
    );
  }
  // Chronicle: text + transcript hash, so panel shows saved version instantly
  // without regeneration. Single JSON.
  if (!columns.has("chronicle_json")) {
    database.exec(
      "ALTER TABLE campaigns ADD COLUMN chronicle_json TEXT NOT NULL DEFAULT '{}'"
    );
  }
}

interface NormalizedRecord {
  id: string;
  device_id: string;
  title: string;
  setting: string;
  tone: string;
  mode: string;
  variant: string;
  length: string;
  used_model: string;
  character_json: string;
  campaign_json: string;
  game_messages: string;
  story_summary: string;
  protagonist_json: string;
  story_bible: string;
  story_chapters: string;
  chronicle_json: string;
}
interface NormalizedCampaign extends NormalizedRecord {
  npc_mode: number;
  msg_count: number;
  story_bible: string;
  story_chapters: string;
  updated_at: number;
}

function normalizeRecord(input: LooseRecord): NormalizedCampaign & { id: string; updated_at: number } {
  if (!input || typeof input !== "object") {
    throw new Error("Record invalid: expected a campaign object.");
  }
  const id =
    typeof input.id === "string" && input.id.trim() ? input.id.trim() : null;
  if (!id) throw new Error("Record invalid: missing id.");

  // Accepts epoch ms (number) or ISO string from client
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
  const json = (v: unknown, fallback: unknown): string => {
    try {
      return JSON.stringify(v ?? fallback);
    } catch {
      return JSON.stringify(fallback);
    }
  };
  const messages = Array.isArray(input.gameMessages)
    ? input.gameMessages
    : [];

  return {
    id,
    device_id: str(input.deviceId, "necunoscut"),
    title: str(input.title, "Untitled Campaign"),
    setting: str(input.setting),
    tone: str(input.tone),
    mode: str(input.mode),
    variant: str(input.variant),
    length: str(input.length),
    used_model: str(input.usedModel),
    character_json: json(input.character, {}),
    campaign_json: json(input.campaign, {}),
    game_messages: json(messages, []),
    msg_count: messages.length,
    story_summary: str(input.storySummary, ""),
    npc_mode: input.npcMode ? 1 : 0,
    protagonist_json: json(input.protagonist, {}),
    story_bible: json(input.storyBible, {}),
    story_chapters: json(input.storyChapters, []),
    chronicle_json: json(input.chronicle, {}),
    updated_at: Math.trunc(num(input.updatedAt)),
  } as unknown as NormalizedCampaign & { id: string; updated_at: number };
}

function rowToFullRecord(row: CampaignRow): LooseRecord {
  const parse = (text: string | undefined, fallback: unknown): unknown => {
    try {
      return JSON.parse(text ?? "");
    } catch {
      return fallback;
    }
  };
  return {
    id: row.id,
    deviceId: row.device_id,
    title: row.title,
    setting: row.setting,
    tone: row.tone,
    mode: row.mode,
    variant: row.variant,
    length: row.length,
    usedModel: row.used_model,
    character: parse(row.character_json, {}),
    campaign: parse(row.campaign_json, {}),
    gameMessages: parse(row.game_messages, []),
    storySummary: row.story_summary,
    npcMode: Boolean(row.npc_mode),
    protagonist: parse(row.protagonist_json || "{}", {}),
    storyBible: parse(row.story_bible || "{}", {}),
    storyChapters: parse(row.story_chapters || "[]", []),
    chronicle: parse(row.chronicle_json || "{}", {}),
    updatedAt: row.updated_at,
  };
}

/**
 * Insert or update a campaign. Writes only if record is newer
 * than existing (last-write-wins by updated_at) and if not blocked
 * by a newer tombstone (delete propagated from another device).
 */
export function upsertCampaign(record: LooseRecord): UpsertResult {
  const r = normalizeRecord(record);
  const database = getDb();

  // Anti-resurrection guard: id was deleted on another device more recently than
  // this write timestamp -> politely reject. An edit NEWER than
  // deletion is considered intentional re-creation -> we release the tombstone.
  const grave = database
    .prepare(
      "SELECT deleted_at FROM tombstones WHERE id = ? AND kind = 'campaign'"
    )
    .get(r.id) as CampaignRow | undefined;
  if (grave) {
    if (r.updated_at <= Number(grave.deleted_at)) {
      return {
        ok: true,
        applied: false,
        reason: "recently deleted on another device (tombstone)",
      };
    }
    database
      .prepare("DELETE FROM tombstones WHERE id = ? AND kind = 'campaign'")
      .run(r.id);
  }

  const existing = database
    .prepare("SELECT updated_at FROM campaigns WHERE id = ?")
    .get(r.id) as CampaignRow | undefined;

  // At EQUAL timestamp we apply the received write (tie-break on latest arrival):
  // makes retries idempotent and allows multiple saves in the same millisecond.
  if (existing && Number(existing.updated_at) > r.updated_at) {
    return {
      ok: true,
      applied: false,
      reason: "older version than existing",
    };
  }

  database
    .prepare(
      `INSERT INTO campaigns
        (id, device_id, title, setting, tone, mode, variant, length, used_model,
         character_json, campaign_json, game_messages, story_summary,
         npc_mode, protagonist_json, story_bible, story_chapters, chronicle_json, msg_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         device_id = excluded.device_id,
         title = excluded.title,
         setting = excluded.setting,
         tone = excluded.tone,
         mode = excluded.mode,
         variant = excluded.variant,
         length = excluded.length,
         used_model = excluded.used_model,
         character_json = excluded.character_json,
         campaign_json = excluded.campaign_json,
         game_messages = excluded.game_messages,
         story_summary = excluded.story_summary,
         npc_mode = excluded.npc_mode,
         protagonist_json = excluded.protagonist_json,
          story_bible = excluded.story_bible,
          story_chapters = excluded.story_chapters,
          chronicle_json = excluded.chronicle_json,
          msg_count = excluded.msg_count,
         updated_at = excluded.updated_at`
    )
    .run(
      r.id,
      r.device_id,
      r.title,
      r.setting,
      r.tone,
      r.mode,
      r.variant,
      r.length,
      r.used_model,
      r.character_json,
      r.campaign_json,
      r.game_messages,
      r.story_summary,
      r.npc_mode,
      r.protagonist_json,
      r.story_bible,
      r.story_chapters,
      r.chronicle_json,
      r.msg_count,
      r.updated_at
    );
  return { ok: true, applied: true };
}

/** Light list (metadata only) for campaign manager, most recent first. */
export function listCampaigns(): LooseRecord[] {
  const rows = getDb()
    .prepare(
      `SELECT id, device_id, title, setting, tone, mode, variant, length,
              used_model, story_summary, msg_count, updated_at
       FROM campaigns ORDER BY updated_at DESC`
    )
    .all() as CampaignRow[];
  return rows.map((row) => ({
    id: row.id,
    deviceId: row.device_id,
    title: row.title,
    setting: row.setting,
    tone: row.tone,
    mode: row.mode,
    variant: row.variant,
    length: row.length,
    usedModel: row.used_model,
    hasSummary: Boolean(row.story_summary),
    messageCount: row.msg_count,
    updatedAt: row.updated_at,
  }));
}

/** Full record by id, or null if not found. */
export function getCampaign(id: unknown): LooseRecord | null {
  if (typeof id !== "string" || !id.trim()) return null;
  const row = getDb()
    .prepare("SELECT * FROM campaigns WHERE id = ?")
    .get(id.trim()) as CampaignRow | undefined;
  return row ? rowToFullRecord(row) : null;
}

/** Delete by id and leave a tombstone, so sync does not resurrect from other devices.
 * true if existed and was deleted. */
export function deleteCampaign(id: unknown): boolean {
  if (typeof id !== "string" || !id.trim()) return false;
  const database = getDb();
  const result = database
    .prepare("DELETE FROM campaigns WHERE id = ?")
    .run(id.trim());
  if (result.changes > 0) {
    database
      .prepare(
        "INSERT INTO tombstones (id, kind, deleted_at) VALUES (?, 'campaign', ?) ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at, kind = excluded.kind"
      )
      .run(id.trim(), Date.now());
  }
  return result.changes > 0;
}

/** Campaign tombstones from a given time (for offline delete propagation). */
export function listDeletedCampaigns(sinceMs: number | unknown = 0): LooseRecord[] {
  return getDb()
    .prepare(
      "SELECT id, deleted_at AS deletedAt FROM tombstones WHERE kind = 'campaign' AND deleted_at > ? ORDER BY deleted_at DESC"
    )
    .all(Math.trunc(Number(sinceMs) || 0));
}

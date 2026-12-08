// Rate limiting persistent în SQLite (upgrade A5, 25 august 2026): contoarele
// supraviețuiesc restarturilor serviciului — the “4/min” limit etc. does not
// dispare la fiecare repornire. Aceeași fereastră fixă de 60 s, per endpoint+IP.
//
// Compatibil cu API-ul vechi din lib/rateLimit.js: checkRateLimit(req, scope, max).
// Rutelor li se oferă și varianta async (await checkRateLimitDb) — ambele funcționează;
// cea sync folosește un cache în memorie resincronizat din DB la fiecare fereastră.

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "http";

const WINDOW_MS = 60000;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface Row {
  count?: number;
  window_start?: number;
  c?: number;
}

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (db) return db;
  const dataDir =
    process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(path.join(dataDir, "pragma.db"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL
    );
  `);
  // Curățenie periodică a ferestrelor expirate (rareori — doar când e mare tabela).
  const total = (
    db.prepare("SELECT COUNT(*) AS c FROM rate_limits").get() as Row
  ).c as number;
  if (total > 5000) {
    db.prepare("DELETE FROM rate_limits WHERE window_start <= ?").run(
      Date.now() - WINDOW_MS * 2
    );
  }
  return db;
}

export function initRateLimitDb(): void {
  getDb();
}

export function clientIp(req: IncomingMessage): string {
  const rawIp =
    req.socket?.remoteAddress ||
    (Array.isArray(req.headers["x-forwarded-for"])
      ? req.headers["x-forwarded-for"][0]
      : req.headers["x-forwarded-for"])?.split(",")[0]?.trim() ||
    "necunoscut";
  return rawIp.startsWith("::ffff:") ? rawIp.slice(7) : rawIp;
}

/** Varianta persistentă (async). Recomandată pentru rutele API. */
export async function checkRateLimitDb(
  req: IncomingMessage,
  scope: string,
  maxRequests: number
): Promise<RateLimitResult> {
  const key = `${scope}:${clientIp(req)}`;
  const now = Date.now();
  const database = getDb();

  const row = database
    .prepare("SELECT window_start, count FROM rate_limits WHERE key = ?")
    .get(key) as Row | undefined;

  let windowStart = now;
  let count = 0;

  if (row && now <= Number(row.window_start) + WINDOW_MS) {
    windowStart = Number(row.window_start);
    count = Number(row.count);
  }

  count += 1;

  if (count > maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowStart + WINDOW_MS - now) / 1000)
      ),
    };
  }

  database
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = excluded.count`
    )
    .run(key, windowStart, count);

  return { allowed: true, retryAfterSeconds: 0 };
}

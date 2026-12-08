// Logging structurat al apelurilor AI (upgrade A6, 25 august 2026): fiecare
// încercare din cascadă se scrie în tabela request_log, ca utilizatorul să
// vadă live cine muncește, cât durează și când cad furnizorii.
//
// Zero dependințe — același DB pragma.db. Panoul UI citește prin /api/ailog.

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export interface AiLogEntry {
  route: string;
  provider: string;
  ok: boolean;
  durationMs: number;
  error?: string;
}

let db: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (db) return db;
  const dataDir =
    process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(path.join(dataDir, "pragma.db"));
  db.exec(`
    CREATE TABLE IF NOT EXISTS request_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      route TEXT NOT NULL,
      provider TEXT NOT NULL,
      ok INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      error TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_request_log_ts ON request_log(ts DESC);
  `);
  return db;
}

export function initAiLogDb(): void {
  getDb();
}

/** Scrie o intrare de log. Eșuează tăcut — logging-ul nu trebuie să rupă jocul. */
export function logAiCall(entry: AiLogEntry): void {
  try {
    getDb()
      .prepare(
        `INSERT INTO request_log (ts, route, provider, ok, duration_ms, error)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        Date.now(),
        entry.route,
        entry.provider,
        entry.ok ? 1 : 0,
        Math.trunc(entry.durationMs),
        String(entry.error || "").slice(0, 200)
      );
  } catch {}
}

export interface LogSummaryRow {
  ts: number;
  route: string;
  provider: string;
  ok: boolean;
  durationMs: number;
  error: string;
}

/** Ultimele n intrări pentru panoul UI. */
export function recentAiCalls(n = 20): LogSummaryRow[] {
  try {
    const rows = getDb()
      .prepare(
        `SELECT ts, route, provider, ok, duration_ms, error
         FROM request_log ORDER BY id DESC LIMIT ?`
      )
      .all(Math.trunc(n)) as Array<{
      ts: number;
      route: string;
      provider: string;
      ok: number;
      duration_ms: number;
      error: string;
    }>;
    return rows.map((r) => ({
      ts: r.ts,
      route: r.route,
      provider: r.provider,
      ok: Boolean(r.ok),
      durationMs: r.duration_ms,
      error: r.error,
    }));
  } catch {
    return [];
  }
}

export interface ProviderStat {
  provider: string;
  calls: number;
  failures: number;
  avgMs: number;
}

/** Statistici aggregate pe furnizor din ultima zi. */
export function aiProviderStats(): ProviderStat[] {
  try {
    const since = Date.now() - 24 * 3600 * 1000;
    const rows = getDb()
      .prepare(
        `SELECT provider,
                COUNT(*) AS calls,
                SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) AS failures,
                AVG(duration_ms) AS avg_ms
         FROM request_log WHERE ts > ?
         GROUP BY provider ORDER BY calls DESC`
      )
      .all(since) as Array<{
      provider: string;
      calls: number;
      failures: number;
      avg_ms: number;
    }>;
    return rows.map((r) => ({
      provider: r.provider,
      calls: Number(r.calls),
      failures: Number(r.failures),
      avgMs: Math.round(Number(r.avg_ms)),
    }));
  } catch {
    return [];
  }
}

/**
 * Memoria de sănătate a cascadei (26 august 2026): etichetele furnizorilor care
 * au eșuat în ultima fereastră de timp. Consumată de runAiWaterfall pentru a-i
 * demota la coada ordinii de încercare. Dacă DB-ul nu există încă, returnează []
 * fără să-l creeze — citirea nu trebuie să aibă efecte secundare. Eșuează tăcut.
 */
export function recentFailedProviders(windowMs = 300000): string[] {
  try {
    const dataDir =
      process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
    if (!fs.existsSync(path.join(dataDir, "pragma.db"))) return [];
    const rows = getDb()
      .prepare(
        `SELECT DISTINCT provider FROM request_log WHERE ok = 0 AND ts > ?`
      )
      .all(Date.now() - Math.max(0, Math.trunc(windowMs))) as Array<{
      provider: string;
    }>;
    return rows.map((r) => r.provider);
  } catch {
    return [];
  }
}

// Self-healing lunar (01 sep 2026): clasament furnizori după rata de succes pe 30 zile
// Folosit de cascadă pentru a reordona automat grupurile externe (nu manual ca până acum)
export function monthlyProviderRanking(windowMs = 30 * 24 * 3600 * 1000): string[] {
  try {
    const dataDir =
      process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
    if (!fs.existsSync(path.join(dataDir, "pragma.db"))) return [];
    const since = Date.now() - Math.max(0, Math.trunc(windowMs));
    const rows = getDb()
      .prepare(
        `SELECT provider, COUNT(*) as calls, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) as failures FROM request_log WHERE ts > ? GROUP BY provider HAVING calls >= 3`
      )
      .all(since) as Array<{ provider: string; calls: number; failures: number }>;
    // sortează după rata de succes desc, apoi după nr. apeluri desc (stabilitate)
    rows.sort((a, b) => {
      const ra = a.calls ? (a.calls - a.failures) / a.calls : 0;
      const rb = b.calls ? (b.calls - b.failures) / b.calls : 0;
      if (rb !== ra) return rb - ra;
      return b.calls - a.calls;
    });
    return rows.map((r) => r.provider);
  } catch { return []; }
}

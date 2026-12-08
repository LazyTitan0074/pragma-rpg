// Stats operaționale pentru dashboard (01 sep 2026)
// Colectează DB counts + AI stats + sistem (RAM/uptime) + SD status

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

const DATA_DIR = process.env.PRAGMA_DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "pragma.db");

function safeCount(table: string): number {
  try {
    if (!fs.existsSync(DB_PATH)) return 0;
    const db = new DatabaseSync(DB_PATH);
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get() as any;
    db.close();
    return Number(row?.c || 0);
  } catch { return 0; }
}

export function getDbStats() {
  return {
    campaigns: safeCount("campaigns"),
    characters: safeCount("characters"),
    worlds: safeCount("worlds"),
    rateLimits: safeCount("rate_limits"),
    requestLog: safeCount("request_log"),
    tombstones: safeCount("tombstones"),
    dbSizeKb: (() => { try { return Math.round(fs.statSync(DB_PATH).size / 1024); } catch { return 0; } })(),
  };
}

export function getSystemStats() {
  const mem = process.memoryUsage();
  return {
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    platform: os.platform() + " " + os.arch(),
    totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
    freeMemMb: Math.round(os.freemem() / 1024 / 1024),
    rssMb: Math.round(mem.rss / 1024 / 1024),
    heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
    loadAvg: os.loadavg(),
    cpuCount: os.cpus().length,
  };
}

export function getSdStatus() {
  const url = String(process.env.SD_API_URL || "").trim();
  const model = String(process.env.SD_MODEL || "").trim();
  const modelAdult = String(process.env.SD_MODEL_ADULT || "").trim();
  return { url: url || null, model: model || null, modelAdult: modelAdult || null, configured: Boolean(url) };
}

export function getHealingRanking(): string[] {
  try {
    const { monthlyProviderRanking } = require("./aiLog");
    return monthlyProviderRanking();
  } catch { return []; }
}

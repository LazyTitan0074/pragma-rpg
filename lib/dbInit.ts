// Init explicit la boot (01 sep 2026) — migrările leneșe devin vizibile
// Înainte: tabelele se creau la primul GET /api/* (lazy). Acum: la pornirea serverului,
// toate tabelele + coloanele noi (npc_mode etc.) se verifică o singură dată, cu log.

import { initSavesDb } from "./savesDb";
import { initCharactersDb } from "./charactersDb";
import { initWorldsDb } from "./worldsDb";
import { initRateLimitDb } from "./rateLimitDb";
import { initAiLogDb } from "./aiLog";

export function initAllDb(): void {
  try {
    initSavesDb();
    initCharactersDb();
    initWorldsDb();
    initRateLimitDb();
    initAiLogDb();
    console.log("[DB] initAllDb: toate tabelele verificate (campaigns/characters/worlds/rate_limits/request_log + tombstones)");
  } catch (e) {
    console.error("[DB] initAllDb failed:", (e as Error).message);
  }
}

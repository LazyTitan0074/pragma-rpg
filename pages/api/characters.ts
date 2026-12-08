// API pentru biblioteca de personaje partajată pe server (23 august 2026).
// GET            /api/characters        → lista completă (fișele sunt mici)
// GET  ?id=...                          → un personaj
// POST           /api/characters        → upsert { record } (last-write-wins)
// DELETE ?id=...                          → șterge
//
// Like /api/saves: private-network perimeter, protection = rate-limit + validation.

import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { upsertCharacter, listCharacters, getCharacter, deleteCharacter, listDeletedCharacters } from "../../lib/charactersDb";

const RATE_LIMIT_PER_MINUTE = 60;

export default async function handler(req: any, res: any) {
  const rl = await checkRateLimitDb(req, "characters", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Too many character library operations. Try again in ${rl.retryAfterSeconds} seconds.`,
    });
  }

  try {
    switch (req.method) {
      case "GET": {
        const id = req.query.id;
        if (id) {
          const full = getCharacter(String(id));
          if (!full) return res.status(404).json({ error: "Character not found." });
          return res.status(200).json({ record: full });
        }
        // Tombstone-uri din ultima săptămână pentru propagarea ștergerilor offline.
        const tombstones = listDeletedCharacters(Date.now() - 7 * 24 * 3600 * 1000);
        return res.status(200).json({ characters: listCharacters(), tombstones });
      }

      case "POST": {
        const { record } = req.body || {};
        if (!record || typeof record !== "object") {
          return res.status(400).json({ error: "Missing \"record\" object with the character sheet." });
        }
        if (!record.character || typeof record.character !== "object" || !String(record.character.name || "").trim()) {
          return res.status(400).json({ error: "Character sheet is invalid (missing character.name)." });
        }
        const result = upsertCharacter(record);
        return res.status(200).json(result);
      }

      case "DELETE": {
        const id = req.query.id;
        if (!id) return res.status(400).json({ error: "Missing character id." });
        const deleted = deleteCharacter(String(id));
        if (!deleted) return res.status(404).json({ error: "Character not found." });
        return res.status(200).json({ ok: true });
      }

      default:
        res.setHeader("Allow", ["GET", "POST", "DELETE"]);
        return res.status(405).json({ error: "Method not allowed" });
    }
  } catch (e) {
    console.error("[Personaje] Eroare:", (e as Error).message);
    return res.status(500).json({ error: `Eroare la biblioteca de personaje: ${(e as Error).message}` });
  }
}
// API lumi persistente — universul care adună fapte peste mai multe campanii.
// GET /api/worlds -> {worlds, tombstones} | GET ?id= -> {world}
// POST {world} -> upsert | DELETE ?id= -> șterge
import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { upsertWorld, listWorlds, getWorld, deleteWorld, listDeletedWorlds } from "../../lib/worldsDb";

const RATE_LIMIT_PER_MINUTE = 60;

export default async function handler(req: any, res: any) {
  const rl = await checkRateLimitDb(req, "worlds", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({ error: `Too many world operations. Try again in ${rl.retryAfterSeconds}s.` });
  }
  try {
    switch (req.method) {
      case "GET": {
        const id = req.query.id;
        if (id) {
          const w = getWorld(String(id));
          if (!w) return res.status(404).json({ error: "World not found." });
          return res.status(200).json({ world: w });
        }
        const tombstones = listDeletedWorlds(Date.now() - 7 * 24 * 3600 * 1000);
        return res.status(200).json({ worlds: listWorlds(), tombstones });
      }
      case "POST": {
        const { world } = req.body || {};
        const input = world || req.body;
        if (!input || typeof input !== "object") return res.status(400).json({ error: "Missing world object." });
        const result = upsertWorld(input);
        return res.status(200).json(result);
      }
      case "DELETE": {
        const id = req.query.id;
        if (!id) return res.status(400).json({ error: "Missing world id." });
        const deleted = deleteWorld(String(id));
        if (!deleted) return res.status(404).json({ error: "World not found." });
        return res.status(200).json({ ok: true });
      }
      default:
        res.setHeader("Allow", ["GET", "POST", "DELETE"]);
        return res.status(405).json({ error: "Method not allowed" });
    }
  } catch (e) {
    console.error("[Worlds] Eroare:", (e as Error).message);
    return res.status(500).json({ error: `Eroare la lumi: ${(e as Error).message}` });
  }
}

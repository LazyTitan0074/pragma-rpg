// Dashboard operațional (01 sep 2026) — stats DB + AI + sistem + SD
// Rate-limit 30/min, private-network use like the other routes.

import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { recentAiCalls, aiProviderStats } from "../../lib/aiLog";
import { getDbStats, getSystemStats, getSdStatus, getHealingRanking } from "../../lib/opsStats";

const RATE_LIMIT_PER_MINUTE = 30;

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const rl = await checkRateLimitDb(req, "ops", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) return res.status(429).json({ error: `Too many requests. Try again in ${rl.retryAfterSeconds}s.`, retryAfterSeconds: rl.retryAfterSeconds });
  try {
    const db = getDbStats();
    const system = getSystemStats();
    const sd = getSdStatus();
    const healing = getHealingRanking();
    const recent = recentAiCalls(20);
    const stats = aiProviderStats();
    return res.status(200).json({ db, system, sd, healing, ai: { recent, stats }, ts: Date.now() });
  } catch (e) {
    return res.status(500).json({ error: (e as Error).message });
  }
}

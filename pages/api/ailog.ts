// Panoul de sănătate AI (upgrade A6): ultimele apeluri + statistici pe furnizor.
// Rate-limit 30/min — e o rută de citire, dar păstrăm tiparul.

import { checkRateLimitDb } from "../../lib/rateLimitDb";
import { recentAiCalls, aiProviderStats } from "../../lib/aiLog";

export const RATE_LIMIT_PER_MINUTE = 30;

export default async function handler(req: any, res: any) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed." });
  }
  const rl = await checkRateLimitDb(req, "ailog", RATE_LIMIT_PER_MINUTE);
  if (!rl.allowed) {
    return res.status(429).json({
      error: "Too many requests. Try again in a few seconds.",
      retryAfterSeconds: rl.retryAfterSeconds,
    });
  }
  return res.status(200).json({
    recent: recentAiCalls(20),
    stats: aiProviderStats(),
  });
}
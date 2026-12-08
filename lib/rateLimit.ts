// Rate limiting simplu în memorie, fereastră fixă de 60 de secunde, per endpoint + IP.
// Limitare onestă: contoarele trăiesc doar în procesul curent — se resetează la
// repornirea serverului și nu se sincronizează între instanțe. Suficient pentru
// uz personal pe o singură mașină.

import type { IncomingMessage } from "http";

const WINDOW_MS = 60000;

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkRateLimit(
  req: IncomingMessage,
  scope: string,
  maxRequests: number
): RateLimitResult {
  // Prioritate pe adresa socket-ului: în acest deployment nu există reverse
  // proxy, iar x-forwarded-for este trimis de client și poate fi falsificat
  // pentru a ocoli limitarea. XFF rămâne doar ca rezervă documentativă.
  const rawIp =
    req.socket?.remoteAddress ||
    (Array.isArray(req.headers["x-forwarded-for"])
      ? req.headers["x-forwarded-for"][0]
      : req.headers["x-forwarded-for"])?.split(",")[0]?.trim() ||
    "necunoscut";
  const ip = rawIp.startsWith("::ffff:") ? rawIp.slice(7) : rawIp;

  const key = `${scope}:${ip}`;
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  bucket.count += 1;

  if (buckets.size > 1000) {
    for (const [k, b] of buckets) {
      if (now > b.resetAt) buckets.delete(k);
    }
  }

  if (bucket.count > maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

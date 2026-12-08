// Client fetch cu retry politicos pe 429 (rate-limit): citește retryAfterSeconds
// din răspuns, așteaptă cu backoff și reîncearcă, în loc să arate eroare brută.
// Pur testabil: fetch și sleep sunt injectabile (23 august 2026).

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface PostJsonRetryOptions {
  retries?: number;
  onWait?: (seconds: number, attempt: number) => void;
  sleepFn?: (ms: number) => Promise<void>;
  fetchFn?: typeof fetch;
}

export interface PostJsonRetryResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
  networkError?: boolean;
}

export async function postJsonRetry(
  url: string,
  body: unknown,
  opts: PostJsonRetryOptions = {}
): Promise<PostJsonRetryResult> {
  const { retries = 2, onWait, sleepFn = sleep, fetchFn = fetch } = opts;
  let lastStatus = 0;
  let lastData: Record<string, unknown> | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (e) {
      // eroare de rețea: nu facem retry aici (rutele au propriile timeout-uri
      // și cascada server-side); o lăsăm să urmeze calea clasică de eroare.
      const message = e instanceof Error ? e.message : String(e);
      return { ok: false, status: 0, data: { error: message }, networkError: true };
    }

    let data: Record<string, unknown> | null = null;
    try {
      data = await res.json();
    } catch {}

    if (res.status !== 429 || attempt === retries) {
      return { ok: res.ok, status: res.status, data };
    }

    const waitSeconds = Math.min(
      Math.max(Number(data?.retryAfterSeconds) || 10, 5),
      60
    );
    lastStatus = res.status;
    lastData = data;
    try {
      onWait?.(waitSeconds, attempt + 1);
    } catch {}
    await sleepFn(waitSeconds * 1000);
  }

  return { ok: false, status: lastStatus, data: lastData };
}

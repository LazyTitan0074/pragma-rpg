// Next.js instrumentation hook — rulează o singură dată la boot-ul serverului (01 sep 2026)
// Face migrările DB explicite, nu leneșe la primul GET.

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initAllDb } = await import("./lib/dbInit");
    initAllDb();
  }
}

// Helpers extrași din CampaignGenerator.tsx:1 pentru reducerea monolitului (27 aug, PWA+NPC)
// Funcții pure sau cu side-effects izolate, fără dependențe de stare React directă.

export function shortModel(provider: string | null): string {
  if (!provider) return "";
  // "groq/openai/gpt-oss-120b" -> "gpt-oss-120b (Groq)"; "gemini-3.5-flash" -> "3.5-flash"
  if (provider.includes("/")) {
    const parts = provider.split("/");
    const model = parts[parts.length - 1];
    const vendor = parts[0];
    return `${model} (${vendor})`;
  }
  return provider.replace("gemini-", "").replace("openai/", "");
}

const DEVICE_ID_KEY = "pragma_device_id";
export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `dev_${crypto.randomUUID ? crypto.randomUUID() : Date.now()}_${Math.floor(Math.random() * 1e6)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return "dev_necunoscut";
  }
}

export async function syncSaveToServer(record: any): Promise<boolean> {
  try {
    const res = await fetch("/api/saves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record }),
    });
    if (!res.ok) console.warn("Server sync failed (status", res.status + ")");
    return res.ok;
  } catch (e) {
    console.warn("Save server unavailable — only local saves remain:", (e as Error).message);
    return false;
  }
}

export function recordFromSheet(sheet: any): any {
  return {
    id: sheet.id || `char_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    deviceId: getDeviceId(),
    character: sheet,
    updatedAt: sheet.updatedAt || new Date().toISOString(),
  };
}

export async function pushCharacterToServer(sheet: any): Promise<boolean> {
  try {
    const res = await fetch("/api/characters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ record: { ...recordFromSheet(sheet), character: sheet } }),
    });
    if (res.ok) return true;
    console.warn("Personajul nu s-a putut urca pe server:", res.status);
    return false;
  } catch (e) {
    console.warn("Personajul nu s-a putut urca pe server:", e);
    return false;
  }
}

export function deleteCharacterOnServer(id: any): void {
  if (!id) return;
  fetch(`/api/characters?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch((e) =>
    console.warn("Server-side deletion failed:", e)
  );
}

import React, { useState, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";
import { postJsonRetry } from "../lib/clientFetch";

// AI portraits: panel that generates a painted portrait for
// the active sheet via /api/generate-image. Fallback: initial medallion (SVG
// local). Portrait is session-only + download button — does NOT persist
// (localStorage would saturate quota with base64; documented decision).

function Medallion({ name, size }: { name: string; size: number }) {
  const t = useContext(ThemeContext);
  const initial = String(name || "?").trim().charAt(0).toUpperCase() || "?";
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Medalion ${initial}`}>
      <defs>
        <radialGradient id="medallionBg" cx="50%" cy="40%" r="75%">
          <stop offset="0%" stopColor={t.borderSoft} />
          <stop offset="100%" stopColor={t.bg} />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="56" fill="url(#medallionBg)" stroke={t.gold} strokeWidth="3" />
      <circle cx="60" cy="60" r="48" fill="none" stroke={t.gold} strokeWidth="1" opacity="0.6" />
      <text x="60" y="76" textAnchor="middle" fontSize="52" fontFamily="'Cormorant Garamond', serif" fill={t.textMid}>
        {initial}
      </text>
    </svg>
  );
}

export default function PortraitPanel({
  character,
  npcs,
  maturity,
  onClose,
}: {
  character: Record<string, unknown>;
  npcs?: Array<Record<string, unknown>>;
  maturity?: unknown;
  onClose: () => void;
}) {
  const t = useContext(ThemeContext);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState("");
  const [allowAdult, setAllowAdult] = useState(
    ["18", "21"].includes(String(maturity))
  );
  const name = String(character?.name || "").trim() || "Personaj";
  // NPC gallery state (01 sep): map nume → {url, loading, error, model}
  const [npcImages, setNpcImages] = useState<Record<string, { url: string | null; loading: boolean; error: string; model: string }>>({});

  async function generate() {
    setError("");
    setLoading(true);
    try {
      const result = await postJsonRetry(
        "/api/generate-image",
        { character, allowAdult },
        { retries: 1, onWait: (s) => setError(`⏳ Rate limit hit — retrying in ${s}s…`) }
      );
      const data: any = result.data;
      if (!result.ok || !data) throw new Error(data?.error || `Eroare server (${result.status})`);
      setImageDataUrl(data.imageDataUrl);
      setModel(data.model || "");
    } catch (e) {
      setError((e as Error).message || "Eroare la generarea portretului.");
    } finally {
      setLoading(false);
    }
  }

  function downloadPng() {
    if (!imageDataUrl) return;
    const a = document.createElement("a");
    a.href = imageDataUrl;
    a.download = `${name.replace(/[^\w\- ]+/g, "").trim() || "portret"}-portret.png`;
    a.click();
  }

  async function generateNpc(npc: Record<string, unknown>) {
    const key = String(npc.name || npc["nume"] || "npc");
    setNpcImages((prev) => ({ ...prev, [key]: { url: null, loading: true, error: "", model: "" } }));
    try {
      const result = await postJsonRetry(
        "/api/generate-image",
        { character: npc, allowAdult },
        { retries: 1, onWait: (s) => setNpcImages((prev) => ({ ...prev, [key]: { ...prev[key], error: `⏳ ${s}s…` } })) }
      );
      const data: any = result.data;
      if (!result.ok || !data) throw new Error(data?.error || `Eroare server (${result.status})`);
      setNpcImages((prev) => ({ ...prev, [key]: { url: data.imageDataUrl, loading: false, error: "", model: data.model || "" } }));
    } catch (e) {
      setNpcImages((prev) => ({ ...prev, [key]: { url: null, loading: false, error: (e as Error).message || "Eroare", model: "" } }));
    }
  }

  function downloadNpcPng(npc: Record<string, unknown>, url: string) {
    const n = String(npc.name || npc["nume"] || "npc").replace(/[^\w\- ]+/g, "").trim() || "portret";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${n}-portret.png`;
    a.click();
  }

  return (
    <div style={{ background: t.panel, border: `1px solid ${t.gold}`, borderRadius: 6, padding: "20px 22px", marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, margin: "0 0 4px", color: t.textBright }}>
            🎨 PORTRET AI — {name}
          </h3>
          <p style={{ fontSize: 13, color: t.textMuted, margin: "0" }}>
            Portrait painted from the active sheet. Not auto-saved — download it if you like it.
          </p>
        </div>
        <button onClick={onClose} className="laramono" title="Close panel"
          style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "6px 10px", fontSize: 11 }}>
          ✕ CLOSE
        </button>
      </div>

      <div style={{ marginTop: 16, display: "flex", gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
        {/* MEDALION / PORTRET */}
        <div style={{
          flexShrink: 0,
          border: `1px solid ${t.borderSoft}`,
          borderRadius: 8,
          overflow: "hidden",
          background: t.detailsBg,
          minHeight: 180,
          minWidth: 180,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}>
          {imageDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageDataUrl} alt={`Portret generat pentru ${name}`} style={{ width: 240, height: 240, objectFit: "cover", display: "block" }} />
          ) : (
            <Medallion name={name} size={180} />
          )}
        </div>

        {/* ACTIONS */}
        <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
          {!imageDataUrl && (
            <p style={{ fontSize: 13, color: t.textDim, margin: 0 }}>
              The initial medallion is the fallback until image models succeed.
              Generation takes up to a minute.
            </p>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button onClick={generate} disabled={loading} className="laramono"
              style={{ background: loading ? t.border : "#8a6d3b", color: "#fff", border: `1px solid ${t.gold}`, padding: "8px 16px", fontSize: 11, letterSpacing: "0.08em", cursor: loading ? "wait" : "pointer" }}>
              {loading ? "⏳ PAINTING…" : imageDataUrl ? "🔄 REGENERATE" : "🎨 GENERATE PORTRAIT"}
            </button>
            {imageDataUrl && (
              <button onClick={downloadPng} className="laramono"
                style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "8px 16px", fontSize: 11, letterSpacing: "0.08em" }}>
                💾 DOWNLOAD PNG
              </button>
            )}
            <label className="laramono" title="When enabled, portraits are generated ONLY by the local SD endpoint (no Gemini)."
              style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: allowAdult ? t.goldBright : t.textMuted, cursor: "pointer" }}>
              <input type="checkbox" checked={allowAdult} onChange={(e) => { setAllowAdult(e.target.checked); setImageDataUrl(null); }} />
              🔓 adult (doar local)
            </label>
          </div>
          {model && (
            <span className="laramono" style={{ fontSize: 11, color: t.textMuted }}>
              ⚙ pictat de {model}
            </span>
          )}
        </div>
      </div>

      {Array.isArray(npcs) && npcs.length > 0 && (
        <div style={{ marginTop: 18, borderTop: `1px solid ${t.borderFaint}`, paddingTop: 14 }}>
          <div className="laramono" style={{ fontSize: 11, letterSpacing: "0.08em", color: t.gold, marginBottom: 10 }}>👥 NPC-URI DIN CAMPANIE — {npcs.length}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 12 }}>
            {(npcs as any[]).map((npc: any, idx: number) => {
              const nName = String(npc.name || npc["nume"] || `NPC ${idx+1}`);
              const key = nName;
              const state = npcImages[key] || { url: null, loading: false, error: "", model: "" };
              return (
                <div key={key + idx} style={{ background: t.detailsBg, border: `1px solid ${t.borderSoft}`, borderRadius: 6, padding: 10, display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
                  <div style={{ width: 100, height: 100, borderRadius: 6, overflow: "hidden", border: `1px solid ${t.borderFaint}`, background: t.panel, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {state.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={state.url} alt={`Portret ${nName}`} style={{ width: 100, height: 100, objectFit: "cover" }} />
                    ) : (
                      <Medallion name={nName} size={80} />
                    )}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: t.textBright, textAlign: "center", lineHeight: 1.2 }}>{nName}</div>
                  <div style={{ fontSize: 11, color: t.textMuted, textAlign: "center", lineHeight: 1.3 }}>{String(npc.role || "").slice(0, 40)}</div>
                  <button onClick={() => generateNpc(npc)} disabled={state.loading} className="laramono" style={{ background: state.loading ? t.border : t.btnSecondary, color: t.text, border: `1px solid ${t.border}`, padding: "5px 10px", fontSize: 10, width: "100%" }}>
                    {state.loading ? "⏳…" : state.url ? "🔄" : "🎨"} {nName.slice(0, 12)}
                  </button>
                  {state.url && (
                    <button onClick={() => downloadNpcPng(npc, state.url!)} className="laramono" style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "4px 8px", fontSize: 10, width: "100%" }}>💾 PNG</button>
                  )}
                  {state.error && <span className="laramono" style={{ fontSize: 10, color: t.dangerText }}>{state.error}</span>}
                  {state.model && <span className="laramono" style={{ fontSize: 9, color: t.textMuted }}>{state.model}</span>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 14, border: `1px solid ${t.danger}`, background: t.dangerBg, color: t.dangerText, padding: "10px 14px", fontSize: 13 }}>
          {error}
        </div>
      )}
    </div>
  );
}

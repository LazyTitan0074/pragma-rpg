// "⚙ AI HEALTH" panel: last 20 cascade calls +
// aggregated provider stats (24h). Opened from header, reads /api/ailog.

import { useEffect, useState } from "react";
import { useTheme, type ThemeVars } from "../lib/uiTheme";

interface LogRow {
  ts: number;
  route: string;
  provider: string;
  ok: boolean;
  durationMs: number;
  error: string;
}
interface StatRow {
  provider: string;
  calls: number;
  failures: number;
  avgMs: number;
}

const btn = (t: ThemeVars) => ({
  background: t.btnTertiary,
  color: t.textDim,
  border: `1px solid ${t.borderSoft}`,
  padding: "6px 12px",
  fontSize: 11,
  letterSpacing: "0.06em",
  cursor: "pointer",
});

export default function AiHealthPanel({
  onClose,
}: {
  onClose: () => void;
}) {
  const t = useTheme();
  const [recent, setRecent] = useState<LogRow[] | null>(null);
  const [stats, setStats] = useState<StatRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    // Simple GET read (same pattern as CharactersLibrary/SavedCampaignsModal) —
    // postJsonRetry always does POST and this route is GET-only.
    fetch("/api/ailog")
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (!alive) return;
        if (ok && data) {
          setRecent((data.recent as LogRow[]) || []);
          setStats((data.stats as StatRow[]) || []);
        } else {
          setError("Could not load the AI log.");
        }
      })
      .catch(() => {
        if (alive) setError("Could not load the AI log.");
      });
    return () => {
      alive = false;
    };
  }, []);

  const fmtTime = (ts: number) =>
    new Date(ts).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: t.overlay,
        zIndex: 60,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: t.modalBg,
          color: t.text,
          border: `1px solid ${t.borderSoft}`,
          borderRadius: 8,
          maxWidth: 720,
          width: "100%",
          maxHeight: "85vh",
          overflowY: "auto",
          padding: "20px 22px",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 16, letterSpacing: "0.08em", color: t.gold }}>
            ⚙ AI HEALTH
          </h2>
          <button onClick={onClose} style={btn(t)}>✕ CLOSE</button>
        </div>

        {error && <p style={{ color: t.dangerText }}>{error}</p>}

        {!recent && !error && <p style={{ color: t.textDim }}>Loading…</p>}

        {recent && (
          <>
            <h3 style={{ fontSize: 12, color: t.textMid, letterSpacing: "0.08em", marginTop: 0 }}>
              ULTIMELE APELURI
            </h3>
            {recent.length === 0 ? (
              <p style={{ color: t.textDim, fontSize: 13 }}>
                No calls recorded yet — generate a campaign or play a turn.
              </p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <tbody>
                  {recent.map((r, i) => (
                    <tr key={i} style={{ borderBottom: `1px solid ${t.borderFaint}` }}>
                      <td style={{ padding: "4px 6px", color: t.textMuted, whiteSpace: "nowrap" }}>{fmtTime(r.ts)}</td>
                      <td style={{ padding: "4px 6px", color: t.textDim }}>{r.route}</td>
                      <td style={{ padding: "4px 6px", color: r.ok ? t.greenText : t.dangerText }}>
                        {r.ok ? "✓" : "✗"} {r.provider}
                      </td>
                      <td style={{ padding: "4px 6px", textAlign: "right", color: t.textMuted }}>{r.durationMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {stats.length > 0 && (
              <>
                <h3 style={{ fontSize: 12, color: t.textMid, letterSpacing: "0.08em", marginTop: 20 }}>
                  STATISTICI (24H)
                </h3>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr style={{ color: t.textMuted, textAlign: "left" }}>
                      <th style={{ padding: "4px 6px" }}>FURNIZOR</th>
                      <th style={{ padding: "4px 6px" }}>APELURI</th>
                      <th style={{ padding: "4px 6px" }}>FAILURES</th>
                      <th style={{ padding: "4px 6px", textAlign: "right" }}>AVG DURATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.map((s, i) => (
                      <tr key={i} style={{ borderTop: `1px solid ${t.borderFaint}` }}>
                        <td style={{ padding: "4px 6px", color: t.text }}>{s.provider}</td>
                        <td style={{ padding: "4px 6px", color: t.textDim }}>{s.calls}</td>
                        <td style={{ padding: "4px 6px", color: s.failures ? t.dangerText : t.greenText }}>{s.failures}</td>
                        <td style={{ padding: "4px 6px", textAlign: "right", color: t.textMuted }}>{s.avgMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

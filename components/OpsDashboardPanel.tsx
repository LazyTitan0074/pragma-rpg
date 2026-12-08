import React, { useEffect, useState, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";

export default function OpsDashboardPanel({ onClose }: { onClose: () => void }) {
  const t = useContext(ThemeContext);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/ops").then(r => r.json()).then(d => { if (d.error) throw new Error(d.error); setData(d); }).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, []);

  return (
    <div style={{ background: t.panel, border: `1px solid ${t.gold}`, borderRadius: 6, padding: "18px 20px", marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 20, margin: 0, color: t.textBright }}>⏱ OPS DASHBOARD</h3>
        <button onClick={onClose} className="laramono" style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "6px 10px", fontSize: 11 }}>✕ CLOSE</button>
      </div>
      {loading && <div className="laramono" style={{ fontSize: 12, color: t.textMuted }}>Loading…</div>}
      {error && <div style={{ border: `1px solid ${t.danger}`, background: t.dangerBg, color: t.dangerText, padding: "10px 14px", fontSize: 13 }}>{error}</div>}
      {data && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, fontSize: 13 }}>
          <div style={{ background: t.detailsBg, border: `1px solid ${t.borderFaint}`, borderRadius: 6, padding: 12 }}>
            <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 6 }}>📦 BAZA DE DATE</div>
            <div>Campanii: <b>{data.db.campaigns}</b> · Personaje: <b>{data.db.characters}</b> · Lumi: <b>{data.db.worlds}</b></div>
            <div>Rate limits: {data.db.rateLimits} · Log: {data.db.requestLog} · Tombstones: {data.db.tombstones}</div>
            <div>DB size: {data.db.dbSizeKb} KB</div>
          </div>
          <div style={{ background: t.detailsBg, border: `1px solid ${t.borderFaint}`, borderRadius: 6, padding: 12 }}>
            <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 6 }}>🖥️ SISTEM</div>
            <div>Uptime: {Math.floor(data.system.uptimeSec/3600)}h {Math.floor(data.system.uptimeSec%3600/60)}m</div>
            <div>Node {data.system.nodeVersion} · {data.system.platform}</div>
            <div>RAM: {data.system.rssMb} MB RSS / {data.system.heapUsedMb} MB heap</div>
            <div>Free: {data.system.freeMemMb} / {data.system.totalMemMb} MB · CPU×{data.system.cpuCount}</div>
          </div>
          <div style={{ background: t.detailsBg, border: `1px solid ${t.borderFaint}`, borderRadius: 6, padding: 12 }}>
            <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 6 }}>🎨 SD LEGION</div>
            <div>{data.sd.configured ? `✅ ${data.sd.url}` : "❌ neconfigurat"}</div>
            <div style={{ fontSize: 11, color: t.textMuted }}>{data.sd.model || "—"} {data.sd.modelAdult ? `· 🔓 ${data.sd.modelAdult}` : ""}</div>
            <div style={{ fontSize: 11, color: t.textMuted, marginTop: 4 }}>Rate: 5/min · Concurrency: queue 1</div>
          </div>
          <div style={{ background: t.detailsBg, border: `1px solid ${t.borderFaint}`, borderRadius: 6, padding: 12 }}>
            <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 6 }}>🤖 AI 24H</div>
            {data.ai.stats.length === 0 ? <div style={{ color: t.textMuted }}>no calls</div> : data.ai.stats.slice(0,4).map((s:any) => (
              <div key={s.provider} style={{ display: "flex", justifyContent: "space-between" }}><span>{s.provider.slice(0,22)}</span><span>{s.calls} · {s.failures}✗ · {s.avgMs}ms</span></div>
            ))}
            <div style={{ fontSize: 11, color: t.textMuted, marginTop: 6 }}>Recent: {data.ai.recent.length} · {data.ai.recent.filter((r:any)=>r.ok).length} OK</div>
          </div>
          <div style={{ background: t.detailsBg, border: `1px solid ${t.borderFaint}`, borderRadius: 6, padding: 12 }}>
            <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 6 }}>🔮 SELF-HEALING 30Z</div>
            {(!data.healing || data.healing.length === 0) ? <div style={{ color: t.textMuted, fontSize: 12 }}>no data (min 3 calls/provider)</div> : data.healing.slice(0,5).map((p:string, i:number) => (
              <div key={p} style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}><span>{i+1}. {p.slice(0,28)}</span><span style={{ color: t.green }}>✓</span></div>
            ))}
            <div style={{ fontSize: 11, color: t.textMuted, marginTop: 6 }}>Auto order Groq→Mistral→OR by success</div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ThemeContext, THEMES, loadSavedThemeId } from "../lib/uiTheme";
import { DEMO_CAMPAIGNS } from "../lib/demoData";

const STORAGE_KEY = "pragma_saved_campaigns_v1";

function DemoPageInner() {
  const [themeId, setThemeId] = useState(() => { try { return loadSavedThemeId(); } catch { return "dark_gold"; } });
  const theme = (THEMES[themeId] || THEMES.dark_gold).vars;
  useEffect(() => {
    const sync = () => { try { const id = loadSavedThemeId(); if (id !== themeId && (THEMES as any)[id]) setThemeId(id); } catch {} };
    const onStorage = (e: StorageEvent) => { if (e.key === "pragma_theme_v1" && e.newValue && (THEMES as any)[e.newValue]) setThemeId(e.newValue); };
    const onCustom = (e: any) => { const id = e.detail?.themeId || e.detail; if (id && (THEMES as any)[id]) setThemeId(id); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", sync);
    window.addEventListener("pragma_theme_change", onCustom as any);
    document.addEventListener("visibilitychange", sync);
    const interval = setInterval(sync, 1000);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", sync); window.removeEventListener("pragma_theme_change", onCustom as any); document.removeEventListener("visibilitychange", sync); clearInterval(interval); };
  }, [themeId]);

  function loadDemo(id: string) {
    const demo = DEMO_CAMPAIGNS.find((d) => d.id === id);
    if (!demo) return;
    const record = {
      id: `camp_${Date.now()}`,
      title: demo.campaign.title || demo.title,
      setting: demo.campaign.setting || demo.setting,
      tone: demo.campaign.tone || demo.tone,
      mode: demo.campaign.mode || demo.mode,
      variant: "politic",
      length: demo.campaign.mode === "sandbox" ? "sandbox" : "scurta",
      maturity: demo.maturity,
      character: demo.character,
      campaign: demo.campaign,
      gameMessages: [],
      storySummary: "",
      storyBible: null,
      npcMode: false,
      protagonist: null,
      updatedAt: new Date().toISOString(),
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const updated = [record, ...(Array.isArray(list) ? list : [])].slice(0, 20);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      // sync non-blocant pe server (best-effort)
      fetch("/api/saves", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ record }) }).catch(()=>{});
    } catch {}
    window.location.href = "/";
  }

  return (
    <ThemeContext.Provider value={theme}>
    <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text, padding: 24, fontFamily: "'Crimson Pro', serif" }}>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, margin: 0 }}>🧪 Demo Stories — no AI quota</h1>
          <Link href="/" style={{ background: theme.gold, color: theme.bg, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontWeight: 700, fontSize: 13 }}>← BACK TO GAME</Link>
        </div>
        <p style={{ color: theme.textMuted, fontSize: 14, marginTop: 0 }}>5 static campaigns, ready to play. They do not consume your AI key — they load instantly into “Saved campaigns” and take you straight into chat.</p>
        <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
          {DEMO_CAMPAIGNS.map((d) => (
            <div key={d.id} style={{ background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, padding: 16, display: "flex", gap: 16, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 260 }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: theme.textBright }}>{d.title}</div>
                <div style={{ fontSize: 13, color: theme.textDim, marginBottom: 6 }}>{d.setting} · {d.tone} · {d.maturity}+ · {d.mode === "sandbox" ? "Sandbox" : "Misiuni"}</div>
                <div style={{ fontSize: 14, color: theme.text, lineHeight: 1.6, marginBottom: 8 }}>{d.premise}</div>
                <div style={{ fontSize: 12, color: theme.textMuted }}>👤 {String((d.character as any).name)} — {String((d.character as any).role).slice(0, 80)}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, justifyContent: "center" }}>
                <button onClick={() => loadDemo(d.id)} style={{ background: theme.gold, color: theme.bg, border: `1px solid ${theme.gold}`, padding: "10px 18px", fontSize: 12, fontWeight: 700, borderRadius: 4, cursor: "pointer" }}>▶ LOAD INTO GAME</button>
                <div style={{ fontSize: 11, color: theme.textMuted, textAlign: "center" }}>{(d.campaign as any).npcs?.length || 0} NPCs · {(d.campaign as any).locations?.length || 0} locations</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
    </ThemeContext.Provider>
  );
}

// Fără SSR (12 sep, fix temă): ca index.tsx.
const DemoPage = dynamic(() => Promise.resolve({ default: DemoPageInner }), { ssr: false });

export default DemoPage;

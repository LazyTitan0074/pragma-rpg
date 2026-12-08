import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import dynamic from "next/dynamic";
import { ThemeContext, THEMES, loadSavedThemeId } from "../lib/uiTheme";

const STORAGE_KEY_NPC = "pragma_npc_campaigns_v1";
const MAX_SAVED_CAMPAIGNS = 30;

type CampaignItem = {
  id: string;
  title: string;
  setting?: string;
  tone?: string;
  mode?: string;
  variant?: string;
  length?: string;
  maturity?: string;
  character?: { name?: string; role?: string };
  protagonist?: { name?: string };
  npcMode?: boolean;
  updatedAt?: string;
  gameMessages?: { role: string; text: string }[];
  usedModel?: string;
};

function NpcHistoryPageInner() {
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
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [query, setQuery] = useState("");
  // Resume on client-side routing.
  const router = useRouter();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_NPC);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setCampaigns(list);
      }
    } catch {}
  }, []);

  const filtered = useMemo(() => {
    let list = [...campaigns];
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((c) =>
        [c.title, c.setting, c.tone, c.character?.name, c.protagonist?.name, c.variant]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
    return list;
  }, [campaigns, query]);

  const handleDelete = (id: string) => {
    if (!confirm("Delete this NPC campaign?")) return;
    const updated = campaigns.filter((c) => c.id !== id);
    setCampaigns(updated);
    try { localStorage.setItem(STORAGE_KEY_NPC, JSON.stringify(updated)); } catch {}
  };

  const handleExport = (item: CampaignItem) => {
    const blob = new Blob([JSON.stringify(item, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.title || "campanie-npc"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoad = (item: CampaignItem) => {
    // load into main NPC tab (save as active and navigate to /npc)
    try {
      localStorage.setItem("pragma_npc_active_id", item.id);
    } catch {}
    router.push("/npc");
  };

  return (
    <ThemeContext.Provider value={theme}>
      <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text, padding: 24, fontFamily: "'Crimson Pro', serif" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 10 }}>
          <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, margin: 0 }}>📜 Istoric NPC — Tab separat</h1>
          <div style={{ display: "flex", gap: 8 }}>
            <Link href="/npc" style={{ background: theme.gold, color: theme.bg, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontWeight: 700, fontSize: 13 }}>← Back to NPC</Link>
            <Link href="/" style={{ background: theme.btnSecondary, color: theme.text, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontSize: 13, border: `1px solid ${theme.border}` }}>🏠 Home</Link>
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 16, background: theme.panel, padding: 12, borderRadius: 6, border: `1px solid ${theme.border}` }}>
          <input placeholder="🔍 Search by title, setting, Lara, protagonist..." value={query} onChange={(e)=>setQuery(e.target.value)} style={{ flex: 1, minWidth: 220, background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 12px", borderRadius: 4 }} />
          <span style={{ fontSize: 12, color: theme.textMuted, alignSelf: "center" }}>{filtered.length} din {campaigns.length} campanii NPC</span>
        </div>

        <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8, fontStyle: "italic" }}>
          This history is separate from the main one (`/history`). It contains only campaigns made in the `🎭 NPC MODE` tab.
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: theme.textMuted, background: theme.panel, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              No NPC campaigns saved yet. Generate one in <Link href="/npc" style={{ color: theme.gold }}>the NPC tab</Link>.
            </div>
          ) : (
            filtered.map((item) => {
              const dateStr = item.updatedAt ? new Date(item.updatedAt).toLocaleString("ro-RO") : "Nedatat";
              const msgCount = item.gameMessages?.length || 0;
              return (
                <div key={item.id} style={{ background: theme.panel, border: `1px solid ${theme.border}`, padding: 16, borderRadius: 4, display: "flex", justifyContent: "space-between", gap: 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 18, fontWeight: 700, color: theme.textBright }}>{item.title}</div>
                    <div style={{ fontSize: 13, color: theme.textDim, marginBottom: 6 }}>
                      🎭 {item.character?.name || "?"} (AI) · 🧑 {item.protagonist?.name || "?"} (tu) · {item.tone || ""} · {item.maturity || "18"}+
                    </div>
                    <div style={{ fontSize: 11, color: theme.textMuted, display: "flex", gap: 14 }}>
                      <span>⏱️ {dateStr}</span><span>💬 {msgCount} replici</span><span>🌟 {item.mode === "sandbox" ? "Sandbox" : "Misiuni"}</span><span>⚙ {item.usedModel || "—"}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <button onClick={() => handleLoad(item)} style={{ background: theme.gold, color: theme.bg, border: `1px solid ${theme.gold}`, padding: "8px 12px", fontSize: 11, fontWeight: 700 }}>▶ REIA</button>
                    <button onClick={() => handleExport(item)} style={{ background: theme.btnSecondary, border: `1px solid ${theme.border}`, color: theme.textDim, padding: "8px 10px", fontSize: 11 }}>📥 JSON</button>
                    <button onClick={() => handleDelete(item.id)} style={{ background: theme.dangerBg, border: `1px solid ${theme.danger}`, color: theme.dangerText, padding: "8px 10px", fontSize: 11 }}>🗑️</button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        </div>
      </div>
    </ThemeContext.Provider>
  );
}

// No SSR: like index.tsx.
const NpcHistoryPage = dynamic(() => Promise.resolve({ default: NpcHistoryPageInner }), { ssr: false });

export default NpcHistoryPage;

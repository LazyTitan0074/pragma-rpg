import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ThemeContext, THEMES, loadSavedThemeId } from "../lib/uiTheme";

const STORAGE_KEY = "pragma_saved_campaigns_v1";
const MAX_SAVED_CAMPAIGNS = 20;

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

function HistoryPageInner() {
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
  const [filterMode, setFilterMode] = useState<string>("toate");
  const [filterMaturity, setFilterMaturity] = useState<string>("toate");
  const [sortBy, setSortBy] = useState<string>("recent");

  useEffect(() => {
    // Load from localStorage
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setCampaigns(list);
      }
    } catch {}

    // Try to merge from server (non-blocking)
    (async () => {
      try {
        const res = await fetch("/api/saves");
        if (!res.ok) return;
        const data = await res.json();
        const serverList: CampaignItem[] = Array.isArray(data.campaigns) ? data.campaigns : [];
        if (!serverList.length) return;
        // Fetch full records for server list (metadata only in list)
        const pulled: CampaignItem[] = [];
        for (const meta of serverList.slice(0, MAX_SAVED_CAMPAIGNS)) {
          try {
            const r = await fetch(`/api/saves?id=${encodeURIComponent(meta.id)}`);
            if (!r.ok) break;
            const d = await r.json();
            if (d.record) pulled.push(d.record);
          } catch { break; }
        }
        if (pulled.length) {
          setCampaigns((prev) => {
            const byId = new Map(prev.map((c) => [c.id, c] as const));
            for (const rec of pulled) {
              const existing = byId.get(rec.id);
              const remoteTime = rec.updatedAt ? Date.parse(rec.updatedAt) : 0;
              const localTime = existing?.updatedAt ? Date.parse(existing.updatedAt) : -1;
              if (!existing || remoteTime > localTime) byId.set(rec.id, rec);
            }
            const merged = [...byId.values()].sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged.slice(0, MAX_SAVED_CAMPAIGNS))); } catch {}
            return merged;
          });
        }
      } catch {}
    })();
  }, []);

  const filtered = useMemo(() => {
    let list = [...campaigns];
    // Search
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((c) =>
        [c.title, c.setting, c.tone, c.character?.name, c.character?.role, c.variant, c.maturity]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    // Mode filter
    if (filterMode !== "toate") {
      list = list.filter((c) => c.mode === filterMode);
    }
    // Maturity filter
    if (filterMaturity !== "toate") {
      list = list.filter((c) => String(c.maturity || "18") === filterMaturity);
    }
    // Sort
    if (sortBy === "recent") {
      list.sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
    } else if (sortBy === "titlu") {
      list.sort((a, b) => String(a.title).localeCompare(String(b.title), "ro"));
    } else if (sortBy === "mesaje") {
      list.sort((a, b) => (b.gameMessages?.length || 0) - (a.gameMessages?.length || 0));
    }
    return list;
  }, [campaigns, query, filterMode, filterMaturity, sortBy]);

  const handleDelete = (id: string) => {
    if (!confirm("Delete this campaign? It will be deleted from ALL devices.")) return;
    const updated = campaigns.filter((c) => c.id !== id);
    setCampaigns(updated);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); } catch {}
    fetch(`/api/saves?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  };

  const handleExport = (item: CampaignItem) => {
    const blob = new Blob([JSON.stringify(item, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.title || "campanie"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ThemeContext.Provider value={theme}>
    <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text, padding: 24, fontFamily: "'Crimson Pro', serif" }}>
      <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, margin: 0 }}>📜 Istoric Campanii</h1>
          <Link href="/" style={{ background: theme.gold, color: theme.bg, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontWeight: 700, fontSize: 13 }}>← BACK TO GAME</Link>
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16, background: theme.panel, padding: 12, borderRadius: 6, border: `1px solid ${theme.border}` }}>
          <input
            placeholder="🔍 Search by title, setting, character, tone..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1, minWidth: 220, background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 12px", borderRadius: 4 }}
          />
          <select value={filterMode} onChange={(e) => setFilterMode(e.target.value)} style={{ background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 10px", borderRadius: 4 }}>
            <option value="toate">Toate modurile</option>
            <option value="sandbox">Sandbox / Liber</option>
            <option value="missions">Pe misiuni</option>
          </select>
          <select value={filterMaturity} onChange={(e) => setFilterMaturity(e.target.value)} style={{ background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 10px", borderRadius: 4 }}>
            <option value="toate">All maturity levels</option>
            <option value="13">13+</option>
            <option value="16">16+</option>
            <option value="18">18+</option>
            <option value="21">21+</option>
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={{ background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 10px", borderRadius: 4 }}>
            <option value="recent">Sort: recente</option>
            <option value="titlu">Sort: titlu A-Z</option>
            <option value="mesaje">Sort: nr. mesaje</option>
          </select>
        </div>

        <div style={{ fontSize: 13, color: theme.textMuted, marginBottom: 12 }}>{filtered.length} din {campaigns.length} campanii {query || filterMode !== "toate" || filterMaturity !== "toate" ? "(filtrate)" : ""}</div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: theme.textMuted, background: theme.panel, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              No campaign matches this filter. Try another term or reset filters.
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
                      {item.npcMode ? `🎭 ${item.character?.name || "Personaj"} = NPC | 🧑 tu: ${item.protagonist?.name || "generic"}` : `📍 ${item.setting || "Necunoscut"} | 🎭 ${item.character?.name || "Personaj"}`} • {item.tone || ""} • {item.maturity || "18"}+
                    </div>
                    <div style={{ fontSize: 11, color: theme.textMuted, display: "flex", gap: 14 }}>
                      <span>⏱️ {dateStr}</span><span>💬 {msgCount} replici</span><span>🌟 {item.mode === "sandbox" ? "Sandbox" : "Misiuni"}</span><span>⚙ {item.usedModel || "—"}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <button onClick={() => handleExport(item)} style={{ background: theme.btnSecondary, border: `1px solid ${theme.borderSoft}`, color: theme.textDim, padding: "8px 10px", fontSize: 11 }}>📥 JSON</button>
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

// No SSR: like index.tsx — no prerendered HTML on the
// default theme, first client render reads the selected theme directly.
const HistoryPage = dynamic(() => Promise.resolve({ default: HistoryPageInner }), { ssr: false });

export default HistoryPage;

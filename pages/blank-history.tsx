import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import dynamic from "next/dynamic";
import { ThemeContext, THEMES, loadSavedThemeId } from "../lib/uiTheme";

const STORAGE_KEY_BLANK = "pragma_blank_campaigns_v1";

type BlankItem = {
  id: string;
  title: string;
  setting?: string;
  tone?: string;
  mode?: string;
  maturity?: string;
  character?: { name?: string; role?: string };
  updatedAt?: string;
  gameMessages?: { role: string; text: string }[];
  usedModel?: string;
};

function BlankHistoryPageInner() {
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
  const [sessions, setSessions] = useState<BlankItem[]>([]);
  const [query, setQuery] = useState("");
  // Resume on client-side routing.
  //
  //
  const router = useRouter();

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BLANK);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) setSessions(list);
      }
    } catch {}
  }, []);

  const filtered = useMemo(() => {
    let list = [...sessions];
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((c) =>
        [c.title, c.setting, c.character?.name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }
    list.sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
    return list;
  }, [sessions, query]);

  const handleDelete = (id: string) => {
    if (!confirm("Delete this Blank session? It will be removed from phone and PC.")) return;
    const updated = sessions.filter((c) => c.id !== id);
    setSessions(updated);
    try { localStorage.setItem(STORAGE_KEY_BLANK, JSON.stringify(updated)); } catch {}
    // server tombstone so it disappears from other devices on next sync
    fetch(`/api/saves?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  };

  const handleExport = (item: BlankItem) => {
    const blob = new Blob([JSON.stringify(item, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.title || "sesiune-blank"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoad = (item: BlankItem) => {
    // load into Blank tab (save as active and navigate to /blank)
    try {
      localStorage.setItem("pragma_blank_active_id", item.id);
    } catch {}
    router.push("/blank");
  };

  return (
    <ThemeContext.Provider value={theme}>
      <div style={{ minHeight: "100vh", background: theme.bg, color: theme.text, padding: 24, fontFamily: "'Crimson Pro', serif" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, flexWrap: "wrap", gap: 10 }}>
          <h1 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, margin: 0 }}>📜 Istoric Blank — Slot separat</h1>
          <div style={{ display: "flex", gap: 8 }}>
            <Link href="/blank" style={{ background: theme.panel, color: theme.goldBright, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontWeight: 700, fontSize: 13, border: `1px solid ${theme.gold}` }}>← Back to Blank</Link>
            <Link href="/" style={{ background: theme.btnSecondary, color: theme.text, padding: "8px 16px", borderRadius: 4, textDecoration: "none", fontSize: 13, border: `1px solid ${theme.border}` }}>🏠 Home</Link>
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 16, background: theme.panel, padding: 12, borderRadius: 6, border: `1px solid ${theme.border}` }}>
          <input placeholder="🔍 Search by title, setting, character..." value={query} onChange={(e)=>setQuery(e.target.value)} style={{ flex: 1, minWidth: 220, background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, padding: "8px 12px", borderRadius: 4 }} />
          <span style={{ fontSize: 12, color: theme.textMuted, alignSelf: "center" }}>{filtered.length} din {sessions.length} sesiuni Blank</span>
        </div>

        <div style={{ fontSize: 12, color: theme.textMuted, marginBottom: 8, fontStyle: "italic" }}>
          Separate slot from the main list and NPC history. Contains only sessions from the `⬜ BLANK MODE` tab, synced between phone and PC.
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: theme.textMuted, background: theme.panel, borderRadius: 6, border: `1px solid ${theme.border}` }}>
              No Blank sessions saved yet. Start one in <Link href="/blank" style={{ color: theme.gold }}>the Blank tab</Link>.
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
                      🧑 {item.character?.name || "?"} · {item.setting || ""} · {item.maturity || "18"}+
                    </div>
                    <div style={{ fontSize: 11, color: theme.textMuted, display: "flex", gap: 14 }}>
                      <span>⏱️ {dateStr}</span><span>💬 {msgCount} replici</span><span>⬜ Blank</span><span>⚙ {item.usedModel || "—"}</span>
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

// No SSR.
const BlankHistoryPage = dynamic(() => Promise.resolve({ default: BlankHistoryPageInner }), { ssr: false });

export default BlankHistoryPage;

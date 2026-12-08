import React, { useState, useEffect } from "react";
import Head from "next/head";
import { THEMES, loadSavedThemeId } from "../lib/uiTheme";

// Wrapper global (Faza PWA): meta-uri pentru instalare pe ecranul principal,
// tema de culoare a browserului și iconițele pentru Android/iOS.
// Fundalul html/body + theme-color urmăresc tema activă (12 sep 2026, fix
// acuratețe temă): înainte erau hardcodate pe dark-gold (#1c1b18), deci la
// Pergament apărea flash închis la încărcare și bara browserului era greșită.
export default function App({ Component, pageProps }: any) {
  const [themeId, setThemeId] = useState<string>("dark_gold");

  useEffect(() => {
    const sync = () => {
      try {
        const id = loadSavedThemeId();
        setThemeId((prev) => (prev !== id && (THEMES as any)[id] ? id : prev));
      } catch {}
    };
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "pragma_theme_v1" && e.newValue && (THEMES as any)[e.newValue]) setThemeId(e.newValue);
    };
    const onCustom = (e: any) => {
      const id = e.detail?.themeId || e.detail;
      if (typeof id === "string" && (THEMES as any)[id]) setThemeId(id);
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", sync);
    window.addEventListener("pragma_theme_change", onCustom as any);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pragma_theme_change", onCustom as any);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const bg = (THEMES[themeId] || THEMES.dark_gold).vars.bg;

  return (
    <>
      <Head>
        <title>PRAGMA — Generator & Simulator de Aventuri RPG</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content={bg} />
        <meta name="description" content="Generate complete RPG campaigns and play them live with an AI Dungeon Master." />
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="PRAGMA" />
        <meta name="mobile-web-app-capable" content="yes" />
      </Head>
      {/* Reset global: fundalul temei active pe html+body, fără margini implicite,
          fără zone albe la margini/overscroll (fix pentru barele albe pe PWA) */}
      <style>{`
        html, body {
          margin: 0;
          padding: 0;
          width: 100%;
          min-height: 100%;
          background-color: ${bg};
          color-scheme: dark;
          overscroll-behavior: none;
          overflow-x: hidden;
        }
        #__next { min-height: 100vh; background-color: ${bg}; }
      `}</style>
      <Component {...pageProps} />
    </>
  );
}

import React, { useState, useEffect, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";

export default function PwaInstallPrompt() {
  const t = useContext(ThemeContext);
  const [deferred, setDeferred] = useState<any>(null);
  const [visible, setVisible] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferred(e);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", handler as any);
    // Detect iOS
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(ios);
    // If already installed, hide
    if (window.matchMedia("(display-mode: standalone)").matches) setVisible(false);
    return () => window.removeEventListener("beforeinstallprompt", handler as any);
  }, []);

  const onInstall = async () => {
    if (!deferred) return;
    deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === "accepted") setVisible(false);
    setDeferred(null);
  };

  if (!visible && !isIOS) return null;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {visible && deferred ? (
        <button
          onClick={onInstall}
          className="laramono"
          style={{
            background: t.gold,
            color: t.bg,
            border: `1px solid ${t.goldBright}`,
            padding: "7px 12px",
            fontSize: 11,
            fontWeight: 700,
            borderRadius: 4,
            cursor: "pointer",
          }}
          title="Install as an app"
        >
          📲 INSTALL
        </button>
      ) : isIOS ? (
        <span className="laramono" style={{ fontSize: 10, color: t.textMuted, border: `1px solid ${t.border}`, padding: "6px 10px", borderRadius: 4 }}>
           Share → Add to Home Screen
        </span>
      ) : null}
    </div>
  );
}

import React, { useEffect, useRef, useState, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";
import { soundForTheme } from "../lib/soundtrack";

const STORAGE_KEY = "pragma_ambient_on_v1";

// Ambient player per theme — loop, low volume, no dependencies
export default function AmbientAudio({ themeId }: { themeId: string }) {
  const t = useContext(ThemeContext);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    try { setOn(localStorage.getItem(STORAGE_KEY) === "1"); } catch {}
  }, []);

  useEffect(() => {
    setUrl(soundForTheme(themeId));
  }, [themeId]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, on ? "1" : "0"); } catch {}
    const a = audioRef.current;
    if (!a) return;
    if (on) {
      a.volume = 0.18;
      a.play().catch(()=>{});
    } else {
      a.pause();
    }
  }, [on, url]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a || !on || !url) return;
    // change source when theme changes, keep on/off state
    a.src = url;
    a.load();
    a.play().catch(()=>{});
  }, [url]);

  return (
    <>
      <button
        onClick={() => setOn(!on)}
        className="laramono"
        title={on ? "Stop ambient music" : "Play ambient music per theme (loop)"}
        style={{ background: on ? t.gold : t.btnSecondary, color: on ? "#fff" : t.textMuted, border: `1px solid ${t.gold}`, padding: "6px 10px", fontSize: 11, letterSpacing: "0.08em", borderRadius: 4 }}
      >
        {on ? "🎵 ON" : "🎵 OFF"}
      </button>
      {/* element audio ascuns */}
      <audio ref={audioRef} src={url || undefined} loop preload="none" style={{ display: "none" }} />
    </>
  );
}

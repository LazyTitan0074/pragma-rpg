import React, { useState, useRef, useEffect, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";
import { cleanForSpeech, pickNewDmText, voiceParamsForSpeaker, detectSpeaker } from "../lib/speech";

const READ_ALOUD_KEY = "pragma_read_aloud_v1";

// Sesiunea de joc live cu Dungeon Master-ul — rezumat pliabil, flux de mesaje,
// quick suggestions and the send form. Pure UI state (typed text,
// auto-scroll) is local; game logic stays in the parent.
// Voice: toggle DM read-aloud (Web Speech API) + dictation button.
// Preference stored in localStorage.
export default function GameSection({ campaign, characterName, npcMode, centralName, messages, storySummary, storyBible, storyChapters, loading, error, sectionRef, onSend, onSave, onReset, onChronicle, onRelations, hideRelations }: any) {
  const t = useContext(ThemeContext);
  const [input, setInput] = useState("");
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // --- VOCE: citirea replicilor (TTS) ---
  const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [readAloud, setReadAloud] = useState(false);
  const spokenCountRef = useRef(0);
  const readAloudRef = useRef(false);
  // one-time: preference from localStorage (default OFF)
  useEffect(() => {
    if (!ttsSupported) return;
    let initial = false;
    try {
      initial = window.localStorage.getItem(READ_ALOUD_KEY) === "1";
    } catch {}
    setReadAloud(initial);
    readAloudRef.current = initial;
  }, []);

  function toggleReadAloud() {
    const next = !readAloud;
    setReadAloud(next);
    readAloudRef.current = next;
    try {
      window.localStorage.setItem(READ_ALOUD_KEY, next ? "1" : "0");
    } catch {}
    if (!next) window.speechSynthesis.cancel();
  }

  function speak(text: string, speaker?: string) {
    if (!text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "ro-RO";
    const { pitch, rate } = voiceParamsForSpeaker(speaker || "dm");
    utter.pitch = pitch;
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    // pick a matching voice when available; pitch/rate vary per character
    const ro = voices.find((v) => v.lang?.toLowerCase().startsWith("ro"));
    if (ro) utter.voice = ro;
    // visible hint for debug (does not affect playback)
    (utter as any)._pragmaSpeaker = speaker || "dm";
    window.speechSynthesis.speak(utter);
  }

  useEffect(() => {
    if (!ttsSupported || !readAloudRef.current) {
      spokenCountRef.current = messages.length;
      return;
    }
    const text = pickNewDmText(messages, spokenCountRef.current);
    spokenCountRef.current = messages.length;
    if (text) {
      const candidates = [
        ...((campaign as any)?.npcs || []),
        ...(centralName ? [{ name: centralName }] : []),
        ...(characterName ? [{ name: characterName }] : []),
      ];
      const speaker = detectSpeaker(text, candidates) || characterName || centralName || "dm";
      speak(cleanForSpeech(text), speaker);
    }
  }, [messages]);

  // release synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // --- VOCE: dictarea (STT) ---
  const sttSupported =
    typeof window !== "undefined" &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const recognitionRef = useRef<any>(null);
  const dictateBaseRef = useRef("");
  const [listening, setListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState("");

  function toggleDictation() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceHint("This browser does not support dictation — use Chrome or Edge.");
      setTimeout(() => setVoiceHint(""), 4000);
      return;
    }
    const rec = new SR();
    recognitionRef.current = rec;
    rec.lang = "ro-RO";
    rec.interimResults = true;
    rec.continuous = false;
    dictateBaseRef.current = input ? input.replace(/\s*$/, " ") : "";
    rec.onresult = (event: any) => {
      let partial = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        partial += event.results[i][0].transcript;
      }
      setInput(`${dictateBaseRef.current}${partial}`);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  function send() {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    onSend(text);
  }

  // Auto-scroll on new messages
  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  return (
    <div ref={sectionRef} style={{ marginTop: 40, border: `2px solid ${t.gold}`, background: t.gameBg, borderRadius: 6, padding: "24px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: `1px solid ${t.border}`, paddingBottom: 12, marginBottom: 18, flexWrap: "wrap", gap: 10 }}>
        <div>
          <span className="laramono" style={{ fontSize: 11, color: t.gold, letterSpacing: "0.15em" }}>
            {campaign.mode === "sandbox" ? "UNLIMITED SANDBOX SESSION" : "LIVE RPG SESSION"}
          </span>
          <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 24, margin: "2px 0 0", color: t.textBright }}>
            {campaign.title}
          </h3>
          {/* Role is always visible in session — avoids confusing
              NPC mode with normal mode. */}
          <div className="laramono" style={{ fontSize: 11, marginTop: 4, letterSpacing: "0.05em" }}>
            {npcMode
              ? <span style={{ color: t.textDim }}>🎭 NPC central: <b style={{ color: t.gold }}>{centralName || "—"}</b> · tu joci pe: <b style={{ color: t.green }}>{characterName || "personaj generic"}</b></span>
              : <span style={{ color: t.textDim }}>👤 Joci personal pe: <b style={{ color: t.green }}>{characterName || "—"}</b></span>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {ttsSupported && (
            <button onClick={toggleReadAloud} className="laramono"
              title={readAloud ? "DM read-aloud is on. Click to stop." : "Read DM replies aloud."}
              style={{ background: readAloud ? t.gold : t.panel, color: readAloud ? "#fff" : t.textDim, border: `1px solid ${readAloud ? t.gold : t.borderSoft}`, padding: "6px 12px", fontSize: 11, letterSpacing: "0.08em", cursor: "pointer" }}>
              {readAloud ? "🔊 READ ALOUD ON" : "🔇 READ ALOUD OFF"}
            </button>
          )}
          {/* NPC relationship graph — hidden in Blank mode (no NPC cast). */}
          {!hideRelations && (
          <button onClick={onRelations} className="laramono"
            title="Relationship map: you, the central NPC, and all story NPCs."
            style={{ background: t.panel, color: t.gold, border: `1px solid ${t.gold}`, padding: "6px 12px", fontSize: 11, letterSpacing: "0.08em", cursor: "pointer" }}>
            🕸️ RELATIONSHIPS
          </button>
          )}
          {/* Campaign chronicle: enabled after at least one exchange. */}
              
          <button onClick={onChronicle} disabled={messages.length < 2} className="laramono"
            title={messages.length < 2 ? "Play at least one exchange before generating a chronicle." : "AI chronicler writes the session story — export .md / PDF."}
            style={{ background: messages.length < 2 ? t.border : t.panel, color: messages.length < 2 ? t.textMuted : t.gold, border: `1px solid ${t.gold}`, padding: "6px 12px", fontSize: 11, letterSpacing: "0.08em", cursor: messages.length < 2 ? "not-allowed" : "pointer" }}>
            📜 CHRONICLE
          </button>
          <button onClick={onSave} className="laramono"
            style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "6px 12px", fontSize: 11, letterSpacing: "0.08em" }}>
            💾 SAVE GAME
          </button>
          <button onClick={onReset} className="laramono"
            style={{ background: t.dangerBg, color: t.dangerText, border: `1px solid ${t.danger}`, padding: "6px 12px", fontSize: 11, letterSpacing: "0.08em" }}>
            🔄 RESTART
          </button>
        </div>
      </div>

      {/* ZONA DE MESAJE */}
      <div style={{ maxHeight: 480, overflowY: "auto", paddingRight: 10, display: "flex", flexDirection: "column", gap: 16, marginBottom: 20 }}>
        {storySummary && (
          <details style={{
            background: t.detailsBg,
            border: `1px solid ${t.borderSoft}`,
            borderRadius: 6,
            padding: "10px 14px",
          }}>
            <summary className="laramono" style={{ fontSize: 11, color: t.gold, letterSpacing: "0.1em", cursor: "pointer" }}>
              📖 STORY SUMMARY SO FAR (Game Master memory)
            </summary>
            <div style={{ fontSize: 14, lineHeight: 1.7, color: t.textDim, whiteSpace: "pre-wrap", marginTop: 10 }}>
              {storySummary}
            </div>
            {Array.isArray(storyChapters) && storyChapters.length > 0 && (
              <div className="laramono" style={{ fontSize: 10, color: t.textMuted, marginTop: 8 }}>
                📚 +{storyChapters.length} {storyChapters.length === 1 ? "frozen chapter" : "frozen chapters"} — the DM knows them without recompressing
              </div>
            )}
          </details>
        )}

        {storyBible && (
          <details style={{
            background: t.detailsBg,
            border: `1px solid ${t.borderSoft}`,
            borderRadius: 6,
            padding: "10px 14px",
          }}>
            <summary className="laramono" style={{ fontSize: 11, color: t.gold, letterSpacing: "0.1em", cursor: "pointer" }}>
              🧾 FACT REGISTRY (story bible — never forgotten)
            </summary>
            <div style={{ fontSize: 13, lineHeight: 1.8, color: t.textDim, marginTop: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
              {storyBible.decizii?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>DECIZII</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.decizii.map((d: any, i: any) => <li key={i}>{d}</li>)}</ul>
                </div>
              )}
              {storyBible.npcs?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>NPC-URI</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {storyBible.npcs.map((n: any, i: any) => (
                      <li key={i}>{n.nume}{n.cine ? ` — ${n.cine}` : ""}{n.relatie ? ` · ${n.relatie}` : ""}</li>
                    ))}
                  </ul>
                </div>
              )}
              {storyBible.promisiuni_secrete?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>PROMISES AND SECRETS</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {storyBible.promisiuni_secrete.map((p: any, i: any) => (
                      <li key={i}>{p.text}{p.stare ? ` [${p.stare}]` : ""}</li>
                    ))}
                  </ul>
                </div>
              )}
              {storyBible.obiecte?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>ITEMS AND RESOURCES</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {storyBible.obiecte.map((o: any, i: any) => (
                      <li key={i}>{o.nume}{o.descriere ? ` — ${o.descriere}` : ""}{o.stare ? ` [${o.stare}]` : ""}</li>
                    ))}
                  </ul>
                </div>
              )}
              {storyBible.fire_deschise?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>FIRE DESCHISE</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.fire_deschise.map((f: any, i: any) => <li key={i}>{f}</li>)}</ul>
                </div>
              )}
            </div>
          </details>
        )}

        {/* Evolving states: relationship with the central NPC + protagonist registry */}
        {storyBible?.npc_central && (
          <details style={{
            background: t.detailsBg,
            border: `1px solid ${t.borderSoft}`,
            borderRadius: 6,
            padding: "10px 14px",
          }}>
            <summary className="laramono" style={{ fontSize: 11, color: t.goldBright, letterSpacing: "0.1em", cursor: "pointer" }}>
              🎭 YOUR RELATIONSHIP{storyBible.npc_central.nume ? ` — ${storyBible.npc_central.nume}` : ""}
            </summary>
            <div style={{ fontSize: 13, lineHeight: 1.8, color: t.textDim, marginTop: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
              {storyBible.npc_central.dispozitie && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>💭 DISPOSITION TOWARD YOU</b>
                  <div style={{ marginTop: 4 }}>{storyBible.npc_central.dispozitie}</div>
                </div>
              )}
              {storyBible.npc_central.stadiu_agenda && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>🎯 AGENDA EI/EU</b>
                  <div style={{ marginTop: 4 }}>{storyBible.npc_central.stadiu_agenda}</div>
                </div>
              )}
              {storyBible.npc_central.secrete_dezvaluite?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>🔓 REVEALED SECRETS</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.npc_central.secrete_dezvaluite.map((s: any, i: any) => <li key={i}>{s}</li>)}</ul>
                </div>
              )}
              {storyBible.npc_central.ultima_interactiune && (
                <div>
                  <b className="laramono" style={{ color: t.gold }}>🕐 LAST INTERACTION</b>
                  <div style={{ marginTop: 4 }}>{storyBible.npc_central.ultima_interactiune}</div>
                </div>
              )}
            </div>
          </details>
        )}
        {storyBible?.protagonist_ledger && (
          <details style={{
            background: t.detailsBg,
            border: `1px solid ${t.borderSoft}`,
            borderRadius: 6,
            padding: "10px 14px",
          }}>
            <summary className="laramono" style={{ fontSize: 11, color: t.green, letterSpacing: "0.1em", cursor: "pointer" }}>
              🧑 STAREA TA ({characterName || "protagonist"})
            </summary>
            <div style={{ fontSize: 13, lineHeight: 1.8, color: t.textDim, marginTop: 10, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
              {storyBible.protagonist_ledger.ranuri?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.green }}>🩹 WOUNDS AND CONDITIONS</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.protagonist_ledger.ranuri.map((r: any, i: any) => <li key={i}>{r}</li>)}</ul>
                </div>
              )}
              {storyBible.protagonist_ledger.resurse?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.green }}>🎒 RESURSE</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.protagonist_ledger.resurse.map((r: any, i: any) => <li key={i}>{r}</li>)}</ul>
                </div>
              )}
              {storyBible.protagonist_ledger.reputatie && (
                <div>
                  <b className="laramono" style={{ color: t.green }}>⭐ REPUTATION</b>
                  <div style={{ marginTop: 4 }}>{storyBible.protagonist_ledger.reputatie}</div>
                </div>
              )}
              {storyBible.protagonist_ledger.obligatiuni?.length > 0 && (
                <div>
                  <b className="laramono" style={{ color: t.green }}>⚖️ OBLIGATIONS IN YOUR NAME</b>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{storyBible.protagonist_ledger.obligatiuni.map((o: any, i: any) => <li key={i}>{o}</li>)}</ul>
                </div>
              )}
              {storyBible.npcs_secundari?.length > 0 && (
                <div style={{ marginTop: 10, padding: 10, background: t.panel, border: `1px solid ${t.border}`, borderRadius: 4 }}>
                  <b className="laramono" style={{ color: t.gold }}>👥 NPC-URI SECUNDARE IMPORTANTE</b>
                  {storyBible.npcs_secundari.map((s: any, i: any) => (
                    <div key={i} style={{ marginTop: 6, fontSize: 13 }}>
                      <b>{s.nume}{s.rol ? ` (${s.rol})` : ""}</b>
                      {s.dispozitie && <div style={{ color: t.textDim }}> disposition: {s.dispozitie}</div>}
                      {s.stadiu && <div style={{ color: t.textDim }}> stadiu: {s.stadiu}</div>}
                      {s.incredere && <div style={{ color: t.textDim }}> trust: {s.incredere}</div>}
                      {s.locatie && <div style={{ color: t.textDim }}> location: {s.locatie}</div>}
                      {s.relatie && <div style={{ color: t.textDim }}> relationship: {s.relatie}</div>}
                      {s.secrete?.length > 0 && <div style={{ color: t.textDim }}> secrete: {s.secrete.join("; ")}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
        )}

        {messages.map((msg: any, index: any) => {
          const isPlayer = msg.role === "user" || msg.role === "player";
          return (
            <div key={index} style={{
              padding: "16px 18px",
              background: isPlayer ? t.bubblePlayer : t.bubbleDm,
              borderLeft: isPlayer ? `4px solid ${t.green}` : `4px solid ${t.gold}`,
              borderTop: `1px solid ${t.borderFaint}`,
              borderRight: `1px solid ${t.borderFaint}`,
              borderBottom: `1px solid ${t.borderFaint}`,
              borderRadius: "0 6px 6px 0",
            }}>
              <div className="laramono" style={{ fontSize: 11, color: isPlayer ? t.green : t.gold, marginBottom: 6, letterSpacing: "0.1em" }}>
                {isPlayer ? `👤 ${characterName || "Player"}` : "🧙‍♂️ DUNGEON MASTER"}
              </div>
              <div style={{ fontSize: 15, lineHeight: 1.7, color: isPlayer ? t.textPlayer : t.text, whiteSpace: "pre-wrap" }}>
                {msg.text}
              </div>
            </div>
          );
        })}

        {loading && (
          <div style={{ padding: "14px 18px", background: t.bubbleDm, borderLeft: `4px solid ${t.gold}`, borderRadius: "0 6px 6px 0" }}>
            <span className="laramono" style={{ fontSize: 12, color: t.gold }}>
              🧙‍♂️ Game Master is thinking of the story continuation…
            </span>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {error && (
        <div style={{ border: `1px solid ${t.danger}`, background: t.dangerBg, color: t.dangerText, padding: "10px 14px", marginBottom: 16, fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* FORMULAR INTRODUCERE TEXT */}
      {voiceHint && (
        <div style={{ marginBottom: 8, fontSize: 12, color: t.gold }}>
          🎙️ {voiceHint}
        </div>
      )}
      <div style={{ display: "flex", gap: 10 }}>
        {sttSupported && (
          <button onClick={toggleDictation} disabled={loading} className="laramono"
            title={listening ? "Stop dictation" : "Dictate — the text lands in the box, you send it."}
            style={{
              background: listening ? t.danger : t.panel,
              color: listening ? "#fff" : t.textDim,
              border: `1px solid ${listening ? t.danger : t.borderSoft}`,
              padding: "0 14px",
              fontSize: 16,
              cursor: loading ? "wait" : "pointer",
              animation: listening ? "pragma-pulse 1.2s infinite" : undefined,
            }}>
            {listening ? "⏹" : "🎙️"}
          </button>
        )}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={listening ? "Listening… speak now" : campaign.mode === "sandbox" ? "Write what you do, say, or where you go... (Enter to send)" : "Write what you do or say... (Enter to send)"}
          rows={3}
          style={{
            flex: 1,
            background: t.panel,
            color: t.text,
            border: `1px solid ${listening ? t.danger : t.border}`,
            padding: "12px 14px",
            fontSize: 14,
            fontFamily: "inherit",
            resize: "vertical",
          }}
        />
        <button
          onClick={send}
          disabled={loading || !input.trim()}
          className="laramono"
          style={{
            background: loading || !input.trim() ? t.border : t.danger,
            color: t.text,
            border: `1px solid ${t.gold}`,
            padding: "0 22px",
            fontSize: 12,
            letterSpacing: "0.1em",
            fontWeight: 600,
          }}
        >
          TRIMITE
        </button>
      </div>
    </div>
  );
}
import React, { useEffect, useState, useContext, useRef } from "react";
import { ThemeContext } from "../lib/uiTheme";
import { postJsonRetry } from "../lib/clientFetch";
import { parseChronicle } from "../lib/prompt";
import { chronicleFingerprint, isChronicleFresh, sanitizeSavedChronicle, SavedChronicle } from "../lib/storyMemory";
import {
  chronicleToMarkdown,
  chronicleToPrintHtml,
  downloadFile,
} from "../lib/exporters";

// Cronica campaniei (26 august 2026): panoul care cere cronicarului AI
// chronicles the current session and offers .md / PDF / copy export. Opens
// from the "📜 CHRONICLE" button in GameSection; session data comes from parent.
// Chronicle content comes in English from pipeline; labels are EN.
//
// Chronicle persists in campaign save — on open, if transcript hash
// is unchanged, shows saved version instantly (zero AI cost) with
// regenerate button; final merge comes via SSE
// (`/api/chronicle-stream`) with fallback to `/api/chronicle`; when
// huge sessions drop messages during sampling, the UI says so explicitly.

interface Chronicle {
  title: string;
  body: string;
}

export default function ChroniclePanel({
  campaign,
  characterLabel,
  centralName,
  npcMode,
  maturity,
  messages,
  initialChronicle,
  onSaved,
  onClose,
}: {
  campaign: any;
  characterLabel: string;
  centralName?: string;
  npcMode?: boolean;
  maturity?: unknown;
  messages: Array<{ role: string; text: string }>;
  initialChronicle?: SavedChronicle | null;
  onSaved?: (c: SavedChronicle) => void;
  onClose: () => void;
}) {
  const t = useContext(ThemeContext);
  const [chronicle, setChronicle] = useState<Chronicle | null>(null);
  const [loading, setLoading] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState("");
  const [omitted, setOmitted] = useState(0);
  const [parts, setParts] = useState(0);
  const [fromCache, setFromCache] = useState(false);
  const [copied, setCopied] = useState(false);
  const [progress, setProgress] = useState("");
  const fetchedRef = useRef(false);

  const fp = chronicleFingerprint(messages);
  const saved = sanitizeSavedChronicle(initialChronicle);
  const fresh = isChronicleFresh(saved, messages);

  async function fetchChronicle(regenerate: boolean) {
    if (!regenerate && fresh && saved) {
      // P2+P3: unchanged transcript -> saved version, instant, no quota.
      setChronicle({ title: saved.title, body: saved.body });
      setModel(saved.model || "");
      setOmitted(0);
      setParts(0);
      setFromCache(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setStreaming(false);
    setError("");
    setProgress("");
    setFromCache(false);
    setOmitted(0);
    setParts(0);
    const body = {
      campaign,
      characterName: characterLabel,
      centralName,
      npcMode,
      messages,
      maturity,
    };
    // P4: first SSE (token by token), then fallback to classic JSON route.
    let got = false;
    try {
      const res = await fetch("/api/chronicle-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(280000),
      });
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let acc = "";
        let prov = "";
        let omittedN = 0;
        setLoading(false);
        setStreaming(true);
        setChronicle({ title: "", body: "" });
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw) continue;
            try {
              const obj = JSON.parse(raw);
              if (obj.token) {
                acc += obj.token;
                setChronicle(parseChronicleSafe(acc));
              }
              if (obj.progress) setProgress(String(obj.progress));
              if (obj.error) throw new Error(obj.error);
              if (obj.done) {
                if (obj.provider) prov = obj.provider;
                if (typeof obj.omittedMessages === "number") omittedN = obj.omittedMessages;
                if (obj.text) acc = obj.text;
                got = true;
              }
            } catch (e) {
              if ((e as Error).message && !/JSON/.test((e as Error).message)) throw e;
            }
          }
        }
        if (acc.trim()) {
          const parsed = parseChronicleSafe(acc);
          setChronicle(parsed);
          setModel(prov);
          setOmitted(omittedN);
          persist(parsed, prov);
          got = true;
        }
      }
    } catch {
      // silent fallback to JSON below
    }
    if (!got) {
      try {
        setStreaming(false);
        setLoading(true);
        const result = await postJsonRetry("/api/chronicle", body, {
          retries: 1,
          onWait: (s) => setError(`⏳ Rate limit hit — retrying in ${s}s…`),
        });
        const data: any = result.data;
        if (!result.ok || !data) throw new Error(data?.error || `Eroare server (${result.status})`);
        setChronicle(data.chronicle);
        setModel(data.model || "");
        if (typeof data.omittedMessages === "number") setOmitted(data.omittedMessages);
        if (typeof data.partsUsed === "number") setParts(data.partsUsed);
        persist(data.chronicle, data.model || "");
      } catch (e) {
        setError((e as Error).message || "Eroare la scrierea cronicii.");
      } finally {
        setLoading(false);
        setStreaming(false);
      }
    } else {
      setLoading(false);
      setStreaming(false);
    }
  }

  function parseChronicleSafe(acc: string): Chronicle {
    try {
      return parseChronicle(acc);
    } catch {
      return { title: "", body: acc };
    }
  }

  function persist(c: Chronicle | null, prov: string) {
    if (!c || !c.body.trim() || !onSaved) return;
    try {
      onSaved({
        title: c.title || "The session chronicle",
        body: c.body,
        messages: fp.count,
        tail: fp.tail,
        model: prov || undefined,
        updatedAt: new Date().toISOString(),
      });
    } catch {}
  }

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    fetchChronicle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function safeFilename() {
    const base = String(campaign?.title || "cronica").replace(/[^\w\- ]+/g, "").trim() || "cronica";
    return `${base}-cronica`;
  }

  function exportMarkdown() {
    if (!chronicle) return;
    downloadFile(
      `${safeFilename()}.md`,
      chronicleToMarkdown(campaign, chronicle, characterLabel, model),
      "text/markdown;charset=utf-8"
    );
  }

  function exportPdf() {
    if (!chronicle) return;
    const win = window.open("", "_blank");
    if (!win) {
      setError("Browser-ul a blocat fereastra de tipar — permite pop-up-uri pentru acest site.");
      return;
    }
    win.document.write(chronicleToPrintHtml(campaign, chronicle, characterLabel));
    win.document.close();
  }

  async function copyText() {
    if (!chronicle) return;
    try {
      await navigator.clipboard.writeText(
        chronicleToMarkdown(campaign, chronicle, characterLabel, model)
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <div style={{ background: t.panel, border: `1px solid ${t.gold}`, borderRadius: 6, padding: "20px 22px", marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, margin: "0 0 4px", color: t.textBright }}>
            📖 CAMPAIGN CHRONICLE — the session so far
          </h3>
          <p style={{ fontSize: 13, color: t.textMuted, margin: "0" }}>
            Story written by the chronicler, ready for .md or PDF export.
          </p>
        </div>
        <button onClick={onClose} className="laramono" title="Close panel"
          style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "6px 10px", fontSize: 11 }}>
          ✕ CLOSE
        </button>
      </div>

      {loading && (
        <div style={{ marginTop: 16, padding: "14px 16px", background: t.detailsBg, border: `1px solid ${t.borderSoft}`, borderRadius: 4 }}>
          <span className="laramono" style={{ fontSize: 12, color: t.gold }}>
            ✍️ The chronicler writes the session story… may take up to a minute.
          </span>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 16, border: `1px solid ${t.danger}`, background: t.dangerBg, color: t.dangerText, padding: "10px 14px", fontSize: 13 }}>
          {error}
        </div>
      )}

      {omitted > 0 && !loading && (
        <div className="laramono" style={{ marginTop: 12, fontSize: 11, color: t.textMuted, border: `1px dashed ${t.borderSoft}`, borderRadius: 4, padding: "8px 12px" }}>
          ⚠️ Very long session — {omitted} {omitted === 1 ? "middle message was omitted" : "middle messages were omitted"} during sampling. Beginning and end are intact.
        </div>
      )}

      {chronicle && (chronicle.title || chronicle.body) && !loading && (
        <>
          {fromCache && (
            <div className="laramono" style={{ marginTop: 12, fontSize: 11, color: t.greenText }}>
              💾 Saved version — unchanged transcript, zero AI cost.
            </div>
          )}
          <div style={{ marginTop: 16, background: t.detailsBg, border: `1px solid ${t.borderSoft}`, borderRadius: 4, padding: "18px 20px", maxHeight: 420, overflowY: "auto" }}>
            {streaming && (
              <div className="laramono" style={{ fontSize: 11, color: t.gold, marginBottom: 8 }}>
                ✍️ se scrie… {progress}
              </div>
            )}
            {chronicle.title && (
              <h4 style={{ fontFamily: "'Cormorant Garamond', serif", fontStyle: "italic", fontSize: 21, margin: "0 0 12px", color: t.goldBright }}>
                {chronicle.title}
              </h4>
            )}
            <div style={{ fontSize: 15, lineHeight: 1.75, color: t.text, whiteSpace: "pre-wrap" }}>
              {chronicle.body}
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 14 }}>
            <button onClick={exportMarkdown} className="laramono"
              style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "7px 14px", fontSize: 11, letterSpacing: "0.08em" }}>
              📄 DOWNLOAD .MD
            </button>
            <button onClick={exportPdf} className="laramono"
              style={{ background: t.successBg, color: t.greenText, border: `1px solid ${t.green}`, padding: "7px 14px", fontSize: 11, letterSpacing: "0.08em" }}>
              🖨️ PDF (PRINT)
            </button>
            <button onClick={copyText} className="laramono"
              style={{ background: t.btnTertiary, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "7px 14px", fontSize: 11, letterSpacing: "0.08em" }}>
              {copied ? "✓ COPIED" : "📋 COPY"}
            </button>
            <button onClick={() => fetchChronicle(true)} className="laramono" title="Scrie din nou cronica din transcriptul curent"
              style={{ background: t.panel, color: t.gold, border: `1px solid ${t.gold}`, padding: "7px 14px", fontSize: 11, letterSpacing: "0.08em" }}>
              🔄 REGENERATE
            </button>
            {model && (
              <span className="laramono" style={{ fontSize: 11, color: t.textMuted }}>
                ⚙ written by {model}{parts > 1 ? ` · ${parts} parts` : ""}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

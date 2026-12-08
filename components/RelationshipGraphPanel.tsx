import React, { useMemo, useState, useContext } from "react";
import { ThemeContext } from "../lib/uiTheme";
import {
  buildRelationshipGraph,
  classifySentiment,
  type GraphNode,
  type Sentiment,
} from "../lib/relationshipGraph";

// NPC relationship graph: hand-drawn SVG, zero libraries. You
// stay in the center, NPCs on a circle around you, curved edges colored
// by relationship sentiment (from bible or campaign sheet). Click a node
// = detalii. Culorile vin exclusiv din tokenii temei.

const SENTIMENT_COLORS = {
  positive: "green",
  negative: "danger",
  romantic: "goldBright",
  neutral: "borderSoft",
} as const;

const SENTIMENT_LABELS: Record<Sentiment, string> = {
  positive: "Positive",
  negative: "Tense",
  romantic: "Romantic",
  neutral: "Neutral",
};

export default function RelationshipGraphPanel({
  campaign,
  bible,
  npcMode,
  characterLabel,
  centralNpc,
  onClose,
}: {
  campaign: any;
  bible?: any;
  npcMode?: boolean;
  characterLabel: string;
  centralNpc?: { name?: string; role?: string; personality?: string } | null;
  onClose: () => void;
}) {
  const t = useContext(ThemeContext);
  const [selectedId, setSelectedId] = useState<string>("__player");

  const graph = useMemo(
    () => buildRelationshipGraph({ campaign, bible, npcMode, playerLabel: characterLabel, centralNpc }),
    [campaign, bible, npcMode, characterLabel, centralNpc]
  );

  const W = 800;
  const H = 480;
  const CX = W / 2;
  const CY = H / 2;
  const RX = 290;
  const RY = 175;

  const npcNodes = graph.nodes.filter((n) => n.type === "npc");
  const positionFor = (node: GraphNode, index: number) => {
    if (node.type === "central") return { x: CX, y: CY - 120 };
    // player already in center; rest on ellipse, starting from top
    const i = index - (npcMode && centralNpc?.name ? 1 : 0);
    const total = Math.max(npcNodes.length, 1);
    const angle = (-90 + (360 / total) * i) * (Math.PI / 180);
    return { x: CX + RX * Math.cos(angle), y: CY + RY * Math.sin(angle) };
  };

  const positions = new Map<string, { x: number; y: number }>();
  positions.set("__player", { x: CX, y: CY });
  graph.nodes.forEach((n) => {
    if (n.type === "npc") {
      const idx = graph.nodes.filter((m) => m.type !== "player").indexOf(n);
      positions.set(n.id, positionFor(n, idx));
    } else if (n.type === "central") {
      positions.set(n.id, positionFor(n, -1));
    }
  });

  const selected = graph.nodes.find((n) => n.id === selectedId) || graph.nodes[0];
  const colorOf = (s: Sentiment) => String((t as any)[SENTIMENT_COLORS[s]]);
  const strokeOf = (n: GraphNode) =>
    n.type === "player" ? t.goldBright : n.type === "central" ? t.gold : t.borderSoft;

  return (
    <div style={{ background: t.panel, border: `1px solid ${t.gold}`, borderRadius: 6, padding: "20px 22px", marginBottom: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 22, margin: "0 0 4px", color: t.textBright }}>
            🕸️ RELATIONSHIP GRAPH — who's who in your story
          </h3>
          <p style={{ fontSize: 13, color: t.textMuted, margin: "0" }}>
            Click a node for details. Line color = relationship tone.
          </p>
        </div>
        <button onClick={onClose} className="laramono" title="Close graph"
          style={{ background: t.panel, color: t.textDim, border: `1px solid ${t.borderSoft}`, padding: "6px 10px", fontSize: 11 }}>
          ✕ CLOSE
        </button>
      </div>

      {/* LEGEND */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 12, fontSize: 12, color: t.textDim }}>
        {(Object.keys(SENTIMENT_LABELS) as Sentiment[]).map((s) => (
          <span key={s} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 22, height: 3, background: colorOf(s), display: "inline-block", borderRadius: 2 }} />
            {SENTIMENT_LABELS[s]}
          </span>
        ))}
      </div>

      {npcNodes.length === 0 && !graph.nodes.some((n) => n.type === "central") ? (
        <div style={{ marginTop: 16, padding: "18px", textAlign: "center", background: t.detailsBg, borderRadius: 4, color: t.textMuted, fontSize: 14 }}>
          The campaign has no NPCs yet — keep playing and they will appear here.
        </div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", marginTop: 8 }} role="img" aria-label="Relationship graph with NPCs">
          {/* MUCHII */}
          {graph.edges.map((e, i) => {
            const a = positions.get(e.from);
            const b = positions.get(e.to);
            if (!a || !b) return null;
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.max(Math.hypot(dx, dy), 1);
            const off = ((i % 2 === 0 ? 1 : -1) * Math.min(36, len * 0.18));
            const cx = mx - (dy / len) * off;
            const cy = my + (dx / len) * off;
            return (
              <path key={`${e.from}-${e.to}-${i}`}
                d={`M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`}
                fill="none" stroke={colorOf(e.sentiment)} strokeWidth={2.4}
                strokeOpacity={0.85} strokeLinecap="round">
                <title>{`${e.from === "__player" ? "" : ""}${e.label || SENTIMENT_LABELS[e.sentiment]} (${SENTIMENT_LABELS[e.sentiment]})`}</title>
              </path>
            );
          })}
          {/* NODURI */}
          {graph.nodes.map((n) => {
            const p = positions.get(n.id)!;
            const isSel = selected?.id === n.id;
            return (
              <g key={n.id} onClick={() => setSelectedId(n.id)} style={{ cursor: "pointer" }}>
                <title>{`${n.label}${n.relation ? ` — ${n.relation}` : ""}`}</title>
                {n.type === "player" && (
                  <circle cx={p.x} cy={p.y} r={32} fill="none" stroke={strokeOf(n)} strokeWidth={1.4} strokeDasharray="4 4" opacity={0.7} />
                )}
                <circle cx={p.x} cy={p.y} r={isSel ? 28 : 25}
                  fill={isSel ? strokeOf(n) : t.detailsBg}
                  stroke={strokeOf(n)}
                  strokeWidth={n.type === "central" ? 3.2 : 2.2} />
                <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize={11}
                  fill={isSel ? t.bg : t.textBright}
                  style={{ pointerEvents: "none", fontWeight: 600 }}>
                  {n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      {/* DETALII NOD SELECTAT */}
      {selected && (
        <div style={{ marginTop: 10, background: t.detailsBg, border: `1px solid ${t.borderSoft}`, borderRadius: 4, padding: "12px 16px" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <b style={{ color: t.textBright, fontSize: 16 }}>{selected.label}</b>
            {selected.type === "player" && <span className="laramono" style={{ fontSize: 11, color: t.green }}>TU</span>}
            {selected.type === "central" && <span className="laramono" style={{ fontSize: 11, color: t.gold }}>NPC CENTRAL</span>}
            {selected.role && <span style={{ fontSize: 13, color: t.textMuted }}>{selected.role}</span>}
          </div>
          {selected.personality && (
            <div style={{ fontSize: 13, color: t.text, marginTop: 6 }}>{selected.personality}</div>
          )}
          {selected.relation && (
            <div style={{ fontSize: 13, color: t.textDim, marginTop: 6 }}>
              <b style={{ color: colorOf(classifySentiment(selected.relation)) }}>Relationship:</b> {selected.relation}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

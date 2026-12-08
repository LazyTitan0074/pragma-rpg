// NPC relationship graph: pure graph construction logic
// nodes (you, central NPC in NPC mode, campaign NPCs and those
// appearing in play, from bible) + edges colored by relationship sentiment.
// SVG rendering lives in components/RelationshipGraphPanel.tsx.

export type Sentiment = "positive" | "negative" | "romantic" | "neutral";

export interface GraphNode {
  id: string;
  label: string;
  type: "player" | "central" | "npc";
  role?: string;
  personality?: string;
  relation?: string;
}

export interface GraphEdge {
  from: string;
  to: string;
  sentiment: Sentiment;
  label: string;
}

export interface RelationshipGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// English keywords plus legacy Romanian keywords, so older saves still classify correctly.
const ROMANTIC = [
  "love", "loves", "romance", "romantic", "attraction", "attracted", "desire",
  "flirt", "passion", "crush",
  "iubire", "iubește", "iubeste", "romanță", "romanta", "atracție", "atractie", "flirtuiește", "pasiune",
];
const NEGATIVE = [
  "enemy", "rival", "hostile", "hates", "hate", "distrust", "betray",
  "suspici", "vengeance", "resent", "fears", "contempt", "feud",
  "inamic", "dușman", "dusman", "ură", "ura", "neîncredere", "necredere", "trădare", "tradare", "suspec", "răzbunare", "razbunare", "tensiune", "teamă", "frică", "frica",
];
const POSITIVE = [
  "ally", "friend", "loyal", "trust", "trusts", "protect", "mentor",
  "respects", "respect", "grateful", "fond", "close", "confidant",
  "warm", "warming", "soften", "closer", "cares", "proud",
  "prieten", "aliat", "loial", "încredere", "incredere", "protejează", "protejeaza", "mentor", "respectă", "respecta", "recunoscător", "recunoscator", "apropiat", "căldură", "caldura", "se deschide",
];

/** Heuristic classification by keywords; romantic > negative > positive > neutral. */
export function classifySentiment(text: unknown): Sentiment {
  const s = String(text || "").toLowerCase();
  if (!s.trim()) return "neutral";
  const has = (list: string[]) => list.some((k) => s.includes(k));
  if (has(ROMANTIC)) return "romantic";
  if (has(NEGATIVE)) return "negative";
  if (has(POSITIVE)) return "positive";
  return "neutral";
}

const normName = (v: unknown): string =>
  String(v || "").trim().toLowerCase().replace(/\s+/g, " ");

const slug = (v: unknown): string =>
  String(v || "")
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "npc";

const MAX_NPCS = 12;

/**
 * Builds graph from campaign + bible. Bible relationships (newer)
 * override campaign sheet for same name; NPCs appearing
 * only in bible enter graph as new nodes.
 */
export function buildRelationshipGraph({
  campaign,
  bible,
  npcMode,
  playerLabel,
  centralNpc,
}: {
  campaign?: Record<string, unknown> | null;
  bible?: Record<string, unknown> | null;
  npcMode?: boolean;
  playerLabel?: string;
  centralNpc?: { name?: unknown; role?: unknown; personality?: unknown } | null;
}): RelationshipGraphData {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const byKey = new Map<string, GraphNode>();

  const player: GraphNode = {
    id: "__player",
    label: String(playerLabel || "").trim() || "Tu",
    type: "player",
  };
  nodes.push(player);

  // Central NPC (NPC mode): active sheet is the DM's main character.
  const centralName = String(centralNpc?.name || "").trim();
  let centralId: string | null = null;
  if (npcMode && centralName) {
    centralId = "__central";
    const central: GraphNode = {
      id: centralId,
      label: centralName,
      type: "central",
      role: String(centralNpc?.role || "").trim(),
      personality: String(centralNpc?.personality || "").trim(),
      relation: "",
    };
    nodes.push(central);
    byKey.set(normName(centralName), central);
  }

  // NPC-urile din campanie.
  const campaignNpcs = Array.isArray(campaign?.npcs)
    ? (campaign.npcs as Array<Record<string, unknown>>)
    : [];
  for (const n of campaignNpcs.slice(0, MAX_NPCS)) {
    const name = String(n?.name || "").trim();
    if (!name) continue;
    const key = normName(name);
    if (byKey.has(key)) continue;
    const relation =
      String(
        n?.connection || n?.connection_to_lara || n?.connection_to_character || ""
      ).trim();
    const node: GraphNode = {
      id: `npc-${slug(name)}`,
      label: name,
      type: "npc",
      role: String(n?.role || "").trim(),
      personality: String(n?.personality || "").trim(),
      relation,
    };
    nodes.push(node);
    byKey.set(key, node);
  }

  // Bible: updated relationships for existing names + new NPCs appearing in play.
  const bibleNpcs = Array.isArray(bible?.npcs)
    ? (bible.npcs as Array<Record<string, unknown>>)
    : [];
  for (const b of bibleNpcs) {
    const name = String(b?.nume || b?.name || "").trim();
    if (!name) continue;
    const key = normName(name);
    const existing = byKey.get(key);
    if (existing && existing.type === "npc") {
      const rel = String(b?.relatie || "").trim();
      if (rel) existing.relation = rel;
      continue;
    }
    if (nodes.length - 1 >= MAX_NPCS) continue; // readable cap (excluding player/central)
    const node: GraphNode = {
      id: `npc-${slug(name)}`,
      label: name,
      type: "npc",
      role: String(b?.cine || "").trim(),
      personality: "",
      relation: String(b?.relatie || "").trim(),
    };
    nodes.push(node);
    byKey.set(key, node);
  }

  // Edges: you <-> each NPC; in NPC mode also the special you <-> central NPC link.
  for (const node of nodes) {
    if (node.type !== "npc") continue;
    edges.push({
      from: player.id,
      to: node.id,
      sentiment: classifySentiment(node.relation),
      label: node.relation || "",
    });
  }
  if (centralId) {
    const central = nodes.find((n) => n.id === centralId)!;
    const mood = String(
      (bible?.npc_central as Record<string, unknown> | undefined)?.dispozitie || ""
    ).trim();
    central.relation = mood || central.relation;
    edges.push({
      from: centralId,
      to: player.id,
      sentiment: classifySentiment(mood),
      label: mood,
    });
  }

  return { nodes, edges };
}

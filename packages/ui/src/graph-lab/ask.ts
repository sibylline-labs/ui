/**
 * Pragma 2.0 graph questions: each answers in crisp rows over the unfolded scene, lighting its
 * evidence on the canvas on hover/click. Counts appear once per row (in the right-hand tabular
 * figure column) rather than duplicated in the row text. Pure and client-safe.
 */
import type { LabEdge, LabNode, NodeKind } from "./model.ts";
import { objectsLens, secretsLens, triageLens, trustLens } from "./ask-trust.ts";
import { strandedBy } from "./dominators.ts";
import { doorReach, reachFocus, surface } from "./doors.ts";
import { QUESTION_IDS, type QuestionId } from "./question-ids.ts";
import { append, asLabel, type GraphIndex, KIND_PLURAL, KIND_WORD, type Reach, type Scene, TYPE_WORD } from "./scene.ts";
import { list, nameOf, plural } from "./text.ts";
import { evaluateTrustPosture } from "./trust.ts";

export { QUESTION_IDS, type QuestionId };

export type Tone = "neutral" | "risk" | "warn" | "ok" | "muted";

export type Row = {
  readonly id: string;
  readonly text: string;
  readonly detail?: string | undefined;
  readonly tone: Tone;
  readonly figure?: string | undefined;
  readonly nodes: readonly string[];
  readonly edges: readonly string[];
  readonly cut?: readonly string[] | undefined;
  readonly lost?: readonly string[] | undefined;
  readonly select?: string | undefined;
  readonly selectEdge?: string | undefined;
  readonly flag?: string | undefined;
  readonly action?: { readonly label: string; readonly text: string } | undefined;
};

export type Section = {
  readonly heading?: string | undefined;
  readonly rows: readonly Row[];
  readonly note?: string | undefined;
  readonly touchNote?: string | undefined;
};

/** Questions that read doors; offered when the estate holds at least one `door` node. */
export const DOOR_QUESTIONS: ReadonlySet<QuestionId> = new Set<QuestionId>(["surface", "reach"]);

/** Questions that inspect object state machines; offered when the estate holds an `obj` node. */
export const OBJECT_QUESTIONS: ReadonlySet<QuestionId> = new Set<QuestionId>(["objects"]);

export type AskContext = {
  readonly idx: GraphIndex;
  readonly scene: Scene;
  readonly target: string | null;
  readonly reachTarget?: string | null | undefined;
  readonly githubOwner?: string | null | undefined;
};

export function askText(
  id: QuestionId,
  idx: GraphIndex,
  scene: Scene,
  target: string | null,
  reachTarget: string | null = null,
): string {
  const root = scene.root === null ? null : nameOf(idx, scene.root);
  const peer = target === null || target === scene.root ? null : target;
  const t = peer === null ? "…" : nameOf(idx, peer);
  const dir = scene.reach.query.dir;
  switch (id) {
    case "relies":
      if (root === null) return "What's in this estate?";
      return dir === "in" ? `Who calls or reads ${root}?` : dir === "out" ? `What does ${root} call or read?` : `What surrounds ${root}?`;
    case "trust":
      return "How is every call anchored, and what can self-forge?";
    case "triage":
      return "Which trust alarms or gaps need attention first?";
    case "secrets":
      return "Who holds each secret, and what is its blast radius?";
    case "surface":
      return "What is exposed, and who can call each door?";
    case "reach": {
      const at = reachFocus({ idx, scene, target, reachTarget });
      return at === null ? "Which external doors reach a service?" : `Which external doors reach ${nameOf(idx, at)}?`;
    }
    case "objects":
      return "Which object states are minted, orphaned, or derived?";
    case "path":
      return `How does ${root ?? "…"} reach ${t}?`;
    case "share":
      return `What do ${root ?? "…"} and ${t} both rely on?`;
    case "spof":
      return "Which one node or seam holds up the most?";
    case "govern":
      return "What isn't stated or observed yet?";
    case "drift":
      return "What's drifting?";
    case "flags":
      return "Which guard flags close seams in this view?";
  }
}

export function reachable(reach: Reach, opts: { without?: string; cut?: ReadonlySet<string> } = {}): Set<string> {
  const root = reach.query.root;
  if (root === null) return new Set(reach.depth.keys());
  const seen = new Set<string>([root]);
  for (const step of reach.query.dir === "both" ? (["out", "in"] as const) : ([reach.query.dir] as const)) {
    const adj = new Map<string, string[]>();
    for (const e of reach.edges) {
      if (opts.cut?.has(e.id)) continue;
      const [a, b] = step === "out" ? [e.from, e.to] : [e.to, e.from];
      append(adj, a, b);
    }
    const queue = [root];
    let head = 0;
    const local = new Set([root]);
    while (head < queue.length) {
      const cur = queue[head++] as string;
      for (const n of adj.get(cur) ?? []) {
        if (n === opts.without || local.has(n)) continue;
        local.add(n);
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const TYPE_VERB_PLURAL: Readonly<Record<keyof typeof TYPE_WORD, string>> = {
  calls: "call",
  reads: "read",
};

function estate(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const ids = [...scene.reach.depth.keys()];
  const byKind = new Map<NodeKind, string[]>();
  for (const id of ids) {
    const k = idx.nodes.get(id)?.kind;
    if (k) append(byKind, k, id);
  }
  const kinds: Row[] = [...byKind].map(([k, members]) => ({
    id: `kind:${k}`,
    text: asLabel(members.length === 1 ? KIND_WORD[k] : KIND_PLURAL[k]),
    detail: list(members.map((m) => nameOf(idx, m)), 5),
    tone: k === "secret" ? "warn" : "neutral",
    figure: String(members.length),
    nodes: members,
    edges: [],
  }));
  const inbound = new Map<string, LabEdge[]>();
  const degree = new Map<string, number>();
  for (const e of scene.reach.edges) {
    if (e.type === "calls") append(inbound, e.to, e);
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const hubs: Row[] = [...inbound]
    .toSorted((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([id, es]) => ({
      id: `called:${id}`,
      text: nameOf(idx, id),
      detail: `Called by ${list(es.map((e) => `${nameOf(idx, e.from)}${e.via ? ` (${e.via})` : ""}`), 3)}`,
      tone: "neutral",
      figure: plural(es.length, "caller"),
      nodes: [id, ...es.map((e) => e.from)],
      edges: es.map((e) => e.id),
      select: id,
    }));
  const connected = [...degree]
    .filter(([id]) => idx.nodes.get(id)?.kind === "svc")
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([id, n]): Row => {
      const es = scene.reach.edges.filter((e) => e.from === id || e.to === id);
      return {
        id: `hub:${id}`,
        text: nameOf(idx, id),
        tone: "neutral",
        figure: plural(n, "seam"),
        nodes: [id, ...es.flatMap((e) => [e.from, e.to])],
        edges: es.map((e) => e.id),
        select: id,
      };
    });
  return [
    { heading: "What's here", rows: kinds },
    { heading: "Most called", rows: hubs, note: hubs.length === 0 ? "No calls seams in view." : undefined },
    { heading: "Most connected services", rows: connected, note: "Select any node to inspect or walk the graph from it." },
  ];
}

function hopRows(ctx: AskContext, side: 1 | -1): Row[] {
  const { idx, scene } = ctx;
  const root = scene.root as string;
  const reach = scene.reach;
  const first = reach.edges.filter((e) => (side === 1 ? e.from === root : e.to === root) && reach.side.get(side === 1 ? e.to : e.from) === side);
  const groups = new Map<string, LabEdge[]>();
  for (const e of first) {
    const other = side === 1 ? e.to : e.from;
    const kind = idx.nodes.get(other)?.kind ?? "svc";
    append(groups, `${e.type}|${kind}`, e);
  }
  const rows: Row[] = [...groups].map(([key, es]) => {
    const [type, kind] = key.split("|") as [LabEdge["type"], NodeKind];
    const others = es.map((e) => (side === 1 ? e.to : e.from));
    const singular = others.length === 1;
    const verb = capital(TYPE_WORD[type]);
    const noun = singular ? KIND_WORD[kind] : KIND_PLURAL[kind];
    const incomingVerb = singular ? TYPE_WORD[type] : TYPE_VERB_PLURAL[type];
    return {
      id: `hop1:${side}:${key}`,
      text: side === 1 ? `${verb} ${noun}` : `${asLabel(noun)} ${incomingVerb} it`,
      detail: list(es.map((e) => `${nameOf(idx, side === 1 ? e.to : e.from)}${e.via ? ` (${e.via})` : ""}`)),
      tone: kind === "secret" ? "warn" : "neutral",
      figure: String(others.length),
      nodes: [root, ...others],
      edges: es.map((e) => e.id),
    };
  });
  rows.sort((a, b) => Number(b.figure) - Number(a.figure));
  const further = new Map<number, string[]>();
  for (const [id, d] of reach.depth) {
    if (d < 2 || reach.side.get(id) !== side) continue;
    append(further, d, id);
  }
  for (const [d, ids] of [...further].toSorted((a, b) => a[0] - b[0])) {
    const kinds = new Map<NodeKind, number>();
    for (const id of ids) {
      const k = idx.nodes.get(id)?.kind;
      if (k) kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    const parts = [...kinds].toSorted((a, b) => b[1] - a[1]).map(([k, n]) => plural(n, KIND_WORD[k], KIND_PLURAL[k]));
    const chain = new Set<string>();
    const chainNodes = new Set<string>(ids);
    for (const id of ids) {
      let cur: string | undefined = id;
      while (cur !== undefined && cur !== root) {
        const p = reach.parent.get(cur);
        if (!p) break;
        chain.add(p.edge);
        chainNodes.add(p.node);
        cur = p.node;
      }
    }
    rows.push({
      id: `hop:${side}:${d}`,
      text: `${side === 1 ? "At" : "Back at"} hop ${d}: ${list(parts, 3)}`,
      tone: "muted",
      figure: String(ids.length),
      nodes: [...chainNodes],
      edges: [...chain],
    });
  }
  return rows;
}

function relies(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  if (scene.root === null) return estate(ctx);
  const dir = scene.reach.query.dir;
  const total = scene.reach.depth.size - 1;
  const sections: Section[] = [];
  if (dir !== "in") sections.push({ heading: "Calls & reads", rows: hopRows(ctx, 1) });
  if (dir !== "out") sections.push({ heading: "Called or read by", rows: hopRows(ctx, -1) });
  for (const s of sections) if (s.rows.length === 0) Object.assign(s, { note: "Nothing, through the seams in view." });
  sections.push({
    rows: [
      {
        id: "total",
        text: `${plural(total, "node")} in reach of ${nameOf(idx, scene.root)}, across ${plural(scene.reach.maxDepth, "hop")}`,
        tone: "muted",
        nodes: [...scene.reach.depth.keys()],
        edges: scene.reach.edges.map((e) => e.id),
      },
    ],
  });
  return sections;
}

const ROUTES_SHOWN = 8;

function routes(reach: Reach, target: string): { nodes: string[]; edges: LabEdge[] }[] {
  const root = reach.query.root as string;
  const found: { nodes: string[]; edges: LabEdge[] }[] = [];
  for (const step of reach.query.dir === "both" ? (["out", "in"] as const) : ([reach.query.dir] as const)) {
    const adj = new Map<string, LabEdge[]>();
    for (const e of reach.edges) append(adj, step === "out" ? e.from : e.to, e);
    let frontier: { nodes: string[]; edges: LabEdge[] }[] = [{ nodes: [root], edges: [] }];
    let budget = 4000;
    for (let len = 0; len < 8 && frontier.length > 0 && found.length < ROUTES_SHOWN && budget > 0; len++) {
      const next: typeof frontier = [];
      for (const r of frontier) {
        const last = r.nodes[r.nodes.length - 1] as string;
        for (const e of adj.get(last) ?? []) {
          const n = step === "out" ? e.to : e.from;
          if (r.nodes.includes(n)) continue;
          budget -= 1;
          const route = { nodes: [...r.nodes, n], edges: [...r.edges, e] };
          if (n === target) found.push(route);
          else next.push(route);
        }
      }
      frontier = next;
    }
  }
  return found.slice(0, ROUTES_SHOWN);
}

function path(ctx: AskContext): Section[] {
  const { idx, scene, target } = ctx;
  if (scene.root === null) {
    return [
      {
        rows: [],
        note: "Pick a root first: double-click a node, or choose one above.",
        touchNote: "Pick a root first: choose one above.",
      },
    ];
  }
  if (target === null || target === scene.root) {
    return [
      {
        rows: [],
        note: "Click a node on the canvas to trace the way to it.",
        touchNote: "Select a node on the graph to trace the way to it.",
      },
    ];
  }
  const rs = routes(scene.reach, target);
  if (rs.length === 0) return [{ rows: [], note: `No route from ${nameOf(idx, scene.root)} to ${nameOf(idx, target)} through the seams in view.` }];
  return [
    {
      heading: `${plural(rs.length, "route")}${rs.length === ROUTES_SHOWN ? " (shortest shown)" : ""}`,
      rows: rs.map((r, i) => ({
        id: `route:${i}`,
        text: r.nodes.map((n) => nameOf(idx, n)).join(" → "),
        detail: r.edges.map((e) => `${TYPE_WORD[e.type]}${e.via ? ` ${e.via}` : ""}`).join(" · "),
        tone: r.edges.some((e) => e.drift !== null) ? "risk" : "neutral",
        figure: plural(r.edges.length, "hop"),
        nodes: r.nodes,
        edges: r.edges.map((e) => e.id),
      })),
    },
  ];
}

function closure(idx: GraphIndex, reach: Reach, from: string): Map<string, string[]> {
  const q = reach.query;
  const via = new Map<string, string[]>([[from, []]]);
  const queue = [from];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    for (const e of idx.out.get(cur) ?? []) {
      if (!q.types.has(e.type) || via.has(e.to)) continue;
      const k = idx.nodes.get(e.to)?.kind;
      if (!k || !q.kinds.has(k)) continue;
      via.set(e.to, [...(via.get(cur) ?? []), e.id]);
      queue.push(e.to);
    }
  }
  return via;
}

function share(ctx: AskContext): Section[] {
  const { idx, scene, target } = ctx;
  if (scene.root === null) {
    return [
      {
        rows: [],
        note: "Pick a root first: double-click a node, or choose one above.",
        touchNote: "Pick a root first: choose one above.",
      },
    ];
  }
  if (target === null || target === scene.root) {
    return [
      {
        rows: [],
        note: "Click a second node on the canvas to compare it with the root.",
        touchNote: "Select a second node on the graph to compare it with the root.",
      },
    ];
  }
  const a = closure(idx, scene.reach, scene.root);
  const b = closure(idx, scene.reach, target);
  const both = [...a.keys()].filter((id) => b.has(id) && id !== scene.root && id !== target);
  if (both.length === 0) return [{ rows: [], note: `${nameOf(idx, scene.root)} and ${nameOf(idx, target)} rely on nothing in common.` }];
  const byKind = new Map<NodeKind, string[]>();
  for (const id of both) append(byKind, idx.nodes.get(id)?.kind ?? "svc", id);
  return [...byKind].map(([k, ids]) => ({
    heading: `${plural(ids.length, KIND_WORD[k], KIND_PLURAL[k])} in common`,
    rows: ids.map((id): Row => {
      const ea = a.get(id) ?? [];
      const eb = b.get(id) ?? [];
      const ends = [...ea, ...eb].flatMap((e) => {
        const s = idx.edges.get(e);
        return s ? [s.from, s.to] : [];
      });
      return {
        id: `share:${id}`,
        text: nameOf(idx, id),
        detail: `${ea.length === 1 ? "directly" : `${ea.length} hops`} from ${nameOf(idx, scene.root as string)} · ${eb.length === 1 ? "directly" : `${eb.length} hops`} from ${nameOf(idx, target)}`,
        tone: k === "secret" ? "warn" : "neutral",
        nodes: [id, scene.root as string, target, ...ends],
        edges: [...ea, ...eb],
        select: id,
      };
    }),
    note: "Read along every seam type in view, at any depth.",
  }));
}

function spof(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  if (scene.root === null) return [{ rows: [], note: "Pick a root first: a single point of failure is relative to what you start from." }];
  const all = reachable(scene.reach);
  const stranded = strandedBy(scene.reach, all);
  const nodeRows: Row[] = [];
  for (const v of all) {
    if (v === scene.root) continue;
    const lost = stranded.byNode.get(v) ?? [];
    if (lost.length === 0) continue;
    nodeRows.push({
      id: `spof:${v}`,
      text: nameOf(idx, v),
      detail: `Only path to ${list(lost.map((n) => nameOf(idx, n)), 3)}`,
      tone: lost.length >= 5 ? "risk" : "warn",
      figure: String(lost.length),
      nodes: [scene.root as string, v],
      edges: [],
      lost: [...lost],
      select: v,
    });
  }
  nodeRows.sort((a, b) => Number(b.figure) - Number(a.figure));
  const seamRows: Row[] = [];
  for (const e of scene.reach.edges) {
    const lost = stranded.byEdge.get(e.id) ?? [];
    if (lost.length < 2) continue;
    seamRows.push({
      id: `cut:${e.id}`,
      text: `${nameOf(idx, e.from)} ${TYPE_WORD[e.type]} ${nameOf(idx, e.to)}`,
      detail: `Strands ${list(lost.map((n) => nameOf(idx, n)), 3)}`,
      tone: lost.length >= 5 ? "risk" : "warn",
      figure: String(lost.length),
      nodes: [e.from, e.to],
      edges: [e.id],
      cut: [e.id],
      lost: [...lost],
    });
  }
  seamRows.sort((a, b) => Number(b.figure) - Number(a.figure));
  return [
    { heading: "Nodes", rows: nodeRows.slice(0, 8), note: nodeRows.length === 0 ? "Every node is reached more than one way." : undefined },
    {
      heading: "Seams",
      rows: seamRows.slice(0, 6),
      note: seamRows.length === 0 ? "No one seam strands more than a single node." : "Hover to preview the cut.",
      touchNote: seamRows.length === 0 ? undefined : "Select a seam to show the cut on the graph.",
    },
  ];
}

function govern(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const nodes = [...scene.reach.depth.keys()].map((id) => idx.nodes.get(id)).filter((n): n is LabNode => n !== undefined);
  const calls = scene.reach.edges.filter((e) => e.type === "calls");
  const rows: Row[] = [];
  const unanchored = calls.filter((e) => evaluateTrustPosture(e, idx).status === "alarm-unanchored");
  if (calls.length > 0) {
    rows.push({
      id: "unanchored",
      text: "Calls without trust_anchors or open.because",
      detail: `${plural(calls.length, "total calls seam")} in view.`,
      tone: unanchored.length > 0 ? "warn" : "ok",
      figure: String(unanchored.length),
      nodes: unanchored.flatMap((e) => [e.from, e.to]),
      edges: unanchored.map((e) => e.id),
    });
  }
  const externalRes = nodes.filter((n) => n.kind === "res" && n.probe !== undefined && n.observed !== true);
  if (externalRes.length > 0) {
    rows.push({
      id: "unobserved-anchors",
      text: "Unobserved external resource anchors",
      detail: list(externalRes.map((n) => n.name), 4),
      tone: "warn",
      figure: String(externalRes.length),
      nodes: externalRes.map((n) => n.id),
      edges: [],
    });
  }
  const siteless = nodes.filter((n) => n.site === undefined);
  if (nodes.length > 0) {
    rows.push({
      id: "site",
      text: "Nodes without code declarations",
      detail: `${plural(nodes.length, "node")} in view; derived or scrubbed nodes omit source paths.`,
      tone: siteless.length === 0 ? "ok" : "muted",
      figure: String(siteless.length),
      nodes: siteless.map((n) => n.id),
      edges: [],
    });
  }
  return [
    {
      heading: "Unstated or unobserved in view",
      rows,
      note: "Hover a row to highlight the affected nodes and seams.",
      touchNote: "Select a row to highlight the affected nodes and seams on the graph.",
    },
  ];
}

function drift(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const inView = idx.graph.drift.filter((d) => scene.memberOf.has(d.subject));
  const rows: Row[] = inView.map((d) => {
    const edge = idx.edges.get(d.subject);
    const what = edge ? `${nameOf(idx, edge.from)} ${TYPE_WORD[edge.type]} ${nameOf(idx, edge.to)}` : nameOf(idx, d.subject);
    return {
      id: `drift:${d.id}`,
      text: `${d.reason.replace(/_/g, " ")} on ${what}`,
      detail: `${d.env ?? "every env"} · ${d.severity === "page" ? "pages" : "files an issue"}${d.linearIssue ? ` · ${d.linearIssue}` : ""}`,
      tone: d.severity === "page" ? "risk" : "warn",
      nodes: edge ? [edge.from, edge.to] : [d.subject],
      edges: edge ? [edge.id] : [],
      select: edge ? undefined : d.subject,
    };
  });
  const elsewhere = idx.graph.drift.length - inView.length + idx.graph.unplacedDrift;
  const hasObservations = [...scene.reach.depth.keys()].some((id) => (idx.nodes.get(id)?.envs.length ?? 0) > 0);
  const emptyRow: Row = hasObservations
    ? { id: "calm", text: "No open drift on anything in view", tone: "ok", nodes: [], edges: [], detail: "Drift opens when a probe sees an environment disagree with the graph." }
    : { id: "unmonitored", text: "Static snapshot — live monitors not connected", tone: "muted", nodes: [], edges: [], detail: "Zero environment observations are recorded in this snapshot." };
  return [
    {
      heading: rows.length === 0 ? undefined : plural(rows.length, "open case"),
      rows: rows.length > 0 ? rows : [emptyRow],
      note: elsewhere > 0 ? `${plural(elsewhere, "more case")} outside this view.` : undefined,
    },
  ];
}

export function flagsIn(scene: Scene): string[] {
  return [...new Set(scene.reach.edges.flatMap((e) => e.guards ?? []))].toSorted();
}

export type WhatIf = { readonly cut: readonly string[]; readonly lost: readonly string[] };

export function whatIf(scene: Scene, off: ReadonlySet<string>): WhatIf | null {
  if (off.size === 0) return null;
  const cut = scene.reach.edges.filter((e) => (e.guards ?? []).some((f) => off.has(f))).map((e) => e.id);
  const all = reachable(scene.reach);
  const left = reachable(scene.reach, { cut: new Set(cut) });
  return { cut, lost: [...all].filter((n) => !left.has(n)) };
}

function flags(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const fs = flagsIn(scene);
  if (fs.length === 0) {
    return [{ rows: [], note: "No seam in view declares a guard flag in `guards[]`." }];
  }
  const rows = fs
    .map((f): Row => {
      const out = whatIf(scene, new Set([f])) as WhatIf;
      return {
        id: `flag:${f}`,
        text: nameOf(idx, f),
        detail: `Guards ${plural(out.cut.length, "seam")}; holding off strands ${plural(out.lost.length, "node")}`,
        tone: out.lost.length > 0 ? "warn" : "neutral",
        figure: String(out.lost.length),
        nodes: [f],
        edges: out.cut,
        cut: out.cut,
        lost: out.lost,
        flag: f,
      };
    })
    .toSorted((a, b) => Number(b.figure) - Number(a.figure));
  return [{ heading: "Select to hold guard flags off together", rows, note: "Simulates closing every calls seam guarded by the selected flag(s)." }];
}

export function answer(id: QuestionId, ctx: AskContext): Section[] {
  switch (id) {
    case "relies":
      return relies(ctx);
    case "trust":
      return trustLens(ctx);
    case "triage":
      return triageLens(ctx);
    case "secrets":
      return secretsLens(ctx);
    case "surface":
      return surface(ctx);
    case "reach":
      return doorReach(ctx);
    case "objects":
      return objectsLens(ctx);
    case "path":
      return path(ctx);
    case "share":
      return share(ctx);
    case "spof":
      return spof(ctx);
    case "govern":
      return govern(ctx);
    case "drift":
      return drift(ctx);
    case "flags":
      return flags(ctx);
  }
}

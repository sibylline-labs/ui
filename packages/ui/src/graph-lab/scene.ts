/**
 * Pragma 2.0 graph scene: 8 node kinds (`svc | door | res | obj | wire | secret | flag | config`),
 * 2 edge types (`calls | reads`), O(V+E) pre-indexed adjacency + secret custody + alias tables,
 * BFS reach, and leaf fan folding. Pure and client-safe.
 */
import type { DriftMark, EdgeType, LabEdge, LabGraph, LabNode, NodeKind } from "./model.ts";

export function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

export type Direction = "out" | "in" | "both";

/** Frozen 8 Pragma node kinds, in filter/legend order. */
export const NODE_KINDS = [
  "svc",
  "door",
  "res",
  "obj",
  "wire",
  "secret",
  "flag",
  "config",
] as const satisfies readonly NodeKind[];

/** Frozen 2 Pragma edge types. */
export const EDGE_TYPES = ["calls", "reads"] as const satisfies readonly EdgeType[];

export const asLabel = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

export const KIND_WORD: Readonly<Record<(typeof NODE_KINDS)[number], string>> = {
  svc: "service",
  door: "door",
  res: "resource",
  obj: "object",
  wire: "wire",
  secret: "secret",
  flag: "gate",
  config: "config",
};

export const KIND_PLURAL: Readonly<Record<(typeof NODE_KINDS)[number], string>> = {
  svc: "services",
  door: "doors",
  res: "resources",
  obj: "objects",
  wire: "wires",
  secret: "secrets",
  flag: "gates",
  config: "configs",
};

export const TYPE_WORD: Readonly<Record<(typeof EDGE_TYPES)[number], string>> = {
  calls: "calls",
  reads: "reads",
};

export type Query = {
  readonly root: string | null;
  readonly dir: Direction;
  readonly depth: number;
  readonly kinds: ReadonlySet<NodeKind>;
  readonly types: ReadonlySet<EdgeType>;
};

export type GraphIndex = {
  readonly graph: LabGraph;
  readonly nodes: ReadonlyMap<string, LabNode>;
  readonly edges: ReadonlyMap<string, LabEdge>;
  readonly out: ReadonlyMap<string, readonly LabEdge[]>;
  readonly in: ReadonlyMap<string, readonly LabEdge[]>;
  readonly callsOut: ReadonlyMap<string, readonly LabEdge[]>;
  readonly callsIn: ReadonlyMap<string, readonly LabEdge[]>;
  readonly readsOut: ReadonlyMap<string, readonly LabEdge[]>;
  readonly readsIn: ReadonlyMap<string, readonly LabEdge[]>;
  /** Every `srn:secret:...` with an inbound `reads` edge from a `svc` or `door`. */
  readonly estateHeldSecrets: ReadonlySet<string>;
  /** `srn:secret:...` -> sorted custodian node IDs (`svc` / `door`) that `reads` it. */
  readonly secretCustodians: ReadonlyMap<string, readonly string[]>;
  /** Explicit `alias` labels declared on `obj` nodes, keyed by SRN. */
  readonly aliasBySrn: ReadonlyMap<string, string>;
};

export function indexGraph(graph: LabGraph): GraphIndex {
  const nodes = new Map<string, LabNode>();
  const aliasBySrn = new Map<string, string>();
  for (const n of graph.nodes) {
    nodes.set(n.id, n);
    if (n.kind === "obj" && n.alias && n.alias.trim() !== "") {
      aliasBySrn.set(n.id, n.alias.trim());
    }
  }
  const edges = new Map<string, LabEdge>();
  const out = new Map<string, LabEdge[]>();
  const inn = new Map<string, LabEdge[]>();
  const callsOut = new Map<string, LabEdge[]>();
  const callsIn = new Map<string, LabEdge[]>();
  const readsOut = new Map<string, LabEdge[]>();
  const readsIn = new Map<string, LabEdge[]>();
  const estateHeldSecrets = new Set<string>();
  const custodians = new Map<string, Set<string>>();

  for (const e of graph.edges) {
    edges.set(e.id, e);
    append(out, e.from, e);
    append(inn, e.to, e);
    if (e.type === "calls") {
      append(callsOut, e.from, e);
      append(callsIn, e.to, e);
    } else {
      append(readsOut, e.from, e);
      append(readsIn, e.to, e);
      const fromKind = nodes.get(e.from)?.kind;
      if (e.to.startsWith("srn:secret:") && (fromKind === "svc" || fromKind === "door")) {
        estateHeldSecrets.add(e.to);
        const set = custodians.get(e.to) ?? new Set<string>();
        set.add(e.from);
        custodians.set(e.to, set);
      }
    }
  }

  const secretCustodians = new Map<string, readonly string[]>();
  for (const [srn, set] of custodians) {
    secretCustodians.set(srn, [...set].toSorted());
  }

  return {
    graph,
    nodes,
    edges,
    out,
    in: inn,
    callsOut,
    callsIn,
    readsOut,
    readsIn,
    estateHeldSecrets,
    secretCustodians,
    aliasBySrn,
  };
}

export type Side = -1 | 0 | 1;

export type Reach = {
  readonly query: Query;
  readonly depth: ReadonlyMap<string, number>;
  readonly side: ReadonlyMap<string, Side>;
  readonly parent: ReadonlyMap<string, { readonly node: string; readonly edge: string }>;
  readonly edges: readonly LabEdge[];
  readonly maxDepth: number;
};

const admitted = (q: Query, idx: GraphIndex, id: string) => {
  const n = idx.nodes.get(id);
  return n !== undefined && (id === q.root || q.kinds.has(n.kind));
};

function doorTargetService(idx: GraphIndex, door: LabNode): string | null {
  if (door.kind !== "door") return null;
  const byOwner = `srn:svc:${door.owner}`;
  if (idx.nodes.has(byOwner)) return byOwner;
  const rest = door.id.startsWith("srn:door:") ? door.id.slice("srn:door:".length) : "";
  const slash = rest.indexOf("/");
  if (slash > 0) {
    const bySrn = `srn:svc:${rest.slice(0, slash)}`;
    if (idx.nodes.has(bySrn)) return bySrn;
  }
  return null;
}

function resolveDoorEndpoint(idx: GraphIndex, id: string): string {
  const node = idx.nodes.get(id);
  if (!node || node.kind !== "door") return id;
  return doorTargetService(idx, node) ?? id;
}

function buildDoorsByService(idx: GraphIndex): Map<string, string[]> {
  const doorsOfSvc = new Map<string, string[]>();
  for (const n of idx.nodes.values()) {
    const target = doorTargetService(idx, n);
    if (target) append(doorsOfSvc, target, n.id);
  }
  return doorsOfSvc;
}

function walkFrom(idx: GraphIndex, q: Query, root: string, step: "out" | "in") {
  const depth = new Map<string, number>([[root, 0]]);
  const parent = new Map<string, { node: string; edge: string }>();
  const projectDoors = !q.kinds.has("door") && q.kinds.has("svc") && q.types.has("calls");
  const doorsOfSvc = projectDoors ? buildDoorsByService(idx) : null;
  let frontier = [root];
  let d = 0;
  while (frontier.length > 0 && (q.depth === 0 || d < q.depth)) {
    d += 1;
    const next: string[] = [];
    for (const cur of frontier) {
      const incident = (step === "out" ? idx.out.get(cur) : idx.in.get(cur)) ?? [];
      const doorIncident =
        doorsOfSvc !== null
          ? (doorsOfSvc.get(cur) ?? []).flatMap((doorId) =>
              ((step === "out" ? idx.out.get(doorId) : idx.in.get(doorId)) ?? []).filter((e) => e.type === "calls"),
            )
          : [];
      for (const e of [...incident, ...doorIncident]) {
        if (!q.types.has(e.type)) continue;
        const rawOther = step === "out" ? e.to : e.from;
        const other = projectDoors && e.type === "calls" ? resolveDoorEndpoint(idx, rawOther) : rawOther;
        if (other === cur || depth.has(other) || !admitted(q, idx, other)) continue;
        depth.set(other, d);
        parent.set(other, { node: cur, edge: e.id });
        next.push(other);
      }
    }
    frontier = next;
  }
  return { depth, parent };
}

function layers(ids: readonly string[], edges: readonly LabEdge[]): Map<string, number> {
  const indeg = new Map(ids.map((id) => [id, 0]));
  const succ = new Map<string, string[]>();
  for (const e of edges) {
    if (e.from === e.to) continue;
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
    append(succ, e.from, e.to);
  }
  const layer = new Map<string, number>();
  const queue = ids.filter((id) => indeg.get(id) === 0);
  let head = 0;
  for (const id of queue) layer.set(id, 0);
  const remaining = new Map(indeg);
  const done = new Set<string>();
  for (;;) {
    while (head < queue.length) {
      const id = queue[head++] as string;
      if (done.has(id)) continue;
      done.add(id);
      for (const s of succ.get(id) ?? []) {
        if (done.has(s)) continue;
        layer.set(s, Math.max(layer.get(s) ?? 0, (layer.get(id) ?? 0) + 1));
        const left = (remaining.get(s) ?? 1) - 1;
        remaining.set(s, left);
        if (left === 0) queue.push(s);
      }
    }
    const stuck = ids
      .filter((id) => !done.has(id))
      .toSorted((a, b) => (remaining.get(a) ?? 0) - (remaining.get(b) ?? 0) || (layer.get(b) ?? 0) - (layer.get(a) ?? 0) || a.localeCompare(b));
    const next = stuck[0];
    if (next === undefined) break;
    if (!layer.has(next)) layer.set(next, 0);
    queue.push(next);
  }
  return layer;
}

/**
 * When viewing services without doors (seam-map mode) in a Pragma graph whose calls are authored
 * as `svc -> door`, `door -> door`, or `door -> svc`, project door endpoints onto their owning
 * services so the services-only map shows the complete inter-service topology while preserving
 * each underlying edge ID for Seam Inspector click-through.
 */
function resolveVisibleEdges(idx: GraphIndex, q: Query, admittedIds: ReadonlySet<string>): readonly LabEdge[] {
  const direct = idx.graph.edges.filter((e) => q.types.has(e.type) && admittedIds.has(e.from) && admittedIds.has(e.to));
  if (q.kinds.has("door") || !q.kinds.has("svc") || !q.types.has("calls")) return direct;

  const seenPairs = new Set(direct.map((e) => `${e.from}|${e.to}|${e.via ?? ""}`));
  const projected: LabEdge[] = [...direct];
  for (const e of idx.graph.edges) {
    if (e.type !== "calls") continue;
    const src = resolveDoorEndpoint(idx, e.from);
    const dst = resolveDoorEndpoint(idx, e.to);
    if (src === e.from && dst === e.to) continue;
    if (src === dst || !admittedIds.has(src) || !admittedIds.has(dst)) continue;
    const pairKey = `${src}|${dst}|${e.via ?? ""}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    projected.push({
      ...e,
      from: src,
      to: dst,
    });
  }
  return projected;
}

export function walk(idx: GraphIndex, q: Query): Reach | null {
  if (q.root === null) {
    const ids = idx.graph.nodes.filter((n) => q.kinds.has(n.kind)).map((n) => n.id);
    const set = new Set(ids);
    const edges = resolveVisibleEdges(idx, q, set);
    const depth = layers(ids, edges);
    return {
      query: q,
      depth,
      side: new Map(ids.map((id) => [id, 1 as Side])),
      parent: new Map(),
      edges,
      maxDepth: Math.max(0, ...depth.values()),
    };
  }
  if (!idx.nodes.has(q.root)) return null;
  const outWalk = q.dir === "in" ? null : walkFrom(idx, q, q.root, "out");
  const inWalk = q.dir === "out" ? null : walkFrom(idx, q, q.root, "in");
  const depth = new Map<string, number>();
  const side = new Map<string, Side>();
  const parent = new Map<string, { node: string; edge: string }>();
  for (const [w, s] of [
    [outWalk, 1],
    [inWalk, -1],
  ] as const) {
    if (w === null) continue;
    for (const [id, d] of w.depth) {
      if (depth.has(id)) continue;
      depth.set(id, d);
      side.set(id, id === q.root ? 0 : s);
      const p = w.parent.get(id);
      if (p !== undefined) parent.set(id, p);
    }
  }
  const edges = resolveVisibleEdges(idx, q, new Set(depth.keys()));
  return { query: q, depth, side, parent, edges, maxDepth: Math.max(0, ...depth.values()) };
}

export type SceneNode = {
  readonly id: string;
  readonly kind: NodeKind;
  readonly fold: boolean;
  readonly name: string;
  readonly depth: number;
  readonly side: Side;
  readonly parent: string | null;
  readonly node?: LabNode;
  readonly members: readonly string[];
  /** Number of `secret` members in this node/fold. */
  readonly secrets: number;
  readonly drift: DriftMark;
};

export type SeamRole = "tree" | "next" | "cross";

export type SceneEdge = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly type: EdgeType;
  readonly role: SeamRole;
  readonly edge?: LabEdge;
  readonly members: readonly string[];
  readonly drift: DriftMark;
};

export type Scene = {
  readonly reach: Reach;
  readonly root: string | null;
  readonly nodes: ReadonlyMap<string, SceneNode>;
  readonly edges: readonly SceneEdge[];
  readonly memberOf: ReadonlyMap<string, string>;
};

export const FAN_MIN = 3;

const SEVERITY = { page: 2, file: 1 } as const;
const worst = (marks: readonly DriftMark[]): DriftMark =>
  marks.reduce<DriftMark>((a, b) => (b === null ? a : a === null || SEVERITY[b] > SEVERITY[a] ? b : a), null);

export const foldId = (neighbour: string, kind: NodeKind) => `fold:${kind}:${neighbour}`;

export function sceneOf(idx: GraphIndex, reach: Reach, folding: boolean, open: ReadonlySet<string>): Scene {
  const root = reach.query.root;
  const roleOf = (e: LabEdge): SeamRole => {
    const p = reach.parent.get(e.to)?.edge === e.id || reach.parent.get(e.from)?.edge === e.id;
    if (p) return "tree";
    const a = reach.depth.get(e.from) ?? 0;
    const b = reach.depth.get(e.to) ?? 0;
    return Math.abs(a - b) === 1 ? "next" : "cross";
  };

  const degree = new Map<string, LabEdge[]>();
  for (const e of reach.edges) {
    append(degree, e.from, e);
    append(degree, e.to, e);
  }
  const groups = new Map<string, { neighbour: string; kind: NodeKind; leaves: string[]; seams: LabEdge[] }>();
  if (folding) {
    for (const [id] of reach.depth) {
      const n = idx.nodes.get(id);
      const seams = degree.get(id) ?? [];
      const others = new Set(seams.map((e) => (e.from === id ? e.to : e.from)));
      if (!n || id === root || n.kind === "svc" || n.drift !== null || others.size !== 1 || others.has(id)) continue;
      if (seams.some((e) => e.drift !== null)) continue;
      const neighbour = [...others][0] as string;
      const key = foldId(neighbour, n.kind);
      const g = groups.get(key) ?? { neighbour, kind: n.kind, leaves: [], seams: [] };
      g.leaves.push(id);
      g.seams.push(...seams);
      groups.set(key, g);
    }
  }

  const memberOf = new Map<string, string>();
  const nodes = new Map<string, SceneNode>();
  const edges: SceneEdge[] = [];
  for (const [key, g] of groups) {
    if (g.leaves.length < FAN_MIN || open.has(key)) continue;
    const leaves = g.leaves.toSorted();
    for (const l of leaves) memberOf.set(l, key);
    for (const s of g.seams) memberOf.set(s.id, key);
    const first = leaves[0] as string;
    nodes.set(key, {
      id: key,
      kind: g.kind,
      fold: true,
      name: `${leaves.length} ${KIND_PLURAL[g.kind]}`,
      depth: Math.max(...leaves.map((l) => reach.depth.get(l) ?? 0)),
      side: reach.side.get(first) ?? 1,
      parent: reach.parent.has(first) ? g.neighbour : null,
      members: leaves,
      secrets: g.kind === "secret" ? leaves.length : 0,
      drift: null,
    });
    const outward = g.seams.filter((s) => s.from === g.neighbour).length >= g.seams.length / 2;
    const types = new Map<EdgeType, number>();
    for (const s of g.seams) types.set(s.type, (types.get(s.type) ?? 0) + 1);
    const type = [...types].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? "reads";
    edges.push({
      id: key,
      from: outward ? g.neighbour : key,
      to: outward ? key : g.neighbour,
      type,
      role: reach.parent.has(first) ? "tree" : "next",
      members: g.seams.map((s) => s.id).toSorted(),
      drift: null,
    });
  }
  for (const [id, d] of reach.depth) {
    if (memberOf.has(id)) continue;
    const n = idx.nodes.get(id) as LabNode;
    nodes.set(id, {
      id,
      kind: n.kind,
      fold: false,
      name: n.name,
      depth: d,
      side: reach.side.get(id) ?? 1,
      parent: reach.parent.get(id)?.node ?? null,
      node: n,
      members: [id],
      secrets: n.kind === "secret" ? 1 : 0,
      drift: n.drift,
    });
    memberOf.set(id, id);
  }
  for (const e of reach.edges) {
    if (memberOf.has(e.id)) continue;
    memberOf.set(e.id, e.id);
    edges.push({ id: e.id, from: e.from, to: e.to, type: e.type, role: roleOf(e), edge: e, members: [e.id], drift: e.drift });
  }
  return { reach, root, nodes, edges, memberOf };
}

export function project(scene: Scene, ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) {
    const s = scene.memberOf.get(id);
    if (s !== undefined) out.add(s);
  }
  return out;
}

export { worst as worstDrift };

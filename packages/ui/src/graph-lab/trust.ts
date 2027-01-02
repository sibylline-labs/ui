/**
 * Pragma 2.0 pure client-safe trust-anchor SAT evaluator, secret-custody & root-of-trust blast
 * radius, object state analysis, and presentation-layer principal chip aliasing.
 */
import type { LabEdge, LabNode, LabOpenReason, LabTrustAnchorExpr, LabTrustAnchorLeaf, NodeKind } from "./model.ts";
import type { GraphIndex } from "./scene.ts";

export type ParsedV1Srn = {
  readonly raw: string;
  readonly kind: NodeKind;
  readonly owner: string;
  readonly name: string;
  readonly state?: string;
  readonly version?: string;
  readonly baseObjSrn?: string;
};

const OWNER = "[a-z0-9][a-z0-9_.-]*";
const NAME = "[A-Za-z0-9][A-Za-z0-9_.-]*";
const RES_ID = "[A-Za-z0-9][A-Za-z0-9_.:-]*";
const VER = "[1-9][0-9]*(?:\\.[0-9]+)*";

const SVC_RE = new RegExp(`^srn:svc:(${OWNER})$`);
const DOOR_RE = new RegExp(`^srn:door:(${OWNER})/(${NAME})$`);
const RES_RE = new RegExp(`^srn:res:(${OWNER})/(${NAME})(?:/(${RES_ID}(?:/${RES_ID})*))?$`);
const OBJ_RE = new RegExp(`^srn:obj:(${OWNER})/(${NAME})(?:#(${NAME}))?(?:@(${VER}))?$`);
const WIRE_RE = new RegExp(`^srn:wire:(${OWNER})/(${NAME})(?:@(${VER}))?$`);
const SECRET_RE = new RegExp(`^srn:secret:(${OWNER})/(${NAME})$`);
const FLAG_RE = new RegExp(`^srn:flag:(${OWNER})/(${NAME})$`);
const CONFIG_RE = new RegExp(`^srn:config:(${OWNER})/(${NAME})$`);

export function parseV1SrnClient(srn: string): ParsedV1Srn | null {
  let m = SVC_RE.exec(srn);
  if (m) return { raw: srn, kind: "svc", owner: m[1]!, name: m[1]! };
  m = DOOR_RE.exec(srn);
  if (m) return { raw: srn, kind: "door", owner: m[1]!, name: m[2]! };
  m = RES_RE.exec(srn);
  if (m) return { raw: srn, kind: "res", owner: m[1]!, name: m[3] ? `${m[2]}/${m[3]}` : m[2]! };
  m = OBJ_RE.exec(srn);
  if (m) {
    return {
      raw: srn,
      kind: "obj",
      owner: m[1]!,
      name: m[2]!,
      ...(m[3] !== undefined ? { state: m[3] } : {}),
      ...(m[4] !== undefined ? { version: m[4] } : {}),
      baseObjSrn: `srn:obj:${m[1]}/${m[2]}`,
    };
  }
  m = WIRE_RE.exec(srn);
  if (m) return { raw: srn, kind: "wire", owner: m[1]!, name: m[2]!, ...(m[3] !== undefined ? { version: m[3] } : {}) };
  m = SECRET_RE.exec(srn);
  if (m) return { raw: srn, kind: "secret", owner: m[1]!, name: m[2]! };
  m = FLAG_RE.exec(srn);
  if (m) return { raw: srn, kind: "flag", owner: m[1]!, name: m[2]! };
  m = CONFIG_RE.exec(srn);
  if (m) return { raw: srn, kind: "config", owner: m[1]!, name: m[2]! };
  return null;
}

export function stripSrnVersion(srn: string): string {
  const p = parseV1SrnClient(srn);
  if (!p) return srn;
  if (p.kind === "obj") return `srn:obj:${p.owner}/${p.name}${p.state ? `#${p.state}` : ""}`;
  if (p.kind === "wire") return `srn:wire:${p.owner}/${p.name}`;
  return srn;
}

export function baseObjectSrn(srn: string): string | null {
  const p = parseV1SrnClient(srn);
  return p?.kind === "obj" ? (p.baseObjSrn ?? null) : null;
}

export function shortServiceName(name: string): string {
  return name.replace(/^olympus-/, "");
}

const STATE_PRINCIPAL_ALIASES: Readonly<Record<string, string>> = {
  "ctx-admin": "Admin",
  admin: "Admin",
  "session-admin": "Admin",
  "ctx-member": "Member",
  member: "Member",
  "session-member": "Member",
  "ctx-user": "Member",
  cookie: "Anonymous",
  anon: "Anonymous",
  anonymous: "Anonymous",
  unauthenticated: "Anonymous",
  raw: "Unverified",
  "verified-webhook": "Webhook",
  webhook: "Webhook",
  "service-token": "Service",
  service: "Service",
};

export type PrincipalChip = {
  readonly srn: string;
  readonly label: string;
  readonly aliased: boolean;
  readonly state?: string;
  readonly stateKind?: "entry" | "minted";
  readonly independent?: boolean;
  readonly nodeId?: string;
};

export function resolvePrincipalChip(idx: GraphIndex, srn: string): PrincipalChip {
  const parsed = parseV1SrnClient(srn);
  const unversioned = stripSrnVersion(srn);
  const exactNode = idx.nodes.get(srn) ?? idx.nodes.get(unversioned);
  const baseNode = parsed?.baseObjSrn ? idx.nodes.get(parsed.baseObjSrn) : undefined;
  const stateDef = parsed?.state ? baseNode?.states?.[parsed.state] : undefined;
  const nodeId = exactNode?.id ?? baseNode?.id;

  const explicitAlias = idx.aliasBySrn.get(srn) ?? idx.aliasBySrn.get(unversioned) ?? exactNode?.alias ?? baseNode?.alias;
  if (explicitAlias) {
    const label = parsed?.state && exactNode === undefined ? `${explicitAlias} · ${parsed.state}` : explicitAlias;
    return {
      srn,
      label,
      aliased: true,
      ...(parsed?.state !== undefined ? { state: parsed.state } : {}),
      ...(stateDef?.kind !== undefined ? { stateKind: stateDef.kind } : {}),
      ...(stateDef?.independent !== undefined ? { independent: stateDef.independent } : {}),
      ...(nodeId !== undefined ? { nodeId } : {}),
    };
  }

  if (parsed?.kind === "obj" && parsed.state !== undefined) {
    const mapped = STATE_PRINCIPAL_ALIASES[parsed.state.toLowerCase()];
    if (mapped !== undefined) {
      return {
        srn,
        label: mapped,
        aliased: true,
        state: parsed.state,
        ...(stateDef?.kind !== undefined ? { stateKind: stateDef.kind } : {}),
        ...(stateDef?.independent !== undefined ? { independent: stateDef.independent } : {}),
        ...(nodeId !== undefined ? { nodeId } : {}),
      };
    }
    return {
      srn,
      label: `${parsed.name}#${parsed.state}`,
      aliased: false,
      state: parsed.state,
      ...(stateDef?.kind !== undefined ? { stateKind: stateDef.kind } : {}),
      ...(stateDef?.independent !== undefined ? { independent: stateDef.independent } : {}),
      ...(nodeId !== undefined ? { nodeId } : {}),
    };
  }

  return {
    srn,
    label: exactNode?.name ?? parsed?.name ?? srn,
    aliased: false,
    ...(nodeId !== undefined ? { nodeId } : {}),
  };
}

export function isTrustAnchorLeaf(expr: LabTrustAnchorExpr): expr is LabTrustAnchorLeaf {
  return "srn" in expr;
}

export function collectTrustAnchorLeaves(expr: LabTrustAnchorExpr | null | undefined): readonly LabTrustAnchorLeaf[] {
  if (!expr) return [];
  const out: LabTrustAnchorLeaf[] = [];
  const visit = (node: LabTrustAnchorExpr) => {
    if (isTrustAnchorLeaf(node)) {
      out.push(node);
      return;
    }
    if ("allOf" in node) for (const c of node.allOf) visit(c);
    else for (const c of node.anyOf) visit(c);
  };
  visit(expr);
  return out;
}

export function shortAnchorLabel(srn: string, idx: GraphIndex): string {
  const parsed = parseV1SrnClient(srn);
  if (parsed?.kind === "secret") return `${shortServiceName(parsed.owner)}/${parsed.name}`;
  if (parsed?.kind === "res") return `${parsed.owner}/${parsed.name}`;
  return idx.nodes.get(srn)?.name ?? srn;
}

export function formatTrustFormula(expr: LabTrustAnchorExpr | null | undefined, idx: GraphIndex): string {
  if (!expr || isEmptyFormula(expr)) return "(none)";
  const render = (node: LabTrustAnchorExpr): string => {
    if (isTrustAnchorLeaf(node)) return shortAnchorLabel(node.srn, idx);
    if ("allOf" in node) return `allOf(${node.allOf.map(render).join(", ")})`;
    return `anyOf(${node.anyOf.map(render).join(", ")})`;
  };
  return render(expr);
}

export function findSelfForgeableWitness(expr: LabTrustAnchorExpr, idx: GraphIndex): readonly string[] | null {
  if (isTrustAnchorLeaf(expr)) {
    return expr.srn.startsWith("srn:secret:") && idx.estateHeldSecrets.has(expr.srn) ? [expr.srn] : null;
  }
  if ("allOf" in expr) {
    if (expr.allOf.length === 0) return [];
    const collected = new Set<string>();
    for (const child of expr.allOf) {
      const w = findSelfForgeableWitness(child, idx);
      if (w === null) return null;
      for (const s of w) collected.add(s);
    }
    return [...collected];
  }
  for (const child of expr.anyOf) {
    const w = findSelfForgeableWitness(child, idx);
    if (w !== null) return w;
  }
  return null;
}

function isEmptyFormula(expr: LabTrustAnchorExpr | null | undefined): boolean {
  if (!expr) return true;
  if (isTrustAnchorLeaf(expr)) return false;
  if ("allOf" in expr) return expr.allOf.length === 0 || expr.allOf.every(isEmptyFormula);
  return expr.anyOf.length === 0 || expr.anyOf.every(isEmptyFormula);
}

function isIndependentObjSrn(srn: string, idx: GraphIndex): boolean {
  const parsed = parseV1SrnClient(srn);
  if (parsed?.kind !== "obj" || !parsed.baseObjSrn) return false;
  const base = idx.nodes.get(parsed.baseObjSrn);
  if (!base?.states) return false;
  if (parsed.state !== undefined) return base.states[parsed.state]?.independent === true;
  return Object.values(base.states).some((s) => s.independent === true);
}

export type TrustPostureStatus =
  | "anchored"
  | "open-justified"
  | "alarm-unanchored"
  | "alarm-unprobed"
  | "alarm-unobserved"
  | "alarm-self-forgeable";

export type TrustPostureResult = {
  readonly status: TrustPostureStatus;
  readonly label: string;
  readonly summary: string;
  readonly formula: string;
  readonly openReason?: string;
  readonly leaves: readonly LabTrustAnchorLeaf[];
  readonly selfForgeableSecrets: readonly string[];
  readonly unprobedAnchors: readonly string[];
  readonly unobservedAnchors: readonly string[];
  readonly touchesIndependentState: boolean;
};

export function isAlarmPosture(status: TrustPostureStatus): boolean {
  return status.startsWith("alarm-");
}

export function postureLabel(status: TrustPostureStatus): string {
  switch (status) {
    case "anchored":
      return "Anchored";
    case "open-justified":
      return "Open";
    case "alarm-unanchored":
      return "Unanchored";
    case "alarm-unprobed":
      return "Unprobed";
    case "alarm-unobserved":
      return "Unobserved";
    case "alarm-self-forgeable":
      return "Self-forgeable";
  }
}

/** Resolves the effective non-empty `open.because` justification for a seam, falling back to its source door. */
export function resolveEffectiveOpen(edge: Pick<LabEdge, "open">, fromNode: LabNode | undefined): LabOpenReason | undefined {
  const seamBecause = edge.open?.because.trim();
  if (seamBecause) return { because: seamBecause };
  const doorBecause = fromNode?.kind === "door" ? fromNode.open?.because.trim() : undefined;
  if (doorBecause) return { because: doorBecause };
  return undefined;
}

export function evaluateTrustPosture(edge: LabEdge, idx: GraphIndex): TrustPostureResult {
  const expr = edge.trustAnchors;
  const formula = formatTrustFormula(expr, idx);
  const leaves = collectTrustAnchorLeaves(expr);
  const touchesIndependentState = [...(edge.in ?? []), ...(edge.out ?? [])].some((s) => isIndependentObjSrn(s, idx));

  const fromNode = idx.nodes.get(edge.from);
  const openReason = resolveEffectiveOpen(edge, fromNode)?.because;

  if (!expr || isEmptyFormula(expr)) {
    if (openReason) {
      return {
        status: "open-justified",
        label: postureLabel("open-justified"),
        summary: `Open by design: ${openReason}`,
        formula: "open",
        openReason,
        leaves: [],
        selfForgeableSecrets: [],
        unprobedAnchors: [],
        unobservedAnchors: [],
        touchesIndependentState,
      };
    }
    return {
      status: "alarm-unanchored",
      label: postureLabel("alarm-unanchored"),
      summary: "No trust_anchors declared and no open.because justification",
      formula,
      leaves: [],
      selfForgeableSecrets: [],
      unprobedAnchors: [],
      unobservedAnchors: [],
      touchesIndependentState,
    };
  }

  const unprobedSet = new Set<string>();
  const unobservedSet = new Set<string>();
  for (const leaf of leaves) {
    if (!leaf.srn.startsWith("srn:res:")) continue;
    const node = idx.nodes.get(leaf.srn);
    const probe = leaf.probe ?? node?.probe;
    const observed = leaf.observed !== undefined ? leaf.observed : node?.observed;
    if (!probe || probe.trim().length === 0) unprobedSet.add(leaf.srn);
    else if (observed !== true) unobservedSet.add(leaf.srn);
  }
  const unprobedAnchors = [...unprobedSet];
  const unobservedAnchors = [...unobservedSet];

  const witness = findSelfForgeableWitness(expr, idx);
  if (witness !== null && witness.length > 0 && touchesIndependentState) {
    return {
      status: "alarm-self-forgeable",
      label: postureLabel("alarm-self-forgeable"),
      summary: `Branch satisfiable with estate-held secret(s) only: ${witness.map((s) => shortAnchorLabel(s, idx)).join(", ")}`,
      formula,
      leaves,
      selfForgeableSecrets: witness,
      unprobedAnchors,
      unobservedAnchors,
      touchesIndependentState,
    };
  }

  if (unprobedAnchors.length > 0) {
    return {
      status: "alarm-unprobed",
      label: postureLabel("alarm-unprobed"),
      summary: `External anchor missing probe: ${unprobedAnchors.map((s) => shortAnchorLabel(s, idx)).join(", ")}`,
      formula,
      leaves,
      selfForgeableSecrets: [],
      unprobedAnchors,
      unobservedAnchors,
      touchesIndependentState,
    };
  }

  if (unobservedAnchors.length > 0) {
    return {
      status: "alarm-unobserved",
      label: postureLabel("alarm-unobserved"),
      summary: `External anchor probe not yet observed: ${unobservedAnchors.map((s) => shortAnchorLabel(s, idx)).join(", ")}`,
      formula,
      leaves,
      selfForgeableSecrets: [],
      unprobedAnchors,
      unobservedAnchors,
      touchesIndependentState,
    };
  }

  return {
    status: "anchored",
    label: postureLabel("anchored"),
    summary: `Anchored via ${formula}`,
    formula,
    leaves,
    selfForgeableSecrets: [],
    unprobedAnchors: [],
    unobservedAnchors: [],
    touchesIndependentState,
  };
}

export type ForwardStep = { readonly parentNode: string; readonly edgeId: string; readonly depth: number };

export function walkForwardCalls(idx: GraphIndex, startId: string): Map<string, ForwardStep | null> {
  const visited = new Map<string, ForwardStep | null>([[startId, null]]);
  const queue: Array<{ readonly id: string; readonly depth: number }> = [{ id: startId, depth: 0 }];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    for (const e of idx.callsOut.get(cur.id) ?? []) {
      if (visited.has(e.to) || !idx.nodes.has(e.to)) continue;
      visited.set(e.to, { parentNode: cur.id, edgeId: e.id, depth: cur.depth + 1 });
      queue.push({ id: e.to, depth: cur.depth + 1 });
    }
  }
  return visited;
}

export type AnchorBlastRadius = {
  readonly anchorSrn: string;
  readonly anchorNode: LabNode | null;
  readonly custodians: readonly LabNode[];
  readonly readers: readonly LabNode[];
  readonly anchoredEdges: readonly LabEdge[];
  readonly allEdgeIds: readonly string[];
  readonly allNodeIds: readonly string[];
  readonly doors: readonly LabNode[];
  readonly services: readonly LabNode[];
  readonly isEstateHeld: boolean;
  readonly selfForgeableEdges: readonly LabEdge[];
};

/** Returns true when a node participates as a cryptographic or probed root of trust (not an ordinary resource). */
export function isTrustRootNode(
  node: Pick<LabNode, "kind" | "probe" | "observed">,
  blast: Pick<AnchorBlastRadius, "anchoredEdges">,
): boolean {
  if (node.kind === "secret") return true;
  if (node.kind !== "res") return false;
  return Boolean(node.probe?.trim()) || node.observed !== undefined || blast.anchoredEdges.length > 0;
}

export function auditAnchorBlastRadius(anchorSrn: string, idx: GraphIndex): AnchorBlastRadius {
  const custodianSrns = idx.secretCustodians.get(anchorSrn) ?? [];
  const custodians = custodianSrns.map((id) => idx.nodes.get(id)).filter((n): n is LabNode => n !== undefined);
  const anchoredEdges: LabEdge[] = [];
  const selfForgeableEdges: LabEdge[] = [];
  const readerIds = new Set<string>();
  const visitedNodes = new Set<string>([anchorSrn]);
  const visitedEdges = new Set<string>();
  const queue: string[] = [];

  for (const r of idx.readsIn.get(anchorSrn) ?? []) {
    visitedEdges.add(r.id);
    if (r.from !== anchorSrn && idx.nodes.has(r.from)) {
      readerIds.add(r.from);
    }
    if (!visitedNodes.has(r.from) && idx.nodes.has(r.from)) {
      visitedNodes.add(r.from);
      queue.push(r.from);
    }
  }
  const readers = [...readerIds].toSorted().map((id) => idx.nodes.get(id)!);

  for (const e of idx.graph.edges) {
    if (e.type !== "calls" || !e.trustAnchors) continue;
    if (!collectTrustAnchorLeaves(e.trustAnchors).some((l) => l.srn === anchorSrn)) continue;
    anchoredEdges.push(e);
    visitedEdges.add(e.id);
    const posture = evaluateTrustPosture(e, idx);
    if (posture.selfForgeableSecrets.includes(anchorSrn)) selfForgeableEdges.push(e);
    for (const end of [e.from, e.to]) {
      if (!visitedNodes.has(end) && idx.nodes.has(end)) {
        visitedNodes.add(end);
        queue.push(end);
      }
    }
  }

  if ((idx.callsOut.get(anchorSrn)?.length ?? 0) > 0) queue.push(anchorSrn);
  for (let head = 0; head < queue.length; head++) {
    for (const e of idx.callsOut.get(queue[head]!) ?? []) {
      if (!idx.nodes.has(e.to)) continue;
      visitedEdges.add(e.id);
      if (!visitedNodes.has(e.to)) {
        visitedNodes.add(e.to);
        queue.push(e.to);
      }
    }
  }

  const doors = [...visitedNodes]
    .filter((id) => id !== anchorSrn && idx.nodes.get(id)?.kind === "door")
    .toSorted()
    .map((id) => idx.nodes.get(id)!);
  const services = [...visitedNodes]
    .filter((id) => id !== anchorSrn && idx.nodes.get(id)?.kind === "svc")
    .toSorted()
    .map((id) => idx.nodes.get(id)!);

  return {
    anchorSrn,
    anchorNode: idx.nodes.get(anchorSrn) ?? null,
    custodians,
    readers,
    anchoredEdges,
    allEdgeIds: [...visitedEdges].toSorted(),
    allNodeIds: [...visitedNodes].toSorted(),
    doors,
    services,
    isEstateHeld: idx.estateHeldSecrets.has(anchorSrn),
    selfForgeableEdges,
  };
}

/** Count of distinct impacted nodes in an anchor's blast radius, excluding the anchor node itself. */
export function blastRadiusNodeCount(blast: Pick<AnchorBlastRadius, "anchorSrn" | "allNodeIds">): number {
  const impacted = new Set(blast.allNodeIds);
  impacted.delete(blast.anchorSrn);
  return impacted.size;
}

export type TrustRootSummary = {
  readonly srn: string;
  readonly kind: "res" | "secret";
  readonly node: LabNode | null;
  readonly label: string;
  readonly probe?: string | undefined;
  readonly observed?: boolean | undefined;
  readonly env?: string | undefined;
  readonly isEstateHeld: boolean;
  readonly blast: AnchorBlastRadius;
  readonly alarm: "self-forgeable" | "unprobed" | "unobserved" | null;
};

export function listTrustRoots(idx: GraphIndex): readonly TrustRootSummary[] {
  const srns = new Set<string>();
  const leafMeta = new Map<string, { probe?: string | undefined; observed?: boolean | undefined; env?: string | undefined }>();
  for (const e of idx.graph.edges) {
    if (e.type !== "calls" || !e.trustAnchors) continue;
    for (const leaf of collectTrustAnchorLeaves(e.trustAnchors)) {
      srns.add(leaf.srn);
      if (leaf.srn.startsWith("srn:res:")) {
        const prev = leafMeta.get(leaf.srn) ?? {};
        leafMeta.set(leaf.srn, {
          probe: leaf.probe ?? prev.probe,
          observed: leaf.observed !== undefined ? leaf.observed : prev.observed,
          env: leaf.env ?? prev.env,
        });
      }
    }
  }
  for (const n of idx.graph.nodes) {
    if (n.kind === "secret") srns.add(n.id);
    if (n.kind === "res" && (Boolean(n.probe?.trim()) || n.observed !== undefined)) srns.add(n.id);
  }

  const out: TrustRootSummary[] = [];
  for (const srn of srns) {
    const kind: "res" | "secret" = srn.startsWith("srn:secret:") ? "secret" : "res";
    const node = idx.nodes.get(srn) ?? null;
    const lm = leafMeta.get(srn);
    const probe = lm?.probe ?? node?.probe;
    const observed = lm?.observed !== undefined ? lm.observed : node?.observed;
    const env = lm?.env ?? node?.env;
    const blast = auditAnchorBlastRadius(srn, idx);
    let alarm: TrustRootSummary["alarm"] = null;
    if (blast.selfForgeableEdges.length > 0) alarm = "self-forgeable";
    else if (kind === "res" && blast.anchoredEdges.length > 0 && (!probe || probe.trim() === "")) alarm = "unprobed";
    else if (kind === "res" && blast.anchoredEdges.length > 0 && observed !== true) alarm = "unobserved";
    out.push({ srn, kind, node, label: shortAnchorLabel(srn, idx), probe, observed, env, isEstateHeld: blast.isEstateHeld, blast, alarm });
  }
  const rank = (a: TrustRootSummary["alarm"]) => (a === "self-forgeable" ? 0 : a === "unprobed" ? 1 : a === "unobserved" ? 2 : 3);
  return out.toSorted((a, b) => rank(a.alarm) - rank(b.alarm) || b.blast.anchoredEdges.length - a.blast.anchoredEdges.length || a.srn.localeCompare(b.srn));
}

export type SeamCustodyReadRow = {
  readonly node: LabNode;
  readonly side: "caller" | "callee" | "both";
  readonly isEstateHeldSecret: boolean;
};

export function seamCustodyReads(edge: LabEdge, idx: GraphIndex): readonly SeamCustodyReadRow[] {
  const fromTargets = new Set<string>();
  const toTargets = new Set<string>();
  const collectFor = (id: string, otherId: string, target: Set<string>) => {
    for (const r of idx.readsOut.get(id) ?? []) target.add(r.to);
    const parsed = parseV1SrnClient(id);
    if (parsed?.kind === "door") {
      const ownerSvc = `srn:svc:${parsed.owner}`;
      if (ownerSvc !== otherId) {
        for (const r of idx.readsOut.get(ownerSvc) ?? []) target.add(r.to);
      }
    }
  };
  collectFor(edge.from, edge.to, fromTargets);
  collectFor(edge.to, edge.from, toTargets);

  const rows: SeamCustodyReadRow[] = [];
  for (const id of new Set([...fromTargets, ...toTargets])) {
    const node = idx.nodes.get(id);
    if (!node) continue;
    const inFrom = fromTargets.has(id);
    const inTo = toTargets.has(id);
    rows.push({
      node,
      side: inFrom && inTo ? "both" : inFrom ? "caller" : "callee",
      isEstateHeldSecret: idx.estateHeldSecrets.has(id),
    });
  }
  return rows.toSorted((a, b) => Number(b.node.kind === "secret") - Number(a.node.kind === "secret") || a.node.name.localeCompare(b.node.name));
}

export type OrphanedState = {
  readonly stateSrn: string;
  readonly node: LabNode;
  readonly chip: PrincipalChip;
  readonly producers: readonly LabEdge[];
};

export function findOrphanedMintedStates(idx: GraphIndex): readonly OrphanedState[] {
  const consumed = new Set<string>();
  const producersByState = new Map<string, LabEdge[]>();
  for (const e of idx.graph.edges) {
    if (e.type !== "calls") continue;
    for (const s of e.in ?? []) consumed.add(stripSrnVersion(s));
    for (const s of e.out ?? []) {
      const key = stripSrnVersion(s);
      const list = producersByState.get(key) ?? [];
      list.push(e);
      producersByState.set(key, list);
    }
  }
  for (const n of idx.graph.nodes) {
    if (n.kind === "door") for (const a of n.accepts ?? []) consumed.add(stripSrnVersion(a));
  }
  for (const t of idx.graph.transitions) {
    for (const f of t.from) consumed.add(stripSrnVersion(f));
  }

  const seen = new Set<string>();
  const orphaned: OrphanedState[] = [];
  for (const n of idx.graph.nodes) {
    if (n.kind !== "obj" || !n.states) continue;
    const base = baseObjectSrn(n.id);
    if (!base) continue;
    for (const [stName, def] of Object.entries(n.states)) {
      if (def.kind !== "minted" || def.terminal) continue;
      const key = `${base}#${stName}`;
      if (consumed.has(key) || seen.has(key)) continue;
      seen.add(key);
      orphaned.push({ stateSrn: key, node: n, chip: resolvePrincipalChip(idx, key), producers: producersByState.get(key) ?? [] });
    }
  }
  return orphaned.toSorted((a, b) => a.stateSrn.localeCompare(b.stateSrn));
}

export type DerivedParamIssue = {
  readonly obj: LabNode;
  readonly sourceSrn: string;
  readonly kind: "missing-source" | "unread-source";
  readonly detail: string;
};

export function findDerivedParamIssues(idx: GraphIndex): readonly DerivedParamIssue[] {
  const issues: DerivedParamIssue[] = [];
  for (const obj of idx.graph.nodes) {
    if (obj.kind !== "obj" || !obj.derivedFrom || obj.derivedFrom.length === 0) continue;
    const actors = new Set<string>([`srn:svc:${obj.owner}`]);
    for (const e of idx.graph.edges) {
      if (e.type !== "calls") continue;
      if ((e.out ?? []).some((o) => baseObjectSrn(o) === baseObjectSrn(obj.id))) {
        actors.add(e.from);
        actors.add(e.to);
      }
    }
    for (const src of obj.derivedFrom) {
      const target = idx.nodes.get(src);
      if (!target) {
        issues.push({ obj, sourceSrn: src, kind: "missing-source", detail: `${obj.name} derives from ${src}, which is missing from the graph` });
        continue;
      }
      if (target.kind === "secret" || target.kind === "flag" || target.kind === "config") {
        const readBy = (idx.readsIn.get(src) ?? []).some((r) => actors.has(r.from));
        if (!readBy) {
          issues.push({ obj, sourceSrn: src, kind: "unread-source", detail: `${obj.name} derives from ${target.name} without a reads edge from its owner or producer` });
        }
      }
    }
  }
  return issues;
}

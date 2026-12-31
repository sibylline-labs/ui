/**
 * Pure adapter from a Pragma CLI JSON export (`pragma graph --format json`) to `LabGraph`.
 * Handles both full local exports and scrubbed public exports (where declarations, trust anchors,
 * secrets, and resources may be omitted).
 */
import type {
  DoorExposure,
  EdgeType,
  Env,
  ImpactFloor,
  LabEdge,
  LabGraph,
  LabNode,
  LabObjectStateDef,
  LabOpenReason,
  LabTransition,
  LabTrustAnchorExpr,
  LabWireRefusal,
  NodeKind,
  Provenance,
  Site,
} from "./model.ts";
import { siteHref } from "./model.ts";

export type PragmaDeclarationJson = {
  readonly repo?: string;
  readonly path: string;
  readonly line?: number;
  readonly symbol?: string;
  readonly primitive?: string;
  readonly commit_sha?: string;
};

export type PragmaNodeJson = {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly owner?: string;
  readonly description?: string;
  readonly provenance?: string;
  readonly exposure?: string;
  readonly via?: string;
  readonly accepts?: readonly string[];
  readonly returns?: readonly string[];
  readonly envelope?: string;
  readonly guards?: readonly string[];
  readonly open?: LabOpenReason;
  readonly impact_floor?: string;
  readonly mints?: readonly string[];
  readonly states?: Readonly<Record<string, LabObjectStateDef>>;
  readonly order?: readonly (readonly [string, string])[];
  readonly alias?: string;
  readonly derived_from?: readonly string[];
  readonly version?: string;
  readonly refusals?: readonly LabWireRefusal[];
  readonly probe?: string;
  readonly observed?: boolean;
  readonly observed_at?: string;
  readonly ttl_seconds?: number;
  readonly stale?: boolean;
  readonly deploy_sha?: string;
  readonly env?: Env;
  readonly declarations?: readonly PragmaDeclarationJson[];
};

export type PragmaEdgeJson = {
  readonly id: string;
  readonly type: string;
  readonly from: string;
  readonly to: string;
  readonly via?: string;
  readonly in?: readonly string[];
  readonly out?: readonly string[];
  readonly envelope?: string;
  readonly guards?: readonly string[];
  readonly open?: LabOpenReason;
  readonly pin?: string;
  readonly trust_anchors?: LabTrustAnchorExpr | null;
  readonly provenance?: string;
  readonly declarations?: readonly PragmaDeclarationJson[];
};

export type PragmaTransitionJson = {
  readonly name: string;
  readonly owner: string;
  readonly from: readonly string[];
  readonly to: string;
  readonly anchor?: LabTrustAnchorExpr | null;
  readonly env?: Env;
  readonly declarations?: readonly PragmaDeclarationJson[];
};

export type PragmaGraphJson = {
  readonly schema_version?: string;
  readonly source?: string;
  readonly generated_at?: string;
  readonly nodes: readonly PragmaNodeJson[];
  readonly edges: readonly PragmaEdgeJson[];
  readonly transitions?: readonly PragmaTransitionJson[];
};

const VALID_KINDS = new Set<string>(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]);
const VALID_EDGES = new Set<string>(["calls", "reads"]);
const VALID_PROV = new Set<string>(["authored", "declared", "derived"]);
const VALID_EXPOSURE = new Set<string>(["public", "webhook", "binding", "queue", "cron"]);
const VALID_FLOOR = new Set<string>(["U0", "U1", "U2", "U3"]);

function toSites(decls: readonly PragmaDeclarationJson[] | undefined): readonly Site[] {
  if (!decls || decls.length === 0) return [];
  return decls.map((d) => ({
    repo: d.repo ?? "",
    path: d.path,
    ...(d.line !== undefined ? { line: d.line } : {}),
    ...(d.symbol !== undefined ? { symbol: d.symbol } : {}),
    ...(d.primitive !== undefined ? { primitive: d.primitive } : {}),
    ...(d.commit_sha !== undefined ? { commitSha: d.commit_sha } : {}),
    ...(d.repo !== undefined && d.commit_sha !== undefined
      ? (() => {
          const href = siteHref(d.repo, d.path, d.commit_sha, undefined, d.line);
          return href ? { href } : {};
        })()
      : {}),
  }));
}

function asProvenance(raw: string | undefined): Provenance {
  return raw !== undefined && VALID_PROV.has(raw) ? (raw as Provenance) : "authored";
}

function asExposure(raw: string | undefined): DoorExposure | undefined {
  return raw !== undefined && VALID_EXPOSURE.has(raw) ? (raw as DoorExposure) : undefined;
}

function asFloor(raw: string | undefined): ImpactFloor | undefined {
  return raw !== undefined && VALID_FLOOR.has(raw) ? (raw as ImpactFloor) : undefined;
}

/**
 * Convert a Pragma CLI JSON graph (`pragma graph --format json`) into a `LabGraph`.
 * Synthesizes owner-service edges for doors when a service does not already link directly to its
 * own doors so door-to-service topology reads clearly even when the raw export only has caller->door calls.
 */
export function labGraphFromPragma(
  raw: PragmaGraphJson,
  opts: { readonly linkOwnedDoors?: boolean } = {},
): LabGraph {
  const linkOwnedDoors = opts.linkOwnedDoors ?? true;
  const source = raw.source ?? "pragma";
  const generatedAt = raw.generated_at ?? new Date(0).toISOString();

  const nodes: LabNode[] = [];
  for (const n of raw.nodes) {
    if (!VALID_KINDS.has(n.kind)) continue;
    const decls = toSites(n.declarations);
    const repos = [...new Set(decls.map((d) => d.repo).filter((r) => r !== ""))].toSorted();
    const exposure = asExposure(n.exposure);
    const impactFloor = asFloor(n.impact_floor);
    nodes.push({
      id: n.id,
      kind: n.kind as NodeKind,
      name: n.name,
      owner: n.owner ?? n.name,
      ...(n.description !== undefined ? { description: n.description } : {}),
      provenance: asProvenance(n.provenance),
      repos,
      ...(decls[0] !== undefined ? { site: decls[0] } : {}),
      ...(decls.length > 0 ? { declarations: decls } : {}),
      envs: n.env ? [n.env] : [],
      drift: null,
      driftCases: 0,
      ...(exposure !== undefined ? { exposure } : {}),
      ...(n.via !== undefined ? { via: n.via } : {}),
      ...(n.accepts !== undefined ? { accepts: n.accepts } : {}),
      ...(n.returns !== undefined ? { returns: n.returns } : {}),
      ...(n.envelope !== undefined ? { envelope: n.envelope } : {}),
      ...(n.guards !== undefined ? { guards: n.guards } : {}),
      ...(n.open !== undefined ? { open: n.open } : {}),
      ...(impactFloor !== undefined ? { impactFloor } : {}),
      ...(n.mints !== undefined ? { mints: n.mints } : {}),
      ...(n.states !== undefined ? { states: n.states } : {}),
      ...(n.order !== undefined ? { order: n.order } : {}),
      ...(n.alias !== undefined ? { alias: n.alias } : {}),
      ...(n.derived_from !== undefined ? { derivedFrom: n.derived_from } : {}),
      ...(n.version !== undefined ? { version: n.version } : {}),
      ...(n.refusals !== undefined ? { refusals: n.refusals } : {}),
      ...(n.probe !== undefined ? { probe: n.probe } : {}),
      ...(n.observed !== undefined ? { observed: n.observed } : {}),
      ...(n.observed_at !== undefined ? { observedAt: n.observed_at } : {}),
      ...(n.ttl_seconds !== undefined ? { ttlSeconds: n.ttl_seconds } : {}),
      ...(n.stale !== undefined ? { stale: n.stale } : {}),
      ...(n.deploy_sha !== undefined ? { deploySha: n.deploy_sha } : {}),
      ...(n.env !== undefined ? { env: n.env } : {}),
      source,
    });
  }
  nodes.sort((a, b) => a.id.localeCompare(b.id));

  const drawn = new Set(nodes.map((n) => n.id));
  const edges: LabEdge[] = [];
  const existingPairs = new Set<string>();
  for (const e of raw.edges) {
    if (!VALID_EDGES.has(e.type) || !drawn.has(e.from) || !drawn.has(e.to)) continue;
    const decls = toSites(e.declarations);
    existingPairs.add(`${e.from}|${e.to}`);
    edges.push({
      id: e.id,
      type: e.type as EdgeType,
      from: e.from,
      to: e.to,
      ...(e.via !== undefined ? { via: e.via } : {}),
      ...(e.in !== undefined ? { in: e.in } : {}),
      ...(e.out !== undefined ? { out: e.out } : {}),
      ...(e.envelope !== undefined ? { envelope: e.envelope } : {}),
      ...(e.guards !== undefined ? { guards: e.guards } : {}),
      ...(e.open !== undefined ? { open: e.open } : {}),
      ...(e.pin !== undefined ? { pin: e.pin } : {}),
      ...(e.trust_anchors !== undefined ? { trustAnchors: e.trust_anchors } : {}),
      provenance: asProvenance(e.provenance),
      ...(decls[0] !== undefined ? { site: decls[0] } : {}),
      ...(decls.length > 0 ? { declarations: decls } : {}),
      drift: null,
      source,
    });
  }

  // In a Pragma graph, calls target a service's doors (`svcA -> doorB`). Linking each door
  // forward to its owning service (`doorB -> svcB`) completes the service-to-service flow so
  // walking from a service or door reaches the full estate cleanly.
  if (linkOwnedDoors) {
    for (const n of nodes) {
      if (n.kind !== "door") continue;
      const ownerId = `srn:svc:${n.owner}`;
      if (!drawn.has(ownerId)) continue;
      const pair = `${n.id}|${ownerId}`;
      if (existingPairs.has(pair)) continue;
      existingPairs.add(pair);
      edges.push({
        id: `owned:${n.id}->${ownerId}`,
        type: "calls",
        from: n.id,
        to: ownerId,
        ...(n.via !== undefined ? { via: n.via } : {}),
        ...(n.accepts !== undefined ? { in: n.accepts } : {}),
        ...(n.returns !== undefined ? { out: n.returns } : {}),
        ...(n.envelope !== undefined ? { envelope: n.envelope } : {}),
        ...(n.guards !== undefined ? { guards: n.guards } : {}),
        ...(n.open !== undefined ? { open: n.open } : {}),
        provenance: "derived",
        drift: null,
        source,
      });
    }
  }
  edges.sort((a, b) => a.id.localeCompare(b.id));

  const transitions: LabTransition[] = (raw.transitions ?? []).map((t) => {
    const decls = toSites(t.declarations);
    return {
      name: t.name,
      owner: t.owner,
      from: t.from,
      to: t.to,
      anchor: t.anchor ?? null,
      ...(t.env !== undefined ? { env: t.env } : {}),
      ...(decls.length > 0 ? { declarations: decls } : {}),
    };
  });

  return {
    generatedAt,
    nodes,
    edges,
    transitions,
    anchorObservations: [],
    serviceEnvs: {},
    drift: [],
    unplacedDrift: 0,
    sources: [{ source, appliedAt: generatedAt, nodeCount: nodes.length }],
  };
}

/**
 * Self-contained Pragma 2.0 client-safe graph model for `@sibylline-labs/ui/graph-lab`.
 * Pure, zero external schema dependency, zero server imports.
 */

export type NodeKind = "svc" | "door" | "res" | "obj" | "wire" | "secret" | "flag" | "config";
export type EdgeType = "calls" | "reads";
export type Env = "dev" | "staging" | "prod" | (string & {});
export type Provenance = "authored" | "declared" | "derived";
export type DoorExposure = "public" | "webhook" | "binding" | "queue" | "cron";
export type ImpactFloor = "U0" | "U1" | "U2" | "U3";

export type LabTrustAnchorLeaf = {
  readonly srn: string;
  readonly env?: Env;
  readonly probe?: string;
  readonly observed?: boolean;
  readonly observed_at?: string;
  readonly ttl_seconds?: number;
  readonly stale?: boolean;
};

export type LabTrustAnchorExpr =
  | LabTrustAnchorLeaf
  | { readonly allOf: readonly LabTrustAnchorExpr[] }
  | { readonly anyOf: readonly LabTrustAnchorExpr[] };

export type LabOpenReason = { readonly because: string };

export type LabObjectStateDef = {
  readonly kind: "entry" | "minted";
  readonly independent?: boolean;
  readonly terminal?: boolean;
};

export type LabWireRefusal = {
  readonly code: string;
  readonly retryable?: boolean;
};

export type LabAnchorObservation = {
  readonly srn: string;
  readonly env?: Env;
  readonly observed?: boolean;
  readonly observed_at?: string;
  readonly ttl_seconds?: number;
  readonly stale?: boolean;
};

/** The most severe open drift on a subject. */
export type DriftMark = "page" | "file" | null;

/** Where a node or seam is stated in code; `href` opens that file at the declaring commit. */
export type Site = {
  readonly repo: string;
  readonly path: string;
  readonly line?: number;
  readonly symbol?: string;
  readonly primitive?: string;
  readonly commitSha?: string;
  readonly href?: string;
};

const GH_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const GH_REPO = /^[A-Za-z0-9._-]+$/;
const COMMIT_SHA = /^[0-9a-f]{7,64}$/i;

function isSafeRepoName(repo: string): boolean {
  return repo !== "." && repo !== ".." && GH_REPO.test(repo);
}

/** Verify a prebuilt URL is a safe GitHub blob/tree permalink with no traversal segments. */
export function isSafeGithubHref(href: string): boolean {
  if (!href.startsWith("https://github.com/")) return false;
  const rawPath = href.slice("https://github.com/".length).split(/[?#]/, 1)[0] ?? "";
  const rawSegments = rawPath.split("/");
  if (rawSegments.length < 4 || rawSegments.some((s) => s === "" || s === "." || s === "..")) return false;
  try {
    const parsed = new URL(href);
    return parsed.origin === "https://github.com" && parsed.pathname === `/${rawPath}`;
  } catch {
    return false;
  }
}

/** The address of `path` in `repo` at `sha` on GitHub, or null when the graph does not state one. */
export function siteHref(
  repo: string,
  path: string,
  sha: string | undefined,
  defaultOwner?: string | null,
  line?: number,
): string | null {
  if (sha === undefined || !COMMIT_SHA.test(sha) || path === "" || path.startsWith("/") || path.includes("\\")) return null;
  const segments = path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  let fullRepo: string | null = null;
  const slash = repo.indexOf("/");
  if (slash > 0 && repo.indexOf("/", slash + 1) === -1) {
    const owner = repo.slice(0, slash);
    const name = repo.slice(slash + 1);
    if (GH_OWNER.test(owner) && isSafeRepoName(name)) fullRepo = `${owner}/${name}`;
  } else if (slash === -1 && defaultOwner && GH_OWNER.test(defaultOwner) && isSafeRepoName(repo)) {
    fullRepo = `${defaultOwner}/${repo}`;
  }
  if (fullRepo === null) return null;
  const lineHash = line !== undefined && Number.isInteger(line) && line > 0 ? `#L${line}` : "";
  return `https://github.com/${fullRepo}/blob/${sha}/${segments.map(encodeURIComponent).join("/")}${lineHash}`;
}

/** Resolve a GitHub URL for a `Site`, falling back to `defaultOwner` when `site.repo` is a bare repo name. */
export function resolveSiteHref(site: Site, defaultOwner?: string | null): string | null {
  if (site.href && isSafeGithubHref(site.href)) return site.href;
  return siteHref(site.repo, site.path, site.commitSha, defaultOwner, site.line);
}

export type LabNode = {
  readonly id: string;
  readonly kind: NodeKind;
  readonly name: string;
  readonly owner: string;
  readonly description?: string;
  readonly authority?: "git" | "linear_intent";
  readonly provenance: Provenance;
  readonly repos: readonly string[];
  readonly site?: Site;
  readonly declarations?: readonly Site[];
  readonly envs: readonly Env[];
  readonly drift: DriftMark;
  readonly driftCases: number;
  // Door fields:
  readonly exposure?: DoorExposure;
  readonly via?: string;
  readonly accepts?: readonly string[];
  readonly returns?: readonly string[];
  readonly envelope?: string;
  readonly guards?: readonly string[];
  readonly open?: LabOpenReason;
  readonly impactFloor?: ImpactFloor;
  readonly mints?: readonly string[];
  // Object fields:
  readonly states?: Readonly<Record<string, LabObjectStateDef>>;
  readonly order?: readonly (readonly [string, string])[];
  readonly alias?: string;
  readonly derivedFrom?: readonly string[];
  readonly version?: string;
  // Wire fields:
  readonly refusals?: readonly LabWireRefusal[];
  // Resource / Secret / Anchor probe fields:
  readonly probe?: string;
  readonly observed?: boolean;
  readonly observedAt?: string;
  readonly ttlSeconds?: number;
  readonly stale?: boolean;
  readonly deploySha?: string;
  readonly env?: Env;
  readonly source?: string;
};

export type LabEdge = {
  readonly source?: string;
  readonly id: string;
  readonly type: EdgeType;
  readonly from: string;
  readonly to: string;
  readonly via?: string;
  readonly in?: readonly string[];
  readonly out?: readonly string[];
  readonly envelope?: string;
  readonly guards?: readonly string[];
  readonly open?: LabOpenReason;
  readonly pin?: string;
  readonly trustAnchors?: LabTrustAnchorExpr | null;
  readonly provenance: Provenance;
  readonly site?: Site;
  readonly declarations?: readonly Site[];
  readonly drift: DriftMark;
};

export type LabTransition = {
  readonly name: string;
  readonly owner: string;
  readonly from: readonly string[];
  readonly to: string;
  readonly anchor: LabTrustAnchorExpr | null;
  readonly env?: Env;
  readonly declarations?: readonly Site[];
};

export type LabDrift = {
  readonly id: string;
  readonly subject: string;
  readonly env?: Env;
  readonly reason: string;
  readonly severity: "page" | "file";
  readonly linearIssue?: string;
  readonly lastSeen: string;
};

/** A pushing source and when its graph was last applied; null while a push is uncommitted. */
export type LabSource = { readonly source: string; readonly appliedAt: string | null; readonly nodeCount: number };

export type LabGraph = {
  readonly generatedAt: string;
  readonly nodes: readonly LabNode[];
  readonly edges: readonly LabEdge[];
  readonly transitions: readonly LabTransition[];
  readonly anchorObservations: readonly LabAnchorObservation[];
  readonly serviceEnvs: Readonly<Record<string, Env>>;
  readonly drift: readonly LabDrift[];
  readonly unplacedDrift: number;
  readonly sources: readonly LabSource[];
};

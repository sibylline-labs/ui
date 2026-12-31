/**
 * Seam-map default & URL kind-filter resolution for the Graph Lab.
 * Pure helpers kept out of TSX components so both large estates (40+ nodes -> services seam map)
 * and small specimens (<= 40 nodes -> every kind shown) resolve deterministically from the URL.
 */
import type { NodeKind } from "./model.ts";
import type { QuestionId } from "./question-ids.ts";

export const SEAM_MAP_THRESHOLD = 40;

const TRAY_ORDER: readonly NodeKind[] = ["svc", "door", "res", "obj", "wire", "secret", "flag", "config"];

/** True when the estate is large enough to benefit from the services-only seam-map default. */
export function isLargeEstate(nodeCount: number, presentKinds: readonly NodeKind[]): boolean {
  return nodeCount > SEAM_MAP_THRESHOLD && presentKinds.includes("svc");
}

/** Default drawn node kinds when the URL omits `kinds`. */
export function defaultKindsForView(
  presentKinds: readonly NodeKind[],
  nodeCount: number,
  hasRoot: boolean,
  ask?: QuestionId,
): readonly NodeKind[] {
  if (!isLargeEstate(nodeCount, presentKinds)) return presentKinds;
  const pick = (wanted: readonly NodeKind[]) => {
    const filtered = wanted.filter((k) => presentKinds.includes(k));
    return filtered.length > 0 ? filtered : presentKinds;
  };
  if (ask === "secrets") return hasRoot ? presentKinds : pick(["svc", "secret", "res", "door"]);
  if (ask === "trust") return hasRoot ? presentKinds : pick(["svc", "door", "res", "secret"]);
  if (ask === "surface" || ask === "reach") return hasRoot ? presentKinds : pick(["svc", "door", "res"]);
  if (ask === "objects") return hasRoot ? presentKinds : pick(["svc", "obj", "door"]);
  if (!hasRoot) return ["svc"];
  const withoutLeaves = presentKinds.filter((k) => k !== "config" && k !== "secret");
  return withoutLeaves.length > 0 ? withoutLeaves : presentKinds;
}

/** Parse `search.kinds` (`undefined`, `"all"`, or CSV) into the active `NodeKind` set. */
export function resolveKindsParam(
  raw: string | undefined,
  presentKinds: readonly NodeKind[],
  nodeCount: number,
  hasRoot: boolean,
  ask?: QuestionId,
): Set<NodeKind> {
  if (raw === "all") return new Set(presentKinds);
  if (raw === undefined) return new Set(defaultKindsForView(presentKinds, nodeCount, hasRoot, ask));
  const parts = new Set(raw.split(","));
  const out = new Set<NodeKind>();
  for (const k of presentKinds) if (parts.has(k)) out.add(k);
  return out;
}

function sameKindSet(a: ReadonlySet<NodeKind>, b: readonly NodeKind[]): boolean {
  if (a.size !== b.length) return false;
  for (const k of b) if (!a.has(k)) return false;
  return true;
}

/** Serialize a chosen `NodeKind` set back to `search.kinds` (`undefined` for view default, `"all"` for every kind). */
export function serializeKindsParam(
  next: ReadonlySet<NodeKind>,
  presentKinds: readonly NodeKind[],
  nodeCount: number,
  hasRoot: boolean,
  ask?: QuestionId,
): string | undefined {
  const def = defaultKindsForView(presentKinds, nodeCount, hasRoot, ask);
  if (sameKindSet(next, def)) return undefined;
  if (sameKindSet(next, presentKinds)) return "all";
  return presentKinds.filter((k) => next.has(k)).join(",");
}

export type WithheldKindItem = {
  readonly kind: NodeKind;
  readonly count: number;
};

/** Ordered withheld node kinds and total withheld node count for the floating Context Tray. */
export function computeWithheldKinds(
  presentKinds: readonly NodeKind[],
  kinds: ReadonlySet<NodeKind>,
  nodeCounts: ReadonlyMap<NodeKind, number>,
): { readonly items: readonly WithheldKindItem[]; readonly total: number } {
  const present = new Set(presentKinds);
  const items: WithheldKindItem[] = [];
  let total = 0;
  for (const kind of TRAY_ORDER) {
    if (!present.has(kind) || kinds.has(kind)) continue;
    const count = nodeCounts.get(kind) ?? 0;
    if (count <= 0) continue;
    items.push({ kind, count });
    total += count;
  }
  return { items, total };
}

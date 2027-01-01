/** One estate's slice of the lab graph. A source is a pushing repo; its estate name is what a person reads. */
import type { LabGraph } from "./model.ts";

export const estateName = (source: string): string => source.replace(/^eris-/u, "");

/** The source a `?source=` value selects, or null for the whole graph: unknown values and one-source graphs read as All. */
export function activeSource(graph: LabGraph, requested: string | undefined): string | null {
  if (graph.sources.length < 2) return null;
  return graph.sources.find((s) => s.source === requested)?.source ?? null;
}

/**
 * The source's nodes, every seam it states or that touches one of them, and the boundary node at each
 * seam's far end. Transitions stay whole: they only mark states as consumed.
 */
export function scopeToSource(graph: LabGraph, source: string | null): LabGraph {
  if (source === null) return graph;
  const owned = new Set(graph.nodes.filter((n) => n.source === source).map((n) => n.id));
  const edges = graph.edges.filter((e) => e.source === source || owned.has(e.from) || owned.has(e.to));
  const kept = new Set([...owned, ...edges.flatMap((e) => [e.from, e.to])]);
  const subjects = new Set([...owned, ...edges.map((e) => e.id)]);
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => kept.has(n.id)),
    edges,
    drift: graph.drift.filter((d) => subjects.has(d.subject)),
  };
}

export type EstateStat = {
  readonly source: string;
  readonly name: string;
  readonly appliedAt: string | null;
  readonly nodes: number;
  readonly services: number;
};

export function estateStats(graph: LabGraph): readonly EstateStat[] {
  return graph.sources.map(({ source, appliedAt }) => {
    const own = graph.nodes.filter((n) => n.source === source);
    return { source, name: estateName(source), appliedAt, nodes: own.length, services: own.filter((n) => n.kind === "svc").length };
  });
}

/**
 * Count boundary nodes outside the active estate scope so header totals reconcile with per-estate
 * counts: in "All" view (`source === null`), nodes with no matching source in `graph.sources`; in
 * a single-estate view, nodes pulled across a seam from outside that estate.
 */
export function boundaryNodeCount(graph: LabGraph, source: string | null, nodeIds?: ReadonlySet<string>): number {
  if (graph.sources.length < 2) return 0;
  const known = source === null ? new Set(graph.sources.map((s) => s.source)) : null;
  let count = 0;
  for (const n of graph.nodes) {
    if (nodeIds && !nodeIds.has(n.id)) continue;
    if (source === null) {
      if (n.source === undefined || !known!.has(n.source)) count += 1;
    } else if (n.source !== source) {
      count += 1;
    }
  }
  return count;
}

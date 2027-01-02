"use client";

/**
 * Derived scene, layout, question analysis, seam-map defaults, and keyboard state for `GraphLab`.
 * Keeps `lab.tsx` lean and avoids redundant `walk()` / `sceneOf()` passes on unfiltered estate loads.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { answer, askText, DOOR_QUESTIONS, flagsIn, OBJECT_QUESTIONS, QUESTION_IDS, type QuestionId, type Row, type WhatIf, whatIf } from "./ask.ts";
import type { FocusRequest, Highlight } from "./canvas.tsx";
import { isTypingTarget, type KeyTarget } from "./keys.ts";
import type { LabSearch } from "./lab.tsx";
import { layoutScene, type LayoutKind } from "./layout.ts";
import type { EdgeType, LabGraph, NodeKind } from "./model.ts";
import { type Direction, EDGE_TYPES, type GraphIndex, indexGraph, NODE_KINDS, project, type Reach, type Scene, sceneOf, walk } from "./scene.ts";
import { computeWithheldKinds, isLargeEstate, resolveKindsParam, serializeKindsParam } from "./view-mode.ts";

const DEFAULT_DEPTH = 2;
const EMPTY_FLAG_SET: ReadonlySet<string> = new Set();

function csv<T extends string>(raw: string | undefined, allowed: readonly T[], fallback: readonly T[]): Set<T> {
  if (raw === undefined) return new Set(fallback);
  const parts = new Set(raw.split(","));
  const out = new Set<T>();
  for (const k of allowed) if (parts.has(k)) out.add(k);
  return out;
}

export const asCsv = <T extends string>(set: ReadonlySet<T>, all: readonly T[]): string | undefined =>
  all.every((k) => set.has(k)) && set.size === all.length ? undefined : all.filter((k) => set.has(k)).join(",");

function useScopedState<T>(scopeKey: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [entry, setEntry] = useState<{ readonly key: string; readonly value: T }>({ key: scopeKey, value: initial });
  const current = entry.key === scopeKey ? entry.value : initial;
  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      setEntry((prev) => {
        const base = prev.key === scopeKey ? prev.value : initial;
        const resolved = typeof next === "function" ? (next as (prev: T) => T)(base) : next;
        return { key: scopeKey, value: resolved };
      });
    },
    [initial, scopeKey],
  );
  return [current, setValue];
}

function buildCounts(idx: GraphIndex, wide: Reach | null) {
  const node = new Map<NodeKind, number>();
  for (const id of wide?.depth.keys() ?? []) {
    const k = idx.nodes.get(id)?.kind;
    if (k) node.set(k, (node.get(k) ?? 0) + 1);
  }
  const seam = new Map<EdgeType, number>();
  for (const e of wide?.edges ?? []) seam.set(e.type, (seam.get(e.type) ?? 0) + 1);
  return { node, seam };
}

export function hoverEdgeScopeKey(askScopeKey: string, selNode: string | null, selEdge: string | null, folding: boolean): string {
  return `${askScopeKey}|${selNode ?? ""}|${selEdge ?? ""}|${folding ? "1" : "0"}`;
}

export function reachTargetScopeKey(ask: QuestionId, source: string | undefined, root: string | null): string {
  return `${ask}|${source ?? ""}|${root ?? ""}`;
}

export function resolveReachTarget(
  idx: GraphIndex,
  target: string | null,
  savedReachTarget: string | null,
): string | null {
  if (target !== null) {
    const node = idx.nodes.get(target);
    if (node !== undefined && node.kind !== "door") return target;
  }
  if (savedReachTarget !== null) {
    const node = idx.nodes.get(savedReachTarget);
    if (node !== undefined && node.kind !== "door") return savedReachTarget;
  }
  return null;
}

export function nextSavedReachTarget(
  idx: GraphIndex,
  ask: QuestionId,
  currentReachTarget: string | null,
  nextNodeId: string | null,
): string | null {
  if (ask !== "reach") return null;
  if (nextNodeId !== null) {
    const node = idx.nodes.get(nextNodeId);
    if (node !== undefined && node.kind !== "door") return nextNodeId;
  }
  return currentReachTarget;
}

export function shouldClearPinnedOnSelection(
  pinned: string | null,
  pinnedRow: Pick<Row, "select" | "selectEdge"> | null,
  nextKind: "node" | "edge",
  nextId: string | null,
): boolean {
  if (pinned === null || nextId === null) return false;
  if (pinnedRow === null) return true;
  if (nextKind === "node") return pinnedRow.select !== nextId;
  return pinnedRow.selectEdge !== nextId;
}

/** Resolve the raw node IDs that project onto both drawn endpoints of `id` (supports normal, folded, and seam-map projected edges). */
export function seamEndpointIds(idx: GraphIndex, scene: Scene | null, id: string): readonly string[] {
  const drawnId = scene?.memberOf.get(id) ?? id;
  const sceneEdge = scene?.edges.find((e) => e.id === drawnId);
  if (sceneEdge) {
    const from = scene?.nodes.get(sceneEdge.from)?.members[0] ?? sceneEdge.from;
    const to = scene?.nodes.get(sceneEdge.to)?.members[0] ?? sceneEdge.to;
    return from === to ? [from] : [from, to];
  }
  const raw = idx.edges.get(id);
  if (!raw) return [];
  return raw.from === raw.to ? [raw.from] : [raw.from, raw.to];
}

export function computeHighlight(scene: Scene | null, active: Row | null, hoverEdge: string | null): Highlight {
  if (!scene) return null;
  if (active && active.nodes.length + active.edges.length + (active.lost?.length ?? 0) > 0) {
    const nodes = project(scene, [...active.nodes, ...(active.lost ?? [])]);
    const edges = project(scene, [...active.edges, ...(active.cut ?? [])]);
    if (active.lost !== undefined || (active.edges.length === 0 && nodes.size > 1)) {
      for (const e of scene.edges) if (nodes.has(e.from) && nodes.has(e.to)) edges.add(e.id);
    }
    return { nodes, edges };
  }
  if (hoverEdge !== null) {
    const s = scene.memberOf.get(hoverEdge);
    const e = scene.edges.find((x) => x.id === s);
    return e ? { nodes: new Set([e.from, e.to]), edges: new Set([e.id]) } : null;
  }
  return null;
}

export type FocusBannerState = {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly nodeIds: readonly string[];
  readonly preview?: boolean | undefined;
};

export function computeFocusBanner(
  scene: Scene | null,
  outcome: WhatIf | null,
  offFlags: ReadonlySet<string>,
  pinnedRow: Row | null,
  hoverRow: Row | null,
  nameOf: (id: string) => string,
): FocusBannerState | null {
  if (!scene) return null;
  let base: FocusBannerState | null = null;
  if (outcome && offFlags.size > 0) {
    const ids = [...project(scene, [...offFlags, ...outcome.lost])];
    base = {
      label: `${[...offFlags].map(nameOf).join(" + ")} off`,
      detail: `${outcome.cut.length} cut · ${outcome.lost.length} stranded`,
      nodeIds: ids,
      preview: false,
    };
  } else if (pinnedRow && pinnedRow.nodes.length + (pinnedRow.lost?.length ?? 0) > 0) {
    const ids = [...project(scene, [...pinnedRow.nodes, ...(pinnedRow.lost ?? [])])];
    base = { label: pinnedRow.text, detail: `${ids.length} lit`, nodeIds: ids, preview: false };
  }
  if (!base || !hoverRow) return base;
  if (offFlags.size > 0) {
    if (hoverRow.flag !== undefined && offFlags.size === 1 && offFlags.has(hoverRow.flag)) return base;
    if (hoverRow.flag !== undefined) {
      const ids = [...project(scene, [...hoverRow.nodes, ...(hoverRow.lost ?? [])])];
      return {
        label: `${hoverRow.text} off`,
        detail: `${hoverRow.cut?.length ?? 0} cut · ${hoverRow.lost?.length ?? 0} stranded`,
        nodeIds: ids,
        preview: true,
      };
    }
  } else if (pinnedRow && hoverRow.id === pinnedRow.id) {
    return base;
  }
  const ids =
    hoverRow.nodes.length + (hoverRow.lost?.length ?? 0) > 0
      ? [...project(scene, [...hoverRow.nodes, ...(hoverRow.lost ?? [])])]
      : [];
  return { label: hoverRow.text, detail: `${ids.length} lit`, nodeIds: ids, preview: true };
}

export function shouldHandleGraphLabKey(
  event: {
    readonly defaultPrevented: boolean;
    readonly metaKey: boolean;
    readonly ctrlKey: boolean;
    readonly altKey: boolean;
    readonly target: KeyTarget | null;
  },
  paletteOpen: boolean,
): boolean {
  if (paletteOpen || event.defaultPrevented) return false;
  if (isTypingTarget(event.target)) return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return true;
}

function useLabKeyboard(opts: {
  readonly onSearch: (patch: Partial<LabSearch>) => void;
  readonly reRoot: (id: string | null, d?: Direction) => void;
  readonly root: string | null;
  readonly dir: Direction;
  readonly depth: number;
  readonly fullDepth: number;
  readonly target: string | null;
  readonly onFit: () => void;
  readonly onEscape: () => void;
  readonly onSlash: () => void;
  readonly isPaletteOpen?: (() => boolean) | undefined;
}) {
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const cur = optsRef.current;
      if (
        !shouldHandleGraphLabKey(
          {
            defaultPrevented: e.defaultPrevented,
            metaKey: e.metaKey,
            ctrlKey: e.ctrlKey,
            altKey: e.altKey,
            target: e.target instanceof HTMLElement ? e.target : null,
          },
          Boolean(cur.isPaletteOpen?.()),
        )
      ) {
        return;
      }
      const raw = e.key;
      const k = raw.toLowerCase();
      if (raw === "/") {
        e.preventDefault();
        cur.onSlash();
      } else if (k === "f") cur.onFit();
      else if (raw === "1") cur.onSearch({ layout: undefined });
      else if (raw === "2") cur.onSearch({ layout: "radial" });
      else if (raw === "3") cur.onSearch({ layout: "web" });
      else if (k === "e") cur.reRoot(null);
      else if (k === "d" && cur.root !== null) cur.onSearch({ dir: cur.dir === "out" ? "in" : cur.dir === "in" ? "both" : undefined });
      else if (raw === "[" && cur.root !== null) cur.onSearch({ depth: Math.max(1, cur.depth - 1) });
      else if (raw === "]" && cur.root !== null) cur.onSearch({ depth: cur.depth === 0 ? 0 : cur.depth + 1 > cur.fullDepth ? 0 : cur.depth + 1 });
      else if (k === "r" && cur.target !== null) cur.reRoot(cur.target);
      else if (raw === "Escape") {
        cur.onEscape();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}

function buildQuestions(
  idx: GraphIndex,
  flat: Scene | null,
  flagsCount: number,
  ask: QuestionId,
  root: string | null,
  target: string | null,
  reachTarget: string | null,
) {
  const hasObjects = idx.graph.nodes.some((n) => n.kind === "obj");
  const hasDoors = idx.graph.nodes.some((n) => n.kind === "door");
  return QUESTION_IDS.filter(
    (q) =>
      (q !== "flags" || flagsCount > 0 || ask === "flags") &&
      (!OBJECT_QUESTIONS.has(q) || hasObjects || ask === q) &&
      (!DOOR_QUESTIONS.has(q) || hasDoors || ask === q),
  ).map((q) => ({
    id: q,
    text: flat ? askText(q, idx, flat, target, reachTarget) : q,
    available: q === "path" || q === "share" ? root !== null && target !== null && target !== root : q === "spof" ? root !== null : true,
  }));
}

function resolveSelection(idx: GraphIndex, scene: Scene | null, sel: string | undefined) {
  const selNode = sel !== undefined && (idx.nodes.has(sel) || scene?.nodes.get(sel)?.fold) ? sel : null;
  const selEdge = sel !== undefined && selNode === null && (idx.edges.has(sel) || scene?.edges.some((e) => e.id === sel)) ? sel : null;
  const target = selNode !== null && idx.nodes.has(selNode) ? selNode : null;
  return {
    selNode,
    selEdge,
    target,
    drawnSel: selNode === null ? null : (scene?.memberOf.get(selNode) ?? selNode),
    drawnEdge: selEdge === null ? null : (scene?.memberOf.get(selEdge) ?? selEdge),
  };
}

function useGraphScene(graph: LabGraph, search: LabSearch) {
  const idx = useMemo(() => indexGraph(graph), [graph]);
  const presentKinds = useMemo(() => NODE_KINDS.filter((k) => graph.nodes.some((n) => n.kind === k)), [graph]);
  const presentTypes = useMemo(() => EDGE_TYPES.filter((t) => graph.edges.some((e) => e.type === t)), [graph]);

  const root = search.root !== undefined && idx.nodes.has(search.root) ? search.root : null;
  const dir: Direction = search.dir ?? "out";
  const depth = root === null ? 0 : (search.depth ?? DEFAULT_DEPTH);
  const layoutKind: LayoutKind = search.layout ?? "bands";
  const folding = search.fold ?? true;
  const ask: QuestionId = search.ask ?? "relies";
  const largeEstate = isLargeEstate(graph.nodes.length, presentKinds);
  const kinds = useMemo(
    () => resolveKindsParam(search.kinds, presentKinds, graph.nodes.length, root !== null, ask),
    [ask, graph.nodes.length, presentKinds, root, search.kinds],
  );
  const types = useMemo(() => csv<EdgeType>(search.seams, presentTypes, presentTypes), [search.seams, presentTypes]);
  const open = useMemo(() => new Set(search.open ?? []), [search.open]);

  const query = useMemo(() => ({ root, dir, depth, kinds, types }), [root, dir, depth, kinds, types]);
  const reach = useMemo(() => walk(idx, query), [idx, query]);
  const allUnfiltered = kinds.size === presentKinds.length && types.size === presentTypes.length;
  const fullDepth = useMemo(() => (root === null ? 0 : (walk(idx, { ...query, depth: 0 })?.maxDepth ?? 1)), [idx, query, root]);
  const counts = useMemo(
    () => buildCounts(idx, allUnfiltered ? reach : walk(idx, { ...query, kinds: new Set(NODE_KINDS), types: new Set(EDGE_TYPES) })),
    [allUnfiltered, idx, query, reach],
  );
  const withheld = useMemo(() => computeWithheldKinds(presentKinds, kinds, counts.node), [counts.node, kinds, presentKinds]);
  const scene = useMemo(() => (reach ? sceneOf(idx, reach, folding, open) : null), [idx, reach, folding, open]);
  const flat = useMemo(() => (!reach ? null : !folding ? scene : sceneOf(idx, reach, false, EMPTY_FLAG_SET)), [folding, idx, reach, scene]);
  const layout = useMemo(() => (scene ? layoutScene(scene, layoutKind) : null), [scene, layoutKind]);
  const selection = resolveSelection(idx, scene, search.sel);
  const activeFilterCount = (search.kinds !== undefined ? presentKinds.length - kinds.size : 0) + (presentTypes.length - types.size);
  const selNodeId = selection.selNode;
  const foldOfMember = selNodeId !== null && open.size > 0 ? ([...open].find((f) => f.endsWith(`:${scene?.nodes.get(selNodeId)?.parent ?? "\u0000"}`)) ?? null) : null;

  return {
    idx,
    presentKinds,
    presentTypes,
    largeEstate,
    withheld,
    root,
    dir,
    depth,
    fullDepth,
    layoutKind,
    folding,
    ask,
    kinds,
    types,
    open,
    counts,
    scene,
    flat,
    layout,
    ...selection,
    activeFilterCount,
    foldOfMember,
    fitKey: `${layoutKind}|${root}|${dir}|${depth}|${[...kinds].join()}|${[...types].join()}|${folding}|${search.source ?? ""}`,
  };
}

function computeRevealPatch(
  g: ReturnType<typeof useGraphScene>,
  nodeCount: number,
  id: string,
): Partial<LabSearch> {
  const node = g.idx.nodes.get(id);
  if (!node || g.scene?.memberOf.has(id)) return { sel: id };
  const needsKind = !g.kinds.has(node.kind);
  const nextKinds = needsKind ? new Set([...g.kinds, node.kind]) : g.kinds;
  const stillInRoot =
    g.root !== null &&
    (walk(g.idx, { root: g.root, dir: g.dir, depth: g.depth, kinds: nextKinds, types: g.types })?.depth.has(id) ?? false);
  const clearRoot = g.root !== null && !stillInRoot;
  const nextHasRoot = g.root !== null && !clearRoot;
  return {
    sel: id,
    ...(clearRoot ? { root: undefined, dir: undefined, depth: undefined } : {}),
    ...(needsKind || clearRoot
      ? { kinds: serializeKindsParam(nextKinds, g.presentKinds, nodeCount, nextHasRoot, g.ask), open: undefined }
      : {}),
  };
}

function useKindControls(g: ReturnType<typeof useGraphScene>, nodeCount: number, onSearch: (patch: Partial<LabSearch>) => void) {
  const setKindsSet = useCallback(
    (next: ReadonlySet<NodeKind>) => {
      onSearch({ kinds: serializeKindsParam(next, g.presentKinds, nodeCount, g.root !== null, g.ask), open: undefined });
    },
    [g.ask, g.presentKinds, g.root, nodeCount, onSearch],
  );
  const addKind = useCallback(
    (kind: NodeKind) => {
      const next = new Set(g.kinds);
      next.add(kind);
      setKindsSet(next);
    },
    [g.kinds, setKindsSet],
  );
  const toggleKind = useCallback(
    (kind: NodeKind) => {
      const next = new Set(g.kinds);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      setKindsSet(next);
    },
    [g.kinds, setKindsSet],
  );
  const showAllKinds = useCallback(() => setKindsSet(new Set(g.presentKinds)), [g.presentKinds, setKindsSet]);
  const setSeamMap = useCallback(
    () => setKindsSet(new Set<NodeKind>(g.presentKinds.includes("svc") ? ["svc"] : g.presentKinds)),
    [g.presentKinds, setKindsSet],
  );
  return { setKindsSet, addKind, toggleKind, showAllKinds, setSeamMap };
}

export function useGraphLab(
  graph: LabGraph,
  search: LabSearch,
  onSearch: (patch: Partial<LabSearch>) => void,
  opts?: {
    readonly githubOwner?: string | null | undefined;
    readonly onOpenPalette?: (() => void) | undefined;
    readonly isPaletteOpen?: (() => boolean) | undefined;
  },
) {
  const githubOwner = opts?.githubOwner ?? null;
  const g = useGraphScene(graph, search);
  const reachScopeKey = `${search.source ?? ""}|${g.root ?? ""}|${g.dir}|${g.depth}|${search.kinds ?? ""}|${search.seams ?? ""}`;
  const askScopeKey = `${g.ask}|${reachScopeKey}`;
  const hoverScopeKey = hoverEdgeScopeKey(askScopeKey, g.selNode, g.selEdge, g.folding);
  const reachFocusKey = reachTargetScopeKey(g.ask, search.source, g.root);

  const [hoverEdge, setHoverEdge] = useScopedState<string | null>(hoverScopeKey, null);
  const [hoverRow, setHoverRow] = useScopedState<Row | null>(askScopeKey, null);
  const [pinned, setPinned] = useScopedState<string | null>(askScopeKey, null);
  const [offFlags, setOffFlags] = useScopedState<ReadonlySet<string>>(reachScopeKey, EMPTY_FLAG_SET);
  const [savedReachTarget, setSavedReachTarget] = useScopedState<string | null>(reachFocusKey, null);
  const [fitSignal, setFitSignal] = useState(0);
  const [rawFocus, setRawFocus] = useState<{ readonly id: number; readonly rawIds: readonly string[] } | null>(null);

  const activeReachTarget = useMemo(
    () => (g.ask === "reach" ? resolveReachTarget(g.idx, g.target, savedReachTarget) : null),
    [g.ask, g.idx, g.target, savedReachTarget],
  );

  const focusRequest = useMemo<FocusRequest | null>(() => {
    if (!rawFocus || !g.scene) return null;
    const mapped = [...project(g.scene, rawFocus.rawIds)];
    return mapped.length > 0 ? { id: rawFocus.id, nodeIds: mapped } : null;
  }, [g.scene, rawFocus]);

  const sections = useMemo(
    () => (g.flat ? answer(g.ask, { idx: g.idx, scene: g.flat, target: g.target, reachTarget: activeReachTarget, githubOwner }) : []),
    [activeReachTarget, g.ask, g.flat, g.idx, g.target, githubOwner],
  );
  const pinnedRow = useMemo(() => sections.flatMap((s) => s.rows).find((r) => r.id === pinned) ?? null, [sections, pinned]);
  const outcome = useMemo(() => (g.flat ? whatIf(g.flat, offFlags) : null), [g.flat, offFlags]);
  const flags = useMemo(() => (g.flat ? flagsIn(g.flat) : []), [g.flat]);

  const active = hoverRow ?? pinnedRow ?? (g.ask === "path" ? (sections[0]?.rows[0] ?? null) : null);
  const preview = useMemo(() => (active?.cut || active?.lost ? { cut: active.cut ?? [], lost: active.lost ?? [] } : outcome), [active, outcome]);
  const cut = useMemo(() => (g.scene && preview ? project(g.scene, preview.cut) : null), [g.scene, preview]);
  const lost = useMemo(() => (g.scene && preview ? project(g.scene, preview.lost) : null), [g.scene, preview]);
  const highlight = useMemo(() => computeHighlight(g.scene, active, hoverEdge), [g.scene, active, hoverEdge]);

  const nameOf = useCallback((id: string) => g.idx.nodes.get(id)?.name ?? g.scene?.nodes.get(id)?.name ?? id, [g.idx, g.scene]);
  const focusNodes = useCallback((rawIds: readonly string[]) => {
    if (rawIds.length === 0) return;
    setRawFocus((prev) => ({ id: (prev?.id ?? 0) + 1, rawIds }));
  }, []);
  const preserveReachTarget = useCallback(
    (nextNodeId: string | null) => {
      setSavedReachTarget(nextSavedReachTarget(g.idx, g.ask, activeReachTarget, nextNodeId));
    },
    [activeReachTarget, g.ask, g.idx, setSavedReachTarget],
  );
  const clearStalePin = useCallback(
    (nextKind: "node" | "edge", nextId: string | null) => {
      if (!shouldClearPinnedOnSelection(pinned, pinnedRow, nextKind, nextId)) return;
      setPinned(null);
      setHoverRow(null);
    },
    [pinned, pinnedRow, setHoverRow, setPinned],
  );
  const reRoot = useCallback(
    (id: string | null, d?: Direction) => {
      setHoverEdge(null);
      setPinned(null);
      setHoverRow(null);
      setSavedReachTarget(null);
      onSearch({ root: id ?? undefined, dir: d ?? (id === null ? undefined : search.dir), depth: id === null ? undefined : search.depth, sel: id ?? undefined, open: undefined });
    },
    [onSearch, search.dir, search.depth, setHoverEdge, setHoverRow, setPinned, setSavedReachTarget],
  );
  const selectNode = useCallback(
    (id: string | null) => {
      setHoverEdge(null);
      clearStalePin("node", id);
      preserveReachTarget(id);
      onSearch({ sel: id ?? undefined });
    },
    [clearStalePin, onSearch, preserveReachTarget, setHoverEdge],
  );
  const revealNode = useCallback(
    (id: string) => {
      setHoverEdge(null);
      clearStalePin("node", id);
      preserveReachTarget(id);
      onSearch(computeRevealPatch(g, graph.nodes.length, id));
      focusNodes([id]);
    },
    [clearStalePin, focusNodes, g, graph.nodes.length, onSearch, preserveReachTarget, setHoverEdge],
  );
  const selectEdge = useCallback(
    (id: string) => {
      setHoverEdge(null);
      clearStalePin("edge", id);
      preserveReachTarget(null);
      onSearch({ sel: id });
      const endpoints = seamEndpointIds(g.idx, g.scene, id);
      if (endpoints.length > 0) focusNodes(endpoints);
    },
    [clearStalePin, focusNodes, g.idx, g.scene, onSearch, preserveReachTarget, setHoverEdge],
  );
  const openNode = useCallback(
    (id: string) => {
      if (g.scene?.nodes.get(id)?.fold) onSearch({ open: [...g.open, id] });
      else reRoot(id);
    },
    [g.open, g.scene, onSearch, reRoot],
  );

  const kindControls = useKindControls(g, graph.nodes.length, onSearch);

  const pickerRef = useRef<HTMLInputElement | null>(null);
  const triggerFit = useCallback(() => setFitSignal((n) => n + 1), []);
  const clearFocus = useCallback(() => {
    setHoverEdge(null);
    setPinned(null);
    setHoverRow(null);
    setOffFlags(EMPTY_FLAG_SET);
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement && document.activeElement.closest("aside[aria-label='Ask the graph']")) {
      document.activeElement.blur();
    }
  }, [setHoverEdge, setHoverRow, setOffFlags, setPinned]);
  const handleEscape = useCallback(() => {
    clearFocus();
    setSavedReachTarget(null);
    onSearch({ sel: undefined });
  }, [clearFocus, onSearch, setSavedReachTarget]);
  const handleSlash = useCallback(() => {
    if (opts?.onOpenPalette) {
      opts.onOpenPalette();
    } else {
      pickerRef.current?.focus();
    }
  }, [opts]);

  useLabKeyboard({
    onSearch,
    reRoot,
    root: g.root,
    dir: g.dir,
    depth: g.depth,
    fullDepth: g.fullDepth,
    target: g.target,
    onFit: triggerFit,
    onEscape: handleEscape,
    onSlash: handleSlash,
    isPaletteOpen: opts?.isPaletteOpen,
  });

  const questions = useMemo(
    () => buildQuestions(g.idx, g.flat, flags.length, g.ask, g.root, g.target, activeReachTarget),
    [activeReachTarget, flags.length, g.ask, g.flat, g.idx, g.root, g.target],
  );
  const focusBanner = useMemo(
    () => computeFocusBanner(g.scene, outcome, offFlags, pinnedRow, hoverRow, nameOf),
    [g.scene, hoverRow, nameOf, offFlags, outcome, pinnedRow],
  );

  return {
    ...g,
    sections,
    pinned,
    setPinned,
    offFlags,
    setOffFlags,
    clearFlags: () => setOffFlags(EMPTY_FLAG_SET),
    clearFocus,
    preserveReachTarget,
    setHoverEdge,
    setHoverRow,
    outcome,
    cut,
    lost,
    highlight,
    nameOf,
    focusNodes,
    reRoot,
    selectNode,
    revealNode,
    selectEdge,
    openNode,
    ...kindControls,
    pickerRef,
    questions,
    fitSignal,
    triggerFit,
    focusRequest,
    focusBanner,
  };
}

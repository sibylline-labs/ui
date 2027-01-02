"use client";

/**
 * Interactive HiDPI Canvas 2D architecture graph explorer (`GraphLab`).
 *
 * Pick a root (or inspect the whole estate), a direction and a depth; filter by node kind and seam
 * type; render as bands, rings or a web on a smooth pan/zoom Canvas 2D surface; then ask it
 * questions whose answers illuminate and frame their evidence on the canvas.
 */
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { cn } from "../cn.ts";
import { Button } from "../components/button.tsx";
import type { QuestionId, Row } from "./ask.ts";
import { AskPanel } from "./ask-panel.tsx";
import { GraphCanvas } from "./canvas.tsx";
import { ContextTray } from "./context-tray.tsx";
import { EstateSwitcher } from "./estate-switcher.tsx";
import { Inspector, type NodeInspectorSlotContext } from "./inspector.tsx";
import { LabHeader } from "./lab-header.tsx";
import type { LayoutKind } from "./layout.ts";
import type { LabEdge, LabGraph, LabNode, NodeKind } from "./model.ts";
import type { Direction, GraphIndex } from "./scene.ts";
import { activeSource, boundaryNodeCount, scopeToSource } from "./source-scope.ts";
import { asCsv, useGraphLab } from "./use-graph-lab.ts";
import { serializeKindsParam } from "./view-mode.ts";

export type LabSearch = {
  readonly root?: string | undefined;
  readonly dir?: Direction | undefined;
  readonly depth?: number | undefined;
  readonly layout?: LayoutKind | undefined;
  readonly kinds?: string | undefined;
  readonly seams?: string | undefined;
  readonly fold?: boolean | undefined;
  readonly ask?: QuestionId | undefined;
  readonly sel?: string | undefined;
  readonly open?: string[] | undefined;
  readonly source?: string | undefined;
};

export type GraphLabCommandContext = {
  readonly graph: LabGraph;
  readonly idx: GraphIndex;
  readonly selectedNode: LabNode | null;
  readonly selectedEdge: LabEdge | null;
  readonly githubOwner: string | null;
  readonly kinds: ReadonlySet<NodeKind>;
  readonly presentKinds: readonly NodeKind[];
  readonly layoutKind: LayoutKind;
  readonly root: string | null;
  readonly inspect: (id: string) => void;
  readonly frame: (ids: readonly string[]) => void;
  readonly walk: (id: string | null, dir?: Direction) => void;
  readonly seamMap: () => void;
  readonly showAll: () => void;
  readonly toggleKind: (kind: NodeKind) => void;
  readonly layout: (layout: LayoutKind) => void;
  readonly fit: () => void;
};

export type GraphLabProps = {
  /** Normalized `LabGraph` (or convert Pragma JSON via `labGraphFromPragma()`). */
  readonly graph: LabGraph;
  /** Optional controlled search/URL state. When omitted, `GraphLab` manages internal state. */
  readonly search?: LabSearch | undefined;
  readonly onSearch?: ((patch: Partial<LabSearch>) => void) | undefined;
  /** Initial state when running uncontrolled. */
  readonly initialSearch?: LabSearch | undefined;
  /** Toolbar title. Defaults to `"Graph"`. */
  readonly title?: string | undefined;
  /** Heading element used for the toolbar title (`"h1"` for standalone pages, `"h2"` when embedded). */
  readonly headingLevel?: "h1" | "h2" | undefined;
  /** Optional navigation links rendered beside the title on `sm+` screens. */
  readonly headerLinks?: ReactNode;
  /** Optional GitHub org/owner for clickable source declaration links. */
  readonly githubOwner?: string | null | undefined;
  /** Whether the Ask panel opens by default on desktop (`>= lg`). Defaults to `true`. */
  readonly defaultAskOpen?: boolean | undefined;
  /** `"live"` shows drift/monitor status in the header; `"snapshot"` shows static node/seam counts. */
  readonly telemetryMode?: "live" | "snapshot" | undefined;
  /** Optional external command palette opener (⌘K / `/`). */
  readonly onOpenPalette?: (() => void) | undefined;
  /** Optional check returning whether an external command palette is currently open. */
  readonly isPaletteOpen?: (() => boolean) | undefined;
  /** Optional render slot to bind host command palettes to Graph Lab actions. */
  readonly renderCommands?: ((ctx: GraphLabCommandContext) => ReactNode) | undefined;
  /** Optional extra buttons appended to the Node Inspector action row. */
  readonly renderNodeHeaderActions?: ((node: LabNode) => ReactNode) | undefined;
  /** Optional custom Node Agent Prompt card (e.g. enriched with host live telemetry). */
  readonly renderNodeAgentPrompt?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
  /** Optional extra sections rendered inside the Node Inspector. */
  readonly renderNodeSections?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
  /** Extra classes on the root `.graph-lab` container (defaults to full-height flex column). */
  readonly className?: string | undefined;
};

function mergeSearch(prev: LabSearch, patch: Partial<LabSearch>): LabSearch {
  const next: Record<string, unknown> = { ...prev };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return next as LabSearch;
}

function CanvasPane({
  lab,
  inspectorOpen,
  onSearch,
}: {
  readonly lab: ReturnType<typeof useGraphLab>;
  readonly inspectorOpen: boolean;
  readonly onSearch: (patch: Partial<LabSearch>) => void;
}) {
  if (!lab.scene || !lab.layout) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-ui text-ink-2">That root isn't in your graph.</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => lab.reRoot(null)}>
          Show whole estate
        </Button>
      </div>
    );
  }
  if (lab.scene.nodes.size === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-ui text-ink-2">Nothing to draw: every node kind is filtered out.</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => onSearch({ kinds: undefined, seams: undefined, open: undefined })}>
          Reset filters
        </Button>
      </div>
    );
  }
  const showContextTray = lab.withheld.total > 0 || lab.largeEstate;
  return (
    <GraphCanvas
      scene={lab.scene}
      layout={lab.layout}
      fitKey={lab.fitKey}
      fitSignal={lab.fitSignal}
      focusRequest={lab.focusRequest}
      highlight={lab.highlight}
      focusBanner={lab.focusBanner}
      inspectorOpen={inspectorOpen}
      onClearFocus={lab.clearFocus}
      cut={lab.cut}
      lost={lab.lost}
      selected={lab.drawnSel}
      selectedEdge={lab.drawnEdge}
      onSelectNode={lab.selectNode}
      onSelectEdge={lab.selectEdge}
      onOpenNode={lab.openNode}
      nameOf={lab.nameOf}
      hasContextTray={showContextTray}
      contextTray={
        showContextTray ? (
          <ContextTray
            shownCount={lab.scene.reach.depth.size}
            isSeamMap={lab.kinds.size === 1 && lab.kinds.has("svc")}
            largeEstate={lab.largeEstate}
            withheldItems={lab.withheld.items}
            withheldTotal={lab.withheld.total}
            inspectorOpen={inspectorOpen}
            onAddKind={lab.addKind}
            onShowAll={lab.showAllKinds}
            onSeamMap={lab.setSeamMap}
          />
        ) : null
      }
    />
  );
}

function InspectorPane({
  lab,
  githubOwner,
  onSearch,
  renderNodeHeaderActions,
  renderNodeAgentPrompt,
  renderNodeSections,
}: {
  readonly lab: ReturnType<typeof useGraphLab>;
  readonly githubOwner: string | null;
  readonly onSearch: (patch: Partial<LabSearch>) => void;
  readonly renderNodeHeaderActions?: ((node: LabNode) => ReactNode) | undefined;
  readonly renderNodeAgentPrompt?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
  readonly renderNodeSections?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
}) {
  if (!lab.scene || (lab.selNode === null && lab.selEdge === null)) return null;
  const edge = lab.selEdge !== null && lab.idx.edges.has(lab.selEdge) ? lab.selEdge : null;
  return (
    <Inspector
      idx={lab.idx}
      scene={lab.scene}
      node={lab.selNode}
      edge={edge}
      githubOwner={githubOwner}
      onClose={() => {
        lab.setHoverEdge(null);
        lab.preserveReachTarget(null);
        onSearch({ sel: undefined });
      }}
      onSelect={lab.revealNode}
      onSelectEdge={lab.selectEdge}
      onHoverEdge={lab.setHoverEdge}
      onFocusNodes={lab.focusNodes}
      onRoot={(id, d) => lab.reRoot(id, d)}
      onTrace={(id) => {
        lab.setHoverEdge(null);
        lab.setPinned(null);
        lab.setHoverRow(null);
        onSearch({ ask: "path", sel: id });
      }}
      onUnfold={(id) => {
        lab.preserveReachTarget(null);
        onSearch({ open: [...lab.open, id], sel: undefined });
      }}
      onFold={(id) => {
        lab.preserveReachTarget(null);
        onSearch({ open: [...lab.open].filter((o) => o !== id), sel: undefined });
      }}
      foldOfMember={lab.foldOfMember}
      renderNodeHeaderActions={renderNodeHeaderActions}
      renderNodeAgentPrompt={renderNodeAgentPrompt}
      renderNodeSections={renderNodeSections}
    />
  );
}

/** What asking `q` puts in the address. A question about secrets brings them back when the kinds shown leave them out. */
function askingFor(q: QuestionId, lab: ReturnType<typeof useGraphLab>, kindsChosen: boolean, nodeCount: number): Partial<LabSearch> {
  const bringsSecrets = (q === "secrets" || q === "trust") && kindsChosen && !lab.kinds.has("secret") && lab.presentKinds.includes("secret");
  if (!bringsSecrets) return { ask: q === "relies" ? undefined : q };
  return { ask: q, kinds: serializeKindsParam(new Set(lab.kinds).add("secret"), lab.presentKinds, nodeCount, lab.root !== null, q), open: undefined };
}

export function GraphLab({
  graph: whole,
  search: controlledSearch,
  onSearch: controlledOnSearch,
  initialSearch,
  title = "Graph",
  headingLevel = "h1",
  headerLinks,
  githubOwner = null,
  defaultAskOpen = true,
  telemetryMode = "live",
  onOpenPalette,
  isPaletteOpen,
  renderCommands,
  renderNodeHeaderActions,
  renderNodeAgentPrompt,
  renderNodeSections,
  className,
}: GraphLabProps) {
  const [internalSearch, setInternalSearch] = useState<LabSearch>(() => initialSearch ?? {});
  const search = controlledSearch ?? internalSearch;
  const onSearch = useCallback(
    (patch: Partial<LabSearch>) => {
      if (controlledOnSearch) controlledOnSearch(patch);
      else setInternalSearch((prev) => mergeSearch(prev, patch));
    },
    [controlledOnSearch],
  );

  const source = activeSource(whole, search.source);
  const graph = useMemo(() => scopeToSource(whole, source), [whole, source]);
  const lab = useGraphLab(graph, search, onSearch, { githubOwner, onOpenPalette, isPaletteOpen });
  const [askOpen, setAskOpen] = useState(defaultAskOpen);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileAsk, setMobileAsk] = useState(false);
  const [mobileControls, setMobileControls] = useState(false);

  const showFilters = filtersOpen || lab.activeFilterCount > 0;
  const hasCustomView = lab.root !== null || lab.layoutKind !== "bands" || !lab.folding || lab.activeFilterCount > 0;

  const handleRowClick = (r: Row) => {
    if (r.flag !== undefined) {
      const f = r.flag;
      lab.setOffFlags((prev) => {
        const next = new Set(prev);
        if (next.has(f)) next.delete(f);
        else next.add(f);
        return next;
      });
      return;
    }
    if (r.selectEdge !== undefined) {
      lab.preserveReachTarget(null);
      onSearch({ sel: r.selectEdge });
      lab.setPinned(r.id);
      lab.focusNodes([...r.nodes, ...(r.lost ?? [])]);
      setMobileAsk(false);
      return;
    }
    if (r.select !== undefined) {
      lab.preserveReachTarget(r.select);
      onSearch({ sel: r.select });
    }
    if (r.id.startsWith("reach-pick:")) {
      lab.setPinned(null);
      lab.setHoverRow(null);
      lab.focusNodes([...r.nodes, ...(r.lost ?? [])]);
      setMobileAsk(false);
      return;
    }
    const nextPinned = lab.pinned === r.id ? null : r.id;
    lab.setPinned(nextPinned);
    if (nextPinned !== null) lab.focusNodes([...r.nodes, ...(r.lost ?? [])]);
    setMobileAsk(false);
  };

  const handleFrameRow = (r: Row) => {
    lab.setPinned(r.id);
    lab.focusNodes([...r.nodes, ...(r.lost ?? [])]);
    setMobileAsk(false);
  };

  const handleResetAll = () => {
    onSearch({
      kinds: serializeKindsParam(new Set(lab.presentKinds), lab.presentKinds, graph.nodes.length, lab.root !== null, lab.ask),
      seams: undefined,
      open: undefined,
    });
  };

  const inspectorOpen = lab.scene !== null && (lab.selNode !== null || lab.selEdge !== null);
  const estateBoundary = useMemo(() => boundaryNodeCount(graph, source), [graph, source]);
  const sceneBoundary = useMemo(
    () => (lab.scene ? boundaryNodeCount(graph, source, new Set(lab.scene.reach.depth.keys())) : 0),
    [graph, lab.scene, source],
  );

  const commandCtx: GraphLabCommandContext | null = renderCommands
    ? {
        graph,
        idx: lab.idx,
        selectedNode: lab.selNode !== null ? (lab.idx.nodes.get(lab.selNode) ?? null) : null,
        selectedEdge: lab.selEdge !== null ? (lab.idx.edges.get(lab.selEdge) ?? null) : null,
        githubOwner,
        kinds: lab.kinds,
        presentKinds: lab.presentKinds,
        layoutKind: lab.layoutKind,
        root: lab.root,
        inspect: lab.revealNode,
        frame: lab.focusNodes,
        walk: lab.reRoot,
        seamMap: lab.setSeamMap,
        showAll: lab.showAllKinds,
        toggleKind: lab.toggleKind,
        layout: (layout) => onSearch({ layout: layout === "bands" ? undefined : layout }),
        fit: lab.triggerFit,
      }
    : null;

  return (
    <div className={cn("graph-lab flex min-h-0 flex-1 flex-col overflow-hidden bg-ground text-ink", className)}>
      {/* On a phone the inspector has the whole screen: the graph's own controls come back when it closes. */}
      <div className={cn("contents", inspectorOpen && "max-lg:hidden")}>
        <LabHeader
          idx={lab.idx}
          graph={graph}
          scene={lab.scene}
          title={title}
          headingLevel={headingLevel}
          telemetryMode={telemetryMode}
          root={lab.root}
          dir={lab.dir}
          depth={lab.depth}
          fullDepth={lab.fullDepth}
          layoutKind={lab.layoutKind}
          folding={lab.folding}
          askOpen={askOpen}
          mobileAsk={mobileAsk}
          mobileControls={mobileControls}
          showFilters={showFilters}
          activeFilterCount={lab.activeFilterCount}
          hasCustomView={hasCustomView}
          presentKinds={lab.presentKinds}
          presentTypes={lab.presentTypes}
          kinds={lab.kinds}
          types={lab.types}
          counts={lab.counts}
          boundaryCount={sceneBoundary}
          links={headerLinks}
          pickerRef={lab.pickerRef}
          nameOf={lab.nameOf}
          onToggleAsk={() => setAskOpen((o) => !o)}
          onToggleMobileAsk={() => setMobileAsk((o) => !o)}
          onToggleMobileControls={() => setMobileControls((o) => !o)}
          onToggleFilters={() => setFiltersOpen((o) => !o)}
          onSearch={onSearch}
          onPickRoot={(id) => lab.reRoot(id, id === null ? undefined : lab.dir)}
          onInspectNode={lab.revealNode}
          onKinds={lab.setKindsSet}
          onTypes={(next) => onSearch({ seams: asCsv(next, lab.presentTypes), open: undefined })}
          onSeamMap={lab.setSeamMap}
          onResetAll={handleResetAll}
          onOpenPalette={onOpenPalette}
        />

        <EstateSwitcher
          graph={whole}
          source={source}
          boundary={estateBoundary}
          onSource={(next) => onSearch({ source: next ?? undefined, root: undefined, dir: undefined, depth: undefined, sel: undefined, open: undefined })}
        />
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        {(askOpen || mobileAsk) && lab.flat && (
          <AskPanel
            // Between `lg` and `xl` there is room for the graph and one panel: the inspector takes the place of the questions.
            className={cn(!mobileAsk && "hidden lg:flex", !askOpen && "lg:hidden", inspectorOpen && "lg:max-xl:hidden", mobileAsk && "max-lg:absolute max-lg:inset-0 max-lg:z-30")}
            questions={lab.questions}
            question={lab.ask}
            onQuestion={(q) => onSearch(askingFor(q, lab, search.kinds !== undefined, graph.nodes.length))}
            sections={lab.sections}
            pinned={lab.pinned}
            offFlags={lab.offFlags}
            onHover={lab.setHoverRow}
            onRow={handleRowClick}
            onFrameRow={handleFrameRow}
            outcome={lab.outcome}
            nameOf={lab.nameOf}
            onClearFlags={lab.clearFlags}
          />
        )}
        <CanvasPane lab={lab} inspectorOpen={inspectorOpen} onSearch={onSearch} />
        <InspectorPane
          lab={lab}
          githubOwner={githubOwner}
          onSearch={onSearch}
          renderNodeHeaderActions={renderNodeHeaderActions}
          renderNodeAgentPrompt={renderNodeAgentPrompt}
          renderNodeSections={renderNodeSections}
        />
      </div>

      {commandCtx !== null && renderCommands ? renderCommands(commandCtx) : null}
    </div>
  );
}

"use client";

/**
 * Top toolbar and collapsible filter bar for the Graph Lab.
 */
import { Filter, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { cn } from "../cn.ts";
import { Button } from "../components/button.tsx";
import { SegmentedControl } from "../components/segmented-control.tsx";
import { CommandJump, DepthStepper, FilterBar } from "./controls.tsx";
import type { LabSearch } from "./lab.tsx";
import type { LayoutKind } from "./layout.ts";
import type { EdgeType, LabGraph, NodeKind } from "./model.ts";
import { RelativeTimestamp } from "./primitives.tsx";
import type { Direction, GraphIndex, Scene } from "./scene.ts";
import { plural } from "./text.ts";

export type LabHeaderProps = {
  readonly idx: GraphIndex;
  readonly graph: LabGraph;
  readonly scene: Scene | null;
  readonly title: string;
  readonly headingLevel: "h1" | "h2";
  readonly telemetryMode: "live" | "snapshot";
  readonly root: string | null;
  readonly dir: Direction;
  readonly depth: number;
  readonly fullDepth: number;
  readonly layoutKind: LayoutKind;
  readonly folding: boolean;
  readonly askOpen: boolean;
  readonly mobileAsk: boolean;
  readonly mobileControls: boolean;
  readonly showFilters: boolean;
  readonly activeFilterCount: number;
  readonly hasCustomView: boolean;
  readonly presentKinds: readonly NodeKind[];
  readonly presentTypes: readonly EdgeType[];
  readonly kinds: ReadonlySet<NodeKind>;
  readonly types: ReadonlySet<EdgeType>;
  readonly counts: { readonly node: ReadonlyMap<NodeKind, number>; readonly seam: ReadonlyMap<EdgeType, number> };
  /** Boundary nodes in the visible scene that sit outside any single estate source. */
  readonly boundaryCount?: number | undefined;
  readonly links?: ReactNode;
  readonly pickerRef: RefObject<HTMLInputElement | null>;
  readonly nameOf: (id: string) => string;
  readonly onToggleAsk: () => void;
  readonly onToggleMobileAsk: () => void;
  readonly onToggleMobileControls: () => void;
  readonly onToggleFilters: () => void;
  readonly onSearch: (patch: Partial<LabSearch>) => void;
  readonly onPickRoot: (id: string | null) => void;
  readonly onInspectNode: (id: string) => void;
  readonly onKinds: (next: Set<NodeKind>) => void;
  readonly onTypes: (next: Set<EdgeType>) => void;
  readonly onSeamMap: () => void;
  readonly onResetAll: () => void;
  readonly onOpenPalette?: (() => void) | undefined;
};

const DIR_OPTIONS = [
  { value: "out", label: "Depends on →" },
  { value: "in", label: "← Depended on by" },
  { value: "both", label: "Both" },
] as const;

const LAYOUT_OPTIONS = [
  { value: "bands", label: "Bands" },
  { value: "radial", label: "Rings" },
  { value: "web", label: "Web" },
] as const;

const TOOLBAR_SEGMENT_CLASS =
  "w-auto gap-0.5 p-0.5 [&_[data-slot=segmented-control-item]]:min-h-6.5 [&_[data-slot=segmented-control-item]]:px-1.5 [&_[data-slot=segmented-control-item]]:py-0.5 [&_[data-slot=segmented-control-item]]:text-micro xl:[&_[data-slot=segmented-control-item]]:px-2.5";

function ToolbarControls(props: LabHeaderProps) {
  const { root, dir, depth, fullDepth, layoutKind, folding } = props;
  return (
    <div className={cn("w-full flex-wrap items-center gap-2 lg:w-auto lg:gap-1.5 xl:gap-2", props.mobileControls ? "flex" : "hidden lg:flex")}>
      {root !== null && (
        <>
          <div title="Direction (D)">
            <SegmentedControl aria-label="Direction" size="sm" className={TOOLBAR_SEGMENT_CLASS} value={dir} options={DIR_OPTIONS} onValueChange={(v) => props.onSearch({ dir: v === "out" ? undefined : v })} />
          </div>
          <DepthStepper disabled={false} depth={depth} max={fullDepth} onChange={(d) => props.onSearch({ depth: d })} />
        </>
      )}
      <div title="Layout (1 bands, 2 rings, 3 web)">
        <SegmentedControl aria-label="Layout" size="sm" className={TOOLBAR_SEGMENT_CLASS} value={layoutKind} options={LAYOUT_OPTIONS} onValueChange={(v) => props.onSearch({ layout: v === "bands" ? undefined : v })} />
      </div>
      <button
        type="button"
        aria-pressed={folding}
        onClick={() => props.onSearch({ fold: folding ? false : undefined, open: undefined })}
        className={cn(
          "h-8 shrink-0 cursor-pointer rounded-md border px-2.5 text-micro font-medium whitespace-nowrap transition-colors duration-150 lg:px-2 xl:px-2.5",
          folding ? "border-accent/50 bg-accent/10 text-ink" : "border-hairline-strong bg-panel text-ink-3 hover:text-ink-2",
        )}
        title="Fold fans of leaves into one counted node"
      >
        Fold fans
      </button>
      <button
        type="button"
        aria-expanded={props.showFilters}
        onClick={props.onToggleFilters}
        className={cn(
          "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-micro font-medium whitespace-nowrap transition-colors duration-150 lg:px-2 xl:px-2.5",
          props.showFilters ? "border-accent/50 bg-accent/10 text-ink" : "border-hairline-strong bg-panel text-ink-2 hover:text-ink",
        )}
      >
        <Filter className="size-3" aria-hidden="true" />
        Filters
        {props.activeFilterCount > 0 && <span className="rounded-xs bg-accent px-1.5 font-mono text-micro text-ground tabular-nums">{props.activeFilterCount}</span>}
      </button>
    </div>
  );
}

function EstateTelemetry({
  graph,
  scene,
  boundaryCount = 0,
  mode,
}: {
  readonly graph: LabGraph;
  readonly scene: Scene | null;
  readonly boundaryCount?: number | undefined;
  readonly mode: "live" | "snapshot";
}) {
  const hasObservations = graph.nodes.some((n) => n.envs.length > 0);
  const driftLabel = graph.drift.length > 0 ? `${graph.drift.length} drifting` : hasObservations ? "no drift" : "monitors not live";
  return (
    <div data-slot="lab-telemetry" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-micro text-ink-3 tabular-nums lg:ml-auto lg:flex-nowrap">
      {scene && (
        <span className="whitespace-nowrap">
          {plural(scene.reach.depth.size, "node")}
          {boundaryCount > 0 ? ` (${boundaryCount} boundary)` : ""} · {plural(scene.reach.edges.length, "seam")}
        </span>
      )}
      {graph.generatedAt && (
        <span title={graph.generatedAt} suppressHydrationWarning className="hidden whitespace-nowrap 2xl:inline">
          · <RelativeTimestamp iso={graph.generatedAt} />
        </span>
      )}
      {mode === "live" && (
        <span className={cn("whitespace-nowrap", graph.drift.length > 0 ? "text-danger" : "lg:hidden xl:inline")}>· {driftLabel}</span>
      )}
    </div>
  );
}

export function LabHeader(props: LabHeaderProps) {
  const TitleTag = props.headingLevel;
  return (
    <header className="border-b border-hairline bg-ground">
      <div data-slot="lab-toolbar" className="flex flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2 lg:gap-x-1.5 lg:px-5 xl:gap-x-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={props.askOpen ? "Hide questions" : "Show questions"}
          onClick={props.onToggleAsk}
          className="hidden size-8 min-h-0 lg:inline-flex"
        >
          {props.askOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
        </Button>
        <span className="lg:hidden">
          <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" aria-expanded={props.mobileAsk} onClick={props.onToggleMobileAsk}>
            {props.mobileAsk ? "Graph" : "Ask"}
          </Button>
        </span>
        <TitleTag className="shrink-0 font-display text-lead font-medium text-ink xl:mr-0.5">{props.title}</TitleTag>
        {props.links === undefined ? null : <span className="mx-0.5 hidden shrink-0 items-center gap-3 sm:flex xl:mx-2 xl:gap-4">{props.links}</span>}

        <span className="ml-auto lg:hidden">
          <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" aria-expanded={props.mobileControls} onClick={props.onToggleMobileControls}>
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            {props.mobileControls ? "Hide" : "Controls"}
            {props.hasCustomView ? <span aria-hidden="true" className="size-1.5 rounded-[50%] bg-accent" /> : null}
          </Button>
        </span>

        <CommandJump
          idx={props.idx}
          graph={props.graph}
          root={props.root}
          nameOf={props.nameOf}
          inputRef={props.pickerRef}
          onPickRoot={props.onPickRoot}
          onInspectNode={props.onInspectNode}
        />

        {props.onOpenPalette && (
          <button
            type="button"
            onClick={props.onOpenPalette}
            aria-label="Open command palette (⌘K)"
            title="Command palette (⌘K or /)"
            className="hidden h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-hairline-strong bg-panel px-2 font-mono text-micro text-ink-3 transition-colors duration-150 hover:border-rule hover:text-ink sm:inline-flex lg:hidden"
          >
            <span>⌘K</span>
          </button>
        )}

        <ToolbarControls {...props} />
        <EstateTelemetry graph={props.graph} scene={props.scene} boundaryCount={props.boundaryCount} mode={props.telemetryMode} />
      </div>

      {props.showFilters && (
        <FilterBar
          className={cn(!props.mobileControls && "max-lg:hidden")}
          presentKinds={props.presentKinds}
          presentTypes={props.presentTypes}
          kinds={props.kinds}
          types={props.types}
          counts={props.counts}
          onKinds={props.onKinds}
          onTypes={props.onTypes}
          onServicesOnly={props.onSeamMap}
          onResetAll={props.onResetAll}
        />
      )}
    </header>
  );
}

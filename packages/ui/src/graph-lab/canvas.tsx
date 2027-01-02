"use client";

/**
 * Hardware-accelerated HTML5 Canvas 2D surface for the Graph Lab.
 */
import { Maximize2, Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../cn.ts";
import { Button } from "../components/button.tsx";
import type { Layout } from "./layout.ts";
import type { Scene } from "./scene.ts";
import { CanvasTooltip, FocusBanner, LayerCue, Legend, ShortcutsButton } from "./canvas-overlays.tsx";
import { Minimap } from "./minimap.tsx";
import { useCanvasEngine } from "./use-canvas-engine.ts";

export type Highlight = {
  readonly nodes: ReadonlySet<string>;
  readonly edges: ReadonlySet<string>;
} | null;

export type FocusRequest = {
  readonly id: number;
  readonly nodeIds: readonly string[];
};

export type CanvasProps = {
  readonly scene: Scene;
  readonly layout: Layout;
  readonly fitKey: string;
  readonly fitSignal: number;
  readonly focusRequest: FocusRequest | null;
  readonly highlight: Highlight;
  readonly focusBanner: {
    readonly label: string;
    readonly detail?: string | undefined;
    readonly nodeIds: readonly string[];
    readonly preview?: boolean | undefined;
  } | null;
  readonly inspectorOpen: boolean;
  readonly onClearFocus: () => void;
  readonly cut: ReadonlySet<string> | null;
  readonly lost: ReadonlySet<string> | null;
  readonly selected: string | null;
  readonly selectedEdge: string | null;
  readonly onSelectNode: (id: string | null, e?: { shift: boolean }) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onOpenNode: (id: string) => void;
  readonly nameOf: (id: string) => string;
  readonly hasContextTray?: boolean | undefined;
  readonly contextTray?: ReactNode;
};

const BEHIND_INSPECTOR = "max-lg:hidden max-2xl:@max-2xl:hidden";

export function GraphCanvas(props: CanvasProps) {
  const engine = useCanvasEngine({ ...props, hasContextTray: props.hasContextTray ?? Boolean(props.contextTray) });
  const cursorClass = engine.cursorMode === "grabbing" ? "cursor-grabbing" : engine.cursorMode === "pointer" ? "cursor-pointer" : "cursor-grab";
  const showLayerCue =
    props.layout.kind === "bands" &&
    engine.bandWindow !== null &&
    (engine.bandWindow.offLeft > 0 || engine.bandWindow.offRight > 0);
  const layerCue =
    showLayerCue && engine.bandWindow !== null ? (
      <LayerCue
        window={engine.bandWindow}
        isRooted={props.scene.root !== null}
        inline={props.focusBanner !== null}
        className={
          props.focusBanner !== null
            ? cn(
                props.inspectorOpen && BEHIND_INSPECTOR,
                props.inspectorOpen
                  ? "2xl:@[60rem]:col-start-3 2xl:@[60rem]:justify-self-end"
                  : "@[60rem]:col-start-3 @[60rem]:justify-self-end",
              )
            : props.inspectorOpen
              ? cn(BEHIND_INSPECTOR, "lg:right-94 2xl:right-3")
              : undefined
        }
        onStep={engine.stepBand}
      />
    ) : null;

  return (
    <div className="@container relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div ref={engine.containerRef} className="graph-lab-canvas relative min-h-0 min-w-0 flex-1 touch-none overflow-hidden">
        <canvas
          ref={engine.canvasRef}
          tabIndex={0}
          aria-label="Interactive architecture graph. Drag or scroll to pan, pinch to zoom, arrow keys pan, plus and minus zoom, F fits."
          className={cn(
            "block size-full select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
            cursorClass,
          )}
          {...engine.handlers}
          onKeyDown={(e) => {
            const step = 72;
            if (e.key === "=" || e.key === "+") {
              e.preventDefault();
              engine.zoomBy(1.25);
            } else if (e.key === "-") {
              e.preventDefault();
              engine.zoomBy(1 / 1.25);
            } else if (e.key === "0") {
              e.preventDefault();
              engine.fit();
            } else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const dx = e.key === "ArrowLeft" ? step : e.key === "ArrowRight" ? -step : 0;
              const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
              engine.panBy(dx, dy);
            }
          }}
        />

        {props.focusBanner ? (
          <FocusBanner
            label={props.focusBanner.label}
            detail={props.focusBanner.detail}
            preview={props.focusBanner.preview}
            inspectorOpen={props.inspectorOpen}
            layerCue={layerCue}
            onFrame={() => engine.frameNodeIds(props.focusBanner?.nodeIds ?? [])}
            onClear={props.onClearFocus}
          />
        ) : (
          layerCue
        )}

        {engine.tip && <CanvasTooltip tip={engine.tip} tipElRef={engine.tipElRef} viewport={engine.size} nameOf={props.nameOf} />}

        <div
          className={cn("absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2 transition-all duration-200", props.inspectorOpen && [BEHIND_INSPECTOR, "lg:right-94 2xl:right-3"])}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Minimap layout={props.layout} scene={props.scene} palette={engine.palette} onCentre={engine.centreOn} handleRef={engine.minimapRef} />
          <div className="flex items-center gap-0.5 rounded-lg border border-hairline-strong bg-panel p-0.5 shadow-soft">
            <Button type="button" variant="ghost" size="icon" className="size-7 min-h-0" aria-label="Zoom out" onClick={() => engine.zoomBy(1 / 1.3)}>
              <Minus />
            </Button>
            <span ref={engine.zoomTextRef} className="w-10 text-center font-mono text-micro text-ink-3 tabular-nums">
              100%
            </span>
            <Button type="button" variant="ghost" size="icon" className="size-7 min-h-0" aria-label="Zoom in" onClick={() => engine.zoomBy(1.3)}>
              <Plus />
            </Button>
            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-hairline" />
            <Button type="button" variant="ghost" size="icon" className="size-7 min-h-0" aria-label="Fit the graph (F)" title="Fit (F)" onClick={engine.fit}>
              <Maximize2 />
            </Button>
            <ShortcutsButton />
          </div>
        </div>

        <Legend scene={props.scene} className={props.inspectorOpen ? BEHIND_INSPECTOR : undefined} />
      </div>

      {props.contextTray}
    </div>
  );
}

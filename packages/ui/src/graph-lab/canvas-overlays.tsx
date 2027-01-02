"use client";

/**
 * Floating HUD overlays for the Graph Lab canvas: hover tooltip, collapsible Key legend,
 * keyboard shortcuts popover, and active-lens focus banner.
 */
import { ChevronLeft, ChevronRight, Crosshair, HelpCircle, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "../cn.ts";
import { Button } from "../components/button.tsx";
import type { EdgeType, NodeKind } from "./model.ts";
import { asLabel, KIND_WORD, type Scene, type SceneEdge, type SceneNode, TYPE_WORD } from "./scene.ts";
import { type BandWindow, positionTooltipEl } from "./camera.ts";
import { dashOf, FOLD_ICON, KIND_ICON, KIND_TEXT, TYPE_COLOR, TYPE_TEXT, widthOf } from "./palette.ts";
import { BreakableText } from "./primitives.tsx";
import { plural } from "./text.ts";

export function formatFoldedSecretBadge(secretCount: number): string {
  return `· ${plural(secretCount, "secret")}`;
}

export type HoverTipData =
  | { readonly kind: "node"; readonly node: SceneNode; readonly inCount: number; readonly outCount: number; readonly x: number; readonly y: number }
  | { readonly kind: "edge"; readonly edge: SceneEdge; readonly x: number; readonly y: number };

function useDismissPopover(open: boolean, ref: React.RefObject<HTMLDivElement | null>, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose, open, ref]);
}

function NodeTooltipBody({ node, inCount, outCount }: { readonly node: SceneNode; readonly inCount: number; readonly outCount: number }) {
  const secret = node.secrets > 0;
  const Icon = node.fold ? FOLD_ICON : KIND_ICON[node.kind];
  const colorClass = KIND_TEXT[node.kind];
  const label = node.fold ? "Folded fan" : asLabel(KIND_WORD[node.kind]);
  return (
    <>
      <div className="flex items-center gap-1.5 text-ink-3">
        <Icon className={cn("size-3 shrink-0", colorClass)} aria-hidden="true" />
        <span>{label}</span>
        {node.drift !== null && <span className="text-danger">· drift</span>}
        {node.fold && secret && <span className="text-(--gl-secret)">{formatFoldedSecretBadge(node.secrets)}</span>}
      </div>
      <div className="mt-0.5 truncate text-ui font-medium text-ink">{node.name}</div>
      <div className="mt-1 flex items-center gap-2 font-mono text-ink-3 tabular-nums">
        <span>{inCount} in</span>
        <span>·</span>
        <span>{outCount} out</span>
        <span className="ml-auto font-sans text-ink-3/80">{node.fold ? "Double-click to unfold" : "Double-click to walk"}</span>
      </div>
    </>
  );
}

function edgeFactSummary(e: SceneEdge): string {
  const s = e.edge;
  if (!s) return `${e.members.length} seams, folded`;
  const parts: string[] = [];
  if (s.via) parts.push(`via ${s.via}`);
  if (s.provenance !== "authored") parts.push(s.provenance);
  if (s.type === "calls") {
    parts.push(s.open ? `open: ${s.open.because}` : s.trustAnchors ? "anchored" : "unanchored");
  }
  if (s.envelope) parts.push("wire");
  if (s.drift) parts.push(`drift (${s.drift})`);
  return parts.join(" · ");
}

function EdgeTooltipBody({ edge, nameOf }: { readonly edge: SceneEdge; readonly nameOf: (id: string) => string }) {
  return (
    <>
      <div className="font-medium break-words text-ink">
        <BreakableText>{nameOf(edge.from)}</BreakableText>{" "}
        <span className={TYPE_TEXT[edge.type]}>{edge.type.replace(/_/g, " ")}</span>{" "}
        <BreakableText>{nameOf(edge.to)}</BreakableText>
      </div>
      <div className="mt-1 text-ink-3">{edgeFactSummary(edge)}</div>
      {edge.edge?.site && (
        <div className="mt-1 truncate font-mono text-ink-3">
          {edge.edge.site.repo}/{edge.edge.site.path}
        </div>
      )}
    </>
  );
}

export function CanvasTooltip({
  tip,
  tipElRef,
  viewport,
  nameOf,
}: {
  readonly tip: HoverTipData;
  readonly tipElRef: React.RefObject<HTMLDivElement | null>;
  readonly viewport: { readonly w: number; readonly h: number };
  readonly nameOf: (id: string) => string;
}) {
  useEffect(() => {
    positionTooltipEl(tipElRef.current, tip.x, tip.y, viewport.w, viewport.h);
  }, [tip, tipElRef, viewport.h, viewport.w]);

  return (
    <div
      ref={tipElRef}
      className="pointer-events-none absolute top-0 left-0 z-20 max-w-76 rounded-lg border border-hairline-strong bg-raised px-3 py-2 text-micro shadow-panel"
    >
      {tip.kind === "node" ? <NodeTooltipBody node={tip.node} inCount={tip.inCount} outCount={tip.outCount} /> : <EdgeTooltipBody edge={tip.edge} nameOf={nameOf} />}
    </div>
  );
}

export function LayerCue({
  window: win,
  isRooted,
  inline = false,
  className,
  onStep,
}: {
  readonly window: BandWindow;
  readonly isRooted: boolean;
  readonly inline?: boolean | undefined;
  readonly className?: string | undefined;
  readonly onStep: (dir: -1 | 1) => void;
}) {
  const same = win.firstVisible === win.lastVisible;
  const label = isRooted
    ? same
      ? `Band ${win.firstVisible + 1} of ${win.total}`
      : `Bands ${win.firstVisible + 1}–${win.lastVisible + 1} of ${win.total}`
    : same
      ? `Layer ${win.firstVisible}`
      : `Layers ${win.firstVisible}–${win.lastVisible}`;
  const tail = !isRooted && win.offRight > 0 ? ` · ${win.offRight} more` : "";
  return (
    <div
      role="group"
      aria-label="Graph layers"
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        inline ? "pointer-events-auto shrink-0" : "absolute top-3 right-3 z-10",
        "flex items-center gap-0.5 rounded-lg border border-hairline-strong bg-panel p-0.5 font-mono text-micro text-ink-2 shadow-soft tabular-nums transition-all duration-200",
        className,
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 min-h-0"
        aria-label="Previous layer"
        disabled={win.offLeft === 0}
        onClick={() => onStep(-1)}
      >
        <ChevronLeft />
      </Button>
      <span className="px-1.5 whitespace-nowrap">
        {label}
        {tail && <span className="text-ink-3">{tail}</span>}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 min-h-0"
        aria-label="Next layer"
        disabled={win.offRight === 0}
        onClick={() => onStep(1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

export function FocusBanner({
  label,
  detail,
  preview = false,
  inspectorOpen,
  layerCue,
  onFrame,
  onClear,
}: {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly preview?: boolean | undefined;
  readonly inspectorOpen: boolean;
  readonly layerCue?: ReactNode;
  readonly onFrame: () => void;
  readonly onClear: () => void;
}) {
  const hasCue = Boolean(layerCue);
  return (
    <div
      className={cn(
        "pointer-events-none absolute top-3 right-3 left-3 z-10",
        inspectorOpen && "lg:right-94 2xl:right-3",
        hasCue
          ? cn(
              "flex flex-col items-center gap-2",
              inspectorOpen
                ? "2xl:@[60rem]:grid 2xl:@[60rem]:grid-cols-[1fr_minmax(0,auto)_1fr] 2xl:@[60rem]:items-center"
                : "@[60rem]:grid @[60rem]:grid-cols-[1fr_minmax(0,auto)_1fr] @[60rem]:items-center",
            )
          : "flex justify-center",
      )}
    >
      <div
        data-slot="focus-banner"
        data-state={preview ? "preview" : "pinned"}
        className={cn(
          "pointer-events-auto flex min-w-0 max-w-[min(28rem,100%)] items-center gap-2 rounded-sm border bg-raised py-1 pr-1.5 pl-3 text-micro shadow-panel",
          preview ? "border-dashed border-hairline-strong" : "border-hairline-strong",
          hasCue &&
            (inspectorOpen
              ? "2xl:@[60rem]:col-start-2 2xl:@[60rem]:justify-self-center"
              : "@[60rem]:col-start-2 @[60rem]:justify-self-center"),
        )}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0 rounded-[50%]",
            preview ? "border border-accent bg-transparent" : "bg-accent",
          )}
        />
        {preview && (
          <span data-slot="focus-banner-mode" className="shrink-0 font-mono text-ink-3">
            Preview
          </span>
        )}
        <span className="min-w-0 truncate font-medium text-ink">{label}</span>
        {detail && <span data-slot="focus-banner-detail" className="hidden shrink-0 font-mono text-ink-3 tabular-nums sm:inline">{detail}</span>}
        <Button type="button" variant="ghost" size="sm" className="min-h-7 shrink-0 px-2 py-0.5 text-micro" onClick={onFrame} title="Frame highlighted nodes">
          <Crosshair aria-hidden="true" />
          Frame
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-7 min-h-0" aria-label="Clear focus (Esc)" onClick={onClear}>
          <X />
        </Button>
      </div>
      {layerCue}
    </div>
  );
}

const SHORTCUTS: readonly { readonly keys: string; readonly label: string }[] = [
  { keys: "/", label: "Jump to node or root" },
  { keys: "F · 0", label: "Fit graph to view" },
  { keys: "1 2 3", label: "Bands · Rings · Web" },
  { keys: "E", label: "Whole estate" },
  { keys: "D", label: "Cycle walk direction" },
  { keys: "[ ]", label: "Adjust hop depth" },
  { keys: "R", label: "Walk from selection" },
  { keys: "+ −", label: "Zoom in / out" },
  { keys: "←↑↓→", label: "Pan focused canvas" },
  { keys: "Esc", label: "Clear selection" },
];

export function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissPopover(open, boxRef, close);
  return (
    <div ref={boxRef} className="relative">
      <Button type="button" variant="ghost" size="icon" className="size-7 min-h-0" aria-label="Keyboard shortcuts" aria-expanded={open} title="Shortcuts" onClick={() => setOpen((o) => !o)}>
        <HelpCircle />
      </Button>
      {open && (
        <div className="absolute right-0 bottom-10 z-30 w-64 rounded-lg border border-hairline-strong bg-raised p-3 text-micro shadow-panel">
          <div className="mb-2 font-medium text-ink">Keyboard shortcuts</div>
          <dl className="space-y-1.5">
            {SHORTCUTS.map((s) => (
              <div key={s.keys} className="flex items-center justify-between gap-3">
                <dt className="text-ink-2">{s.label}</dt>
                <dd className="shrink-0 rounded-xs border border-hairline-strong bg-sunken px-1.5 py-0.5 font-mono text-ink-3">{s.keys}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}

function LegendLine({ color, dash, w = 1.6 }: { readonly color: string; readonly dash?: string | undefined; readonly w?: number }) {
  return (
    <svg width="24" height="8" aria-hidden="true" className="shrink-0">
      <line x1="1" y1="4" x2="23" y2="4" stroke={color} strokeWidth={w} strokeDasharray={dash} strokeLinecap="round" />
    </svg>
  );
}

export function Legend({ scene, className }: { readonly scene: Scene; readonly className?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismissPopover(open, boxRef, close);

  const kinds = useMemo(() => [...new Set([...scene.nodes.values()].map((n) => n.kind))] as NodeKind[], [scene]);
  const types = useMemo(() => [...new Set(scene.edges.map((e) => e.type))] as EdgeType[], [scene]);
  const vias = useMemo(() => [...new Set(scene.edges.flatMap((e) => (e.edge?.via ? [e.edge.via] : [])))].toSorted(), [scene]);
  const derived = useMemo(() => scene.edges.some((e) => e.edge && e.edge.provenance === "derived"), [scene]);

  return (
    <div ref={boxRef} className={cn("absolute bottom-3 left-3 z-10", className)} onPointerDown={(e) => e.stopPropagation()}>
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-2 w-64 max-w-[calc(100vw-1.5rem)] space-y-2.5 rounded-lg border border-hairline-strong bg-panel p-3 text-micro text-ink-3 shadow-panel">
          <div className="space-y-1">
            <div className="font-mono text-ink-3">Nodes</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1">
              {kinds.map((k) => {
                const Icon = KIND_ICON[k];
                return (
                  <div key={k} className="flex items-center gap-1.5 text-ink-2">
                    <Icon className={cn("size-3 shrink-0", KIND_TEXT[k])} aria-hidden="true" />
                    <span className="truncate">{asLabel(KIND_WORD[k])}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="space-y-1 border-t border-hairline pt-2">
            <div className="font-mono text-ink-3">Seams</div>
            {types.map((t) => (
              <div key={t} className="flex items-center gap-2 text-ink-2">
                <LegendLine color={TYPE_COLOR[t]} dash={t === "reads" ? "3 3" : undefined} w={widthOf(t)} />
                <span>{asLabel(TYPE_WORD[t])}</span>
              </div>
            ))}
            {vias.map((v) => (
              <div key={v} className="flex items-center gap-2 text-ink-2">
                <LegendLine color="var(--color-ink-3)" dash={dashOf("calls", v, "authored")} />
                <span>Via {v}</span>
              </div>
            ))}
            {derived && (
              <div className="flex items-center gap-2 text-ink-2">
                <LegendLine color="var(--color-ink-3)" dash="2 4" />
                <span>Derived, not authored</span>
              </div>
            )}
            <div className="flex items-center gap-2 text-ink-2">
              <LegendLine color="var(--color-danger)" />
              <span>Open drift</span>
            </div>
          </div>
          <div className="border-t border-hairline pt-1.5 text-ink-3">Drag or scroll to pan · pinch to zoom · select a node to inspect</div>
        </div>
      )}
      <button
        type="button"
        className="flex min-h-9 cursor-pointer items-center justify-between gap-4 rounded-lg border border-hairline-strong bg-panel px-3 py-1.5 text-left text-micro text-ink-3 shadow-soft hover:text-ink-2 sm:min-h-0"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        Key <span aria-hidden="true">{open ? "–" : "+"}</span>
      </button>
    </div>
  );
}

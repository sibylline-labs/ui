"use client";

/**
 * Context Tray for the Graph Lab canvas: docks as a compact footer bar below the canvas on narrow
 * (< @2xl) viewports and floats bottom-center on @2xl+ canvases to surface withheld node counts
 * with one-click layer toggles, or a Seam map reset when viewing all nodes.
 */
import { Layers, Plus } from "lucide-react";

import { cn } from "../cn.ts";
import type { NodeKind } from "./model.ts";
import { KIND_ICON, KIND_TEXT } from "./palette.ts";
import { asLabel, KIND_PLURAL, KIND_WORD } from "./scene.ts";
import { plural } from "./text.ts";
import type { WithheldKindItem } from "./view-mode.ts";

export function formatContextTrayShown(shownCount: number, isSeamMap: boolean): string {
  return isSeamMap ? plural(shownCount, "service") : `${shownCount} shown`;
}

export function formatWithheldKindTitle(kind: NodeKind, count: number): string {
  return `Show ${plural(count, KIND_WORD[kind], KIND_PLURAL[kind])}`;
}

export function formatContextTrayAllNodes(shownCount: number): string {
  return shownCount === 1 ? "1 node" : `All ${plural(shownCount, "node")}`;
}

export type ContextTrayProps = {
  readonly shownCount: number;
  readonly isSeamMap: boolean;
  readonly largeEstate: boolean;
  readonly withheldItems: readonly WithheldKindItem[];
  readonly withheldTotal: number;
  readonly inspectorOpen: boolean;
  readonly onAddKind: (kind: NodeKind) => void;
  readonly onShowAll: () => void;
  readonly onSeamMap: () => void;
};

export function ContextTray({
  shownCount,
  isSeamMap,
  largeEstate,
  withheldItems,
  withheldTotal,
  inspectorOpen,
  onAddKind,
  onShowAll,
  onSeamMap,
}: ContextTrayProps) {
  if (withheldTotal === 0 && !largeEstate) return null;

  const visibleChips = inspectorOpen ? [] : withheldItems.slice(0, 3);
  const unnamed = withheldTotal - visibleChips.reduce((sum, { count }) => sum + count, 0);

  return (
    <div
      data-slot="context-tray"
      className={cn(
        inspectorOpen
          ? "pointer-events-none absolute right-58 bottom-3 left-24 z-10 hidden justify-center 2xl:flex"
          : "flex shrink-0 border-t border-hairline bg-ground px-4 py-1.5 @2xl:pointer-events-none @2xl:absolute @2xl:right-58 @2xl:bottom-3 @2xl:left-24 @2xl:z-10 @2xl:justify-center @2xl:border-t-0 @2xl:bg-transparent @2xl:p-0",
      )}
    >
      <div
        role="region"
        aria-label="Withheld graph layers"
        onPointerDown={(e) => e.stopPropagation()}
        className={cn(
          "pointer-events-auto flex max-w-full items-center text-micro",
          inspectorOpen
            ? "gap-1.5 rounded-sm border border-hairline-strong bg-raised/95 px-2.5 py-1 shadow-panel"
            : "w-full justify-between gap-2 @2xl:w-auto @2xl:justify-start @2xl:gap-1.5 @2xl:rounded-sm @2xl:border @2xl:border-hairline-strong @2xl:bg-raised/95 @2xl:px-2.5 @2xl:py-1 @2xl:shadow-panel",
        )}
      >
        {withheldTotal > 0 ? (
          <>
            <span className="min-w-0 truncate font-mono text-ink-2 tabular-nums @2xl:shrink-0 @2xl:overflow-visible">
              {formatContextTrayShown(shownCount, isSeamMap)} · <span className="text-ink-3">{withheldTotal} withheld</span>
            </span>
            <span aria-hidden="true" className={cn("mx-0.5 h-3.5 w-px shrink-0 bg-hairline", !inspectorOpen && "hidden @2xl:block")} />
            {visibleChips.map(({ kind, count }) => {
              const Icon = KIND_ICON[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onAddKind(kind)}
                  title={formatWithheldKindTitle(kind, count)}
                  className="hidden h-6 shrink-0 cursor-pointer items-center gap-1 rounded-xs border border-hairline bg-panel px-2 text-micro whitespace-nowrap text-ink-2 transition-colors duration-150 hover:border-hairline-strong hover:text-ink @5xl:inline-flex"
                >
                  <Plus className="size-2.5 text-ink-3" aria-hidden="true" />
                  <Icon className={cn("size-3", KIND_TEXT[kind])} aria-hidden="true" />
                  <span>{asLabel(KIND_PLURAL[kind])}</span>
                  <span className="font-mono text-ink-3 tabular-nums">{count}</span>
                </button>
              );
            })}
            {visibleChips.length > 0 && unnamed > 0 ? (
              <span className="hidden shrink-0 font-mono whitespace-nowrap text-ink-3 tabular-nums @5xl:inline">+{unnamed} more</span>
            ) : null}
            <button
              type="button"
              onClick={onShowAll}
              className={cn(
                "shrink-0 cursor-pointer font-medium whitespace-nowrap text-accent transition-colors duration-150 hover:text-accent-strong",
                inspectorOpen
                  ? "px-1.5 underline decoration-accent/40 underline-offset-2"
                  : "inline-flex h-7 items-center rounded-xs border border-hairline-strong bg-panel px-2.5 hover:border-accent/60 @2xl:inline-block @2xl:h-auto @2xl:border-0 @2xl:bg-transparent @2xl:px-1.5 @2xl:underline @2xl:decoration-accent/40 @2xl:underline-offset-2",
              )}
            >
              Show all
            </button>
          </>
        ) : (
          <>
            <span className="min-w-0 truncate font-mono text-ink-3 tabular-nums @2xl:shrink-0 @2xl:overflow-visible">{formatContextTrayAllNodes(shownCount)}</span>
            <span aria-hidden="true" className={cn("mx-0.5 h-3.5 w-px shrink-0 bg-hairline", !inspectorOpen && "hidden @2xl:block")} />
            <button
              type="button"
              onClick={onSeamMap}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-xs border border-hairline-strong bg-panel px-2.5 text-micro font-medium whitespace-nowrap text-ink transition-colors duration-150 hover:border-accent/60 hover:text-accent @2xl:h-6"
            >
              <Layers className="size-3 text-accent" aria-hidden="true" />
              Seam map
            </button>
          </>
        )}
      </div>
    </div>
  );
}

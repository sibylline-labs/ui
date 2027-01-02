"use client";

/**
 * Header and filter controls for the Graph Lab: instant command jump (`/`), hop depth stepper,
 * and a collapsible kind/seam filter ribbon with quick presets.
 */
import {
  Combobox as UiCombobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@ui-sdk/react/combobox";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Globe, Layers, Search, X } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "../cn.ts";
import {
  computeStripScrollStep,
  EMPTY_MENU_SCROLL_STATE,
  EMPTY_STRIP_SCROLL_STATE,
  formatMenuScrollHint,
  formatMenuVisibleRange,
  formatStripScrollHint,
  measureMenuScrollContainer,
  measureStripScrollContainer,
  sameMenuScrollState,
  sameStripScrollState,
  type MenuScrollState,
  type StripScrollState,
} from "./menu-scroll.ts";
import type { EdgeType, LabGraph, NodeKind } from "./model.ts";
import { asLabel, type GraphIndex, KIND_PLURAL, KIND_WORD, TYPE_WORD } from "./scene.ts";
import { KIND_ICON, KIND_TEXT, TYPE_BG } from "./palette.ts";
import { plural } from "./text.ts";
import { useSyncedScrollState } from "./use-synced-scroll-state.ts";

export function DepthStepper({
  depth,
  max,
  onChange,
  disabled,
}: {
  readonly depth: number;
  readonly max: number;
  readonly onChange: (d: number | undefined) => void;
  readonly disabled: boolean;
}) {
  const shown = depth === 0 || depth >= max ? "all" : String(depth);
  return (
    <div
      className={cn(
        "flex h-7 items-center gap-1 rounded-md border border-hairline-strong bg-panel px-1.5 text-micro text-ink-3",
        disabled && "pointer-events-none opacity-40",
      )}
      title="Hops walked ([ and ])"
    >
      <span className="pl-0.5">Hops</span>
      <button
        type="button"
        aria-label="Fewer hops"
        className="size-5 cursor-pointer rounded-sm text-ink-2 hover:bg-ink/6 hover:text-ink"
        onClick={() => onChange(Math.max(1, (depth === 0 ? max : depth) - 1))}
      >
        –
      </button>
      <span className="w-6 text-center font-mono text-ink tabular-nums">{shown}</span>
      <button
        type="button"
        aria-label="More hops"
        className="size-5 cursor-pointer rounded-sm text-ink-2 hover:bg-ink/6 hover:text-ink"
        onClick={() => onChange(depth === 0 || depth + 1 >= max ? 0 : depth + 1)}
      >
        +
      </button>
    </div>
  );
}

function ChipGroup<K extends string>({
  label,
  values,
  on,
  counts,
  word,
  color,
  icon,
  onChange,
}: {
  readonly label: string;
  readonly values: readonly K[];
  readonly on: ReadonlySet<K>;
  readonly counts: ReadonlyMap<K, number>;
  readonly word: (k: K) => string;
  readonly color: (k: K) => string;
  readonly icon?: (k: K) => (typeof KIND_ICON)[NodeKind];
  readonly onChange: (next: Set<K>) => void;
}) {
  return (
    <div className="flex shrink-0 flex-nowrap items-center gap-1 lg:shrink lg:flex-wrap">
      <span className="mr-1 shrink-0 font-mono text-micro font-medium text-ink-3">{label}</span>
      {values.map((k) => {
        const n = counts.get(k) ?? 0;
        const active = on.has(k);
        const Icon = icon?.(k);
        return (
          <button
            key={k}
            data-slot="filter-chip"
            type="button"
            aria-pressed={active}
            title="Click to toggle · alt-click to isolate"
            onClick={(e) => {
              if (e.altKey) return onChange(new Set([k]));
              const next = new Set(on);
              if (next.has(k)) next.delete(k);
              else next.add(k);
              onChange(next);
            }}
            className={cn(
              "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-xs border px-2.5 text-micro whitespace-nowrap transition-colors duration-150",
              active ? "border-hairline-strong bg-panel text-ink" : "border-hairline text-ink-3 line-through decoration-ink-3/50 hover:text-ink-2",
              n === 0 && "opacity-50",
            )}
          >
            {Icon ? <Icon className={cn("size-3", color(k))} aria-hidden="true" /> : <span aria-hidden="true" className={cn("h-0.5 w-3 rounded-xs", color(k))} />}
            {word(k)}
            <span className="font-mono text-ink-3 tabular-nums">{n}</span>
          </button>
        );
      })}
      {on.size < values.length && (
        <button type="button" className="shrink-0 cursor-pointer px-1 text-micro text-accent underline underline-offset-2 hover:text-accent-strong" onClick={() => onChange(new Set(values))}>
          all
        </button>
      )}
    </div>
  );
}

const FILTER_BAR_UNIT = { one: "filter", many: "filters" } as const;

function measureFilterTrack(el: HTMLDivElement): StripScrollState {
  return measureStripScrollContainer(el, "[data-slot='filter-chip']");
}

export function formatFilterBarScrollHint(state: StripScrollState): string | null {
  return formatStripScrollHint(state, FILTER_BAR_UNIT);
}

export function FilterBar({
  presentKinds,
  presentTypes,
  kinds,
  types,
  counts,
  onKinds,
  onTypes,
  onServicesOnly,
  onResetAll,
  className,
}: {
  readonly presentKinds: readonly NodeKind[];
  readonly presentTypes: readonly EdgeType[];
  readonly kinds: ReadonlySet<NodeKind>;
  readonly types: ReadonlySet<EdgeType>;
  readonly counts: { readonly node: ReadonlyMap<NodeKind, number>; readonly seam: ReadonlyMap<EdgeType, number> };
  readonly onKinds: (next: Set<NodeKind>) => void;
  readonly onTypes: (next: Set<EdgeType>) => void;
  readonly onServicesOnly: () => void;
  readonly onResetAll: () => void;
  readonly className?: string | undefined;
}) {
  const {
    scrollState,
    measure: measureTrack,
    measureOnScroll: measureTrackOnScroll,
    reset: resetTrack,
  } = useSyncedScrollState(EMPTY_STRIP_SCROLL_STATE, measureFilterTrack, sameStripScrollState);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const leadingRef = useRef<HTMLDivElement | null>(null);
  const prevLeadingWidthRef = useRef<number | null>(null);
  const wasAtEndRef = useRef(false);

  const measure = useCallback(
    (el: HTMLDivElement) => {
      const next = measureTrack(el);
      wasAtEndRef.current = next.overflows && !next.canScrollRight;
    },
    [measureTrack],
  );

  const measureOnScroll = useCallback(
    (el: HTMLDivElement) => {
      const next = measureTrackOnScroll(el);
      wasAtEndRef.current = next.overflows && !next.canScrollRight;
    },
    [measureTrackOnScroll],
  );

  const bindTrack = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) return;
      trackRef.current = node;
      measure(node);
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure(node));
      observer?.observe(node);
      const inner = node.firstElementChild;
      if (inner instanceof HTMLElement) observer?.observe(inner);
      return () => {
        observer?.disconnect();
        if (trackRef.current === node) trackRef.current = null;
        prevLeadingWidthRef.current = null;
        wasAtEndRef.current = false;
        resetTrack();
      };
    },
    [measure, resetTrack],
  );

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (el === null) return;
    const leading = leadingRef.current;
    if (leading !== null) {
      const nextWidth = leading.getBoundingClientRect().width;
      const prevWidth = prevLeadingWidthRef.current;
      prevLeadingWidthRef.current = nextWidth;
      if (prevWidth !== null && el.scrollLeft > 0) {
        if (wasAtEndRef.current) {
          el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
        } else if (Math.abs(nextWidth - prevWidth) > 0.5) {
          el.scrollLeft = Math.max(0, el.scrollLeft + (nextWidth - prevWidth));
        }
      }
    }
    measure(el);
  }, [presentKinds, presentTypes, kinds, types, counts, measure]);

  const stepScroll = useCallback(
    (dir: -1 | 1) => {
      const el = trackRef.current;
      if (el === null) return;
      const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollBy({
        left: dir * computeStripScrollStep(el.clientWidth),
        behavior: reduced ? "instant" : "smooth",
      });
      measure(el);
    },
    [measure],
  );

  const isServicesOnly = kinds.size === 1 && kinds.has("svc");
  const isFiltered = kinds.size < presentKinds.length || types.size < presentTypes.length;
  const scrollHint = formatFilterBarScrollHint(scrollState);

  return (
    <div data-slot="filter-bar" className={cn("flex items-center border-t border-hairline bg-sunken lg:block", className)}>
      <div className="relative min-w-0 flex-1">
        <div
          ref={bindTrack}
          data-slot="filter-bar-track"
          onScroll={(event) => measureOnScroll(event.currentTarget)}
          onFocus={(event) => measure(event.currentTarget)}
          className="overflow-x-auto scroll-px-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:overflow-visible lg:scroll-px-0"
        >
          <div
            data-slot="filter-bar-items"
            className="inline-flex min-w-full flex-nowrap items-center gap-x-2.5 gap-y-1.5 px-4 py-2 lg:flex lg:w-full lg:flex-wrap lg:gap-x-5 lg:px-6"
          >
            <div ref={leadingRef} className="flex shrink-0 items-center gap-1 border-r border-hairline pr-2.5 lg:border-r-0 lg:pr-0">
              <button
                data-slot="filter-chip"
                type="button"
                aria-pressed={isServicesOnly}
                onClick={isServicesOnly ? onResetAll : onServicesOnly}
                className={cn(
                  "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-xs border px-2.5 text-micro whitespace-nowrap transition-colors duration-150",
                  isServicesOnly ? "border-accent/50 bg-accent/10 font-medium text-ink" : "border-hairline-strong bg-panel text-ink-2 hover:text-ink",
                )}
              >
                <Layers className="size-3 text-accent" aria-hidden="true" />
                Services only
              </button>
              {isFiltered && !isServicesOnly && (
                <button type="button" onClick={onResetAll} className="cursor-pointer px-1.5 text-micro text-ink-3 underline underline-offset-2 hover:text-ink">
                  Reset
                </button>
              )}
            </div>
            <ChipGroup<NodeKind>
              label="Nodes"
              values={presentKinds}
              on={kinds}
              counts={counts.node}
              word={(k) => asLabel(KIND_PLURAL[k])}
              color={(k) => KIND_TEXT[k]}
              icon={(k) => KIND_ICON[k]}
              onChange={onKinds}
            />
            <ChipGroup<EdgeType>
              label="Seams"
              values={presentTypes}
              on={types}
              counts={counts.seam}
              word={(t) => asLabel(TYPE_WORD[t])}
              color={(t) => TYPE_BG[t]}
              onChange={onTypes}
            />
          </div>
        </div>
        {scrollState.canScrollLeft && (
          <div
            aria-hidden="true"
            data-slot="filter-bar-fade-left"
            className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-linear-to-r from-sunken via-sunken/80 to-transparent lg:hidden"
          />
        )}
        {scrollState.canScrollRight && (
          <div
            aria-hidden="true"
            data-slot="filter-bar-fade-right"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-linear-to-l from-sunken via-sunken/80 to-transparent lg:hidden"
          />
        )}
      </div>
      {scrollState.overflows && (
        <div
          role="group"
          aria-label="Scroll filters"
          data-slot="filter-bar-scroll-controls"
          className="flex shrink-0 items-center gap-1 border-l border-hairline bg-sunken py-2 pr-4 pl-1.5 lg:hidden"
        >
          <button
            type="button"
            aria-label="Scroll filters left"
            title={
              scrollState.canScrollLeft && scrollState.beforeCount > 0
                ? `Scroll left · ${plural(scrollState.beforeCount, FILTER_BAR_UNIT.one, FILTER_BAR_UNIT.many)}`
                : "Scroll filters left"
            }
            disabled={!scrollState.canScrollLeft}
            onClick={() => stepScroll(-1)}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-xs border border-hairline-strong bg-panel text-ink-2 transition-colors duration-150 hover:bg-ink/6 hover:text-ink disabled:cursor-default disabled:border-hairline disabled:bg-panel/60 disabled:text-ink-3 disabled:opacity-40"
          >
            <ChevronLeft className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Scroll filters right"
            title={scrollHint ?? "Scroll filters right"}
            disabled={!scrollState.canScrollRight}
            onClick={() => stepScroll(1)}
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-xs border border-hairline-strong bg-panel text-ink-2 transition-colors duration-150 hover:bg-ink/6 hover:text-ink disabled:cursor-default disabled:border-hairline disabled:bg-panel/60 disabled:text-ink-3 disabled:opacity-40"
          >
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

const WHOLE_ESTATE = "__whole_estate__";
const JUMP_MENU_UNIT = { one: "result", many: "results" } as const;

function measureJumpMenu(el: HTMLDivElement): MenuScrollState {
  return measureMenuScrollContainer(el, "[role='option']");
}

export function formatJumpMenuScrollHint(state: MenuScrollState): string | null {
  return formatMenuScrollHint(state, JUMP_MENU_UNIT);
}

function JumpResultsMenu({
  anchor,
  idx,
  results,
}: {
  readonly anchor: HTMLDivElement | null;
  readonly idx: GraphIndex;
  readonly results: readonly (LabGraph["nodes"][number] | null)[];
}) {
  const { scrollState, measure, measureOnScroll, reset } = useSyncedScrollState(
    EMPTY_MENU_SCROLL_STATE,
    measureJumpMenu,
    sameMenuScrollState,
  );
  const listRef = useRef<HTMLDivElement | null>(null);

  const bindList = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) return;
      listRef.current = node;
      measure(node);
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure(node));
      observer?.observe(node);
      return () => {
        observer?.disconnect();
        if (listRef.current === node) listRef.current = null;
        reset();
      };
    },
    [measure, reset],
  );

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el === null || results.length === 0) {
      reset();
      return;
    }
    measure(el);
  }, [results, measure, reset]);

  const scrollHint = formatJumpMenuScrollHint(scrollState);
  const visibleRange = formatMenuVisibleRange(scrollState);

  return (
    <ComboboxContent
      anchor={anchor}
      side="bottom"
      align="start"
      sideOffset={4}
      collisionPadding={8}
      className="z-50 m-0 flex max-h-[min(24rem,var(--available-height))] w-(--anchor-width) max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-lg border border-hairline-strong bg-raised font-sans text-ink shadow-panel outline-none sm:w-96"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ComboboxList
          ref={bindList}
          aria-label="Jump results"
          onScroll={(event) => measureOnScroll(event.currentTarget)}
          className="min-h-0 max-h-80 flex-1 overflow-y-auto overscroll-contain scroll-pt-9 scroll-pb-6 p-1"
        >
          {results.map((n) => {
            const Icon = n === null ? Globe : KIND_ICON[n.kind];
            const deg = n === null ? null : (idx.out.get(n.id)?.length ?? 0) + (idx.in.get(n.id)?.length ?? 0);
            const value = n?.id ?? WHOLE_ESTATE;
            const label = n === null ? "Whole estate" : n.name;
            return (
              <ComboboxItem
                key={value}
                value={value}
                label={label}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-micro text-ink-2 transition-colors outline-none data-highlighted:bg-ink/6 data-highlighted:text-ink"
              >
                <Icon className={cn("size-3.5 shrink-0", n === null ? "text-ink-3" : KIND_TEXT[n.kind])} aria-hidden="true" />
                <span className="truncate font-medium">{label}</span>
                {deg !== null && <span className="ml-auto shrink-0 font-mono text-ink-3 tabular-nums">{deg}</span>}
                <span className={cn("shrink-0 text-ink-3", deg === null && "ml-auto", n === null && "hidden sm:inline")}>
                  {n === null ? "E" : asLabel(KIND_WORD[n.kind])}
                </span>
              </ComboboxItem>
            );
          })}
        </ComboboxList>
        {scrollState.canScrollUp && (
          <div
            aria-hidden="true"
            data-slot="jump-menu-fade-top"
            className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-linear-to-b from-raised via-raised/75 to-transparent"
          />
        )}
        {scrollState.canScrollDown && (
          <div
            aria-hidden="true"
            data-slot="jump-menu-fade-bottom"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-raised via-raised/70 to-transparent"
          />
        )}
      </div>
      {scrollState.overflows && scrollHint !== null && (
        <div
          data-slot="jump-menu-scroll-hint"
          className="flex shrink-0 items-center justify-between gap-2 border-t border-hairline bg-sunken/40 px-2.5 py-1.5 font-mono text-micro text-ink-3"
        >
          <span className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap">
            {scrollState.canScrollDown ? (
              <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronUp className="size-3 shrink-0" aria-hidden="true" />
            )}
            <span>{scrollHint}</span>
          </span>
          {visibleRange !== "" && <span className="shrink-0 whitespace-nowrap tabular-nums">{visibleRange}</span>}
        </div>
      )}
      <div
        data-slot="jump-menu-footer"
        className="hidden shrink-0 items-center justify-between gap-2 border-t border-hairline px-2.5 py-1.5 font-mono text-micro whitespace-nowrap text-ink-3 sm:flex"
      >
        <span>↵ walk</span>
        <span>⇧↵ inspect</span>
      </div>
    </ComboboxContent>
  );
}

function rankJumpCandidates(idx: GraphIndex, nodes: LabGraph["nodes"], rawText: string) {
  const q = rawText.trim().toLowerCase();
  const scored: { readonly n: LabGraph["nodes"][number]; readonly score: number; readonly deg: number }[] = [];
  for (const n of nodes) {
    const name = n.name.toLowerCase();
    const score = q === "" ? (n.kind === "svc" ? 0 : 9) : name.startsWith(q) ? 0 : name.includes(q) ? 1 : n.id.toLowerCase().includes(q) ? 2 : -1;
    if (score >= 0) scored.push({ n, score, deg: (idx.out.get(n.id)?.length ?? 0) + (idx.in.get(n.id)?.length ?? 0) });
  }
  scored.sort(
    (a, b) =>
      a.score - b.score || (a.n.kind === "svc" ? 0 : 1) - (b.n.kind === "svc" ? 0 : 1) || b.deg - a.deg || a.n.name.localeCompare(b.n.name),
  );
  return [null, ...scored.slice(0, 14).map((s) => s.n)];
}

export function CommandJump({
  idx,
  graph,
  root,
  nameOf,
  onPickRoot,
  onInspectNode,
  inputRef,
}: {
  readonly idx: GraphIndex;
  readonly graph: LabGraph;
  readonly root: string | null;
  readonly nameOf: (id: string) => string;
  readonly onPickRoot: (id: string | null) => void;
  readonly onInspectNode: (id: string) => void;
  readonly inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLDivElement | null>(null);
  const blurAfterClose = useRef(false);

  const results = useMemo(() => (open ? rankJumpCandidates(idx, graph.nodes, text) : []), [graph.nodes, idx, open, text]);

  const rootNode = root !== null ? idx.nodes.get(root) : undefined;
  const RootIcon = rootNode ? KIND_ICON[rootNode.kind] : Globe;

  return (
    <div className="relative w-full lg:w-auto">
      <UiCombobox<string>
        open={open}
        value={null}
        query={text}
        filter={false}
        autoHighlight="always"
        loop={false}
        presentation="popover"
        modal={false}
        onQueryChange={(next, details) => {
          setText(details.reason === "input-change" ? next : "");
        }}
        onOpenChange={(next, details) => {
          if (next) {
            blurAfterClose.current = false;
            setOpen(true);
            return;
          }
          if (details.reason === "escape-key") blurAfterClose.current = true;
          setText("");
          setOpen(false);
        }}
        onOpenChangeComplete={(next) => {
          if (next || !blurAfterClose.current) return;
          blurAfterClose.current = false;
          inputRef.current?.blur();
        }}
        onValueChange={(val, details) => {
          if (val === null) return;
          const inspectOnly = details.reason === "item-press" && Boolean(details.event?.shiftKey);
          if (val === WHOLE_ESTATE) onPickRoot(null);
          else if (inspectOnly) onInspectNode(val);
          else onPickRoot(val);
          blurAfterClose.current = true;
          setText("");
          setOpen(false);
        }}
      >
        <div
          ref={setAnchorEl}
          className="flex h-7 w-full items-center gap-1.5 rounded-md border border-hairline-strong bg-panel px-2 transition-colors focus-within:border-accent lg:w-52 xl:w-60 2xl:w-64"
        >
          {rootNode ? (
            <RootIcon className={cn("size-3.5 shrink-0", KIND_TEXT[rootNode.kind])} aria-hidden="true" />
          ) : (
            <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          )}
          <ComboboxInput
            ref={inputRef}
            onFocus={() => {
              blurAfterClose.current = false;
              setOpen(true);
            }}
            placeholder={root === null ? "Whole estate · jump to node" : nameOf(root)}
            aria-label="Jump to node or root"
            className={cn("min-w-0 flex-1 bg-transparent text-micro text-ink outline-none placeholder:text-ink-3", root !== null && "font-medium placeholder:text-ink")}
          />
          {root !== null ? (
            <button
              type="button"
              aria-label="Return to whole estate (E)"
              title="Whole estate (E)"
              onClick={() => {
                setText("");
                setOpen(false);
                onPickRoot(null);
              }}
              className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-ink-3 hover:bg-ink/6 hover:text-ink"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : (
            <kbd className="hidden shrink-0 rounded-xs border border-hairline bg-sunken px-1 font-mono text-micro text-ink-3 lg:inline lg:max-xl:hidden">/</kbd>
          )}
        </div>
        <JumpResultsMenu anchor={anchorEl} idx={idx} results={results} />
      </UiCombobox>
    </div>
  );
}

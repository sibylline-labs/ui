"use client";

/**
 * Scrollable all-lenses dropdown for `AskPanel`.
 *
 * Keeps the full question catalog behind a bounded viewport with token-based edge fades and a
 * pinned footer indicator whenever lenses overflow the visible window, clearing both when all
 * lenses fit or as the user reaches either scroll boundary.
 */
import { ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useState } from "react";
import { cn } from "../cn.ts";
import type { QuestionId } from "./ask.ts";
import { BreakableText } from "./primitives.tsx";
import { plural } from "./text.ts";

const SCROLL_EPS = 1;
const MIN_READABLE_PX = 12;

export type AskMenuQuestion = {
  readonly id: QuestionId;
  readonly text: string;
  readonly available: boolean;
};

export type AskMenuItemMetric = {
  readonly top: number;
  readonly bottom: number;
};

export type AskMenuScrollMetrics = {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly items: readonly AskMenuItemMetric[];
};

export type AskMenuScrollState = {
  readonly overflows: boolean;
  readonly canScrollUp: boolean;
  readonly canScrollDown: boolean;
  readonly aboveCount: number;
  readonly visibleStart: number;
  readonly visibleEnd: number;
  readonly belowCount: number;
  readonly total: number;
};

const EMPTY_SCROLL_STATE: AskMenuScrollState = {
  overflows: false,
  canScrollUp: false,
  canScrollDown: false,
  aboveCount: 0,
  visibleStart: 0,
  visibleEnd: 0,
  belowCount: 0,
  total: 0,
};

export function computeMenuScrollState(metrics: AskMenuScrollMetrics): AskMenuScrollState {
  const total = metrics.items.length;
  const overflows = metrics.clientHeight > 0 && metrics.scrollHeight > metrics.clientHeight + SCROLL_EPS;
  const canScrollUp = overflows && metrics.scrollTop > SCROLL_EPS;
  const canScrollDown = overflows && metrics.scrollTop + metrics.clientHeight < metrics.scrollHeight - SCROLL_EPS;

  if (total === 0) {
    return {
      overflows,
      canScrollUp,
      canScrollDown,
      aboveCount: 0,
      visibleStart: 0,
      visibleEnd: 0,
      belowCount: 0,
      total: 0,
    };
  }

  if (!overflows) {
    return {
      overflows: false,
      canScrollUp: false,
      canScrollDown: false,
      aboveCount: 0,
      visibleStart: 1,
      visibleEnd: total,
      belowCount: 0,
      total,
    };
  }

  const edge = Math.min(MIN_READABLE_PX, Math.max(SCROLL_EPS, metrics.clientHeight / 3));
  let aboveCount = 0;
  let belowCount = 0;
  for (const item of metrics.items) {
    if (item.bottom <= edge) aboveCount += 1;
    else if (item.top >= metrics.clientHeight - edge) belowCount += 1;
  }
  const visibleCount = Math.max(0, total - aboveCount - belowCount);
  return {
    overflows,
    canScrollUp,
    canScrollDown,
    aboveCount,
    visibleStart: visibleCount > 0 ? aboveCount + 1 : 0,
    visibleEnd: visibleCount > 0 ? aboveCount + visibleCount : 0,
    belowCount,
    total,
  };
}

export function formatAskMenuScrollHint(state: AskMenuScrollState): string | null {
  if (!state.overflows) return null;
  if (state.canScrollDown) {
    return state.belowCount > 0
      ? `Scroll · ${plural(state.belowCount, "more lens", "more lenses")}`
      : "Scroll for more";
  }
  if (state.canScrollUp) {
    return state.aboveCount > 0
      ? `Scroll up · ${plural(state.aboveCount, "lens", "lenses")}`
      : "Scroll up";
  }
  return null;
}

export function formatAskMenuVisibleRange(state: AskMenuScrollState): string {
  if (state.total === 0 || state.visibleStart <= 0 || state.visibleEnd < state.visibleStart) return "";
  if (state.visibleStart === state.visibleEnd) return `${state.visibleStart} of ${state.total}`;
  return `${state.visibleStart}\u2013${state.visibleEnd} of ${state.total}`;
}

function sameScrollState(a: AskMenuScrollState, b: AskMenuScrollState): boolean {
  return (
    a.overflows === b.overflows &&
    a.canScrollUp === b.canScrollUp &&
    a.canScrollDown === b.canScrollDown &&
    a.aboveCount === b.aboveCount &&
    a.visibleStart === b.visibleStart &&
    a.visibleEnd === b.visibleEnd &&
    a.belowCount === b.belowCount &&
    a.total === b.total
  );
}

export function AskLensMenu({
  questions,
  question,
  shortLabels,
  onQuestion,
  onClose,
}: {
  readonly questions: readonly AskMenuQuestion[];
  readonly question: QuestionId;
  readonly shortLabels: Readonly<Record<QuestionId, string>>;
  readonly onQuestion: (q: QuestionId) => void;
  readonly onClose: () => void;
}) {
  const [scrollState, setScrollState] = useState<AskMenuScrollState>(EMPTY_SCROLL_STATE);

  const measure = useCallback((el: HTMLDivElement) => {
    const listRect = el.getBoundingClientRect();
    const items = Array.from(el.querySelectorAll<HTMLButtonElement>("[data-slot='ask-menu-item']"), (button) => {
      const rect = button.getBoundingClientRect();
      return { top: rect.top - listRect.top, bottom: rect.bottom - listRect.top };
    });
    const next = computeMenuScrollState({
      scrollTop: el.scrollTop,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      items,
    });
    setScrollState((prev) => (sameScrollState(prev, next) ? prev : next));
  }, []);

  const bindList = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) return;
      measure(node);
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => measure(node));
      observer.observe(node);
      const inner = node.firstElementChild;
      if (inner instanceof HTMLElement) observer.observe(inner);
      return () => observer.disconnect();
    },
    [measure],
  );

  const scrollHint = formatAskMenuScrollHint(scrollState);
  const visibleRange = formatAskMenuVisibleRange(scrollState);

  return (
    <nav
      aria-label="All graph questions"
      data-slot="ask-menu"
      className="mt-2 flex flex-col overflow-hidden rounded-lg border border-hairline bg-panel shadow-soft"
    >
      <div className="relative min-h-0">
        <div
          ref={bindList}
          data-slot="ask-menu-list"
          onScroll={(event) => measure(event.currentTarget)}
          onFocus={(event) => measure(event.currentTarget)}
          className="max-h-60 overflow-y-auto overscroll-contain scroll-pt-6 scroll-pb-8 p-1.5"
        >
          <div className="space-y-0.5">
            {questions.map((q) => (
              <button
                key={q.id}
                data-slot="ask-menu-item"
                type="button"
                onClick={() => {
                  onQuestion(q.id);
                  onClose();
                }}
                aria-pressed={question === q.id}
                className={cn(
                  "flex w-full cursor-pointer items-baseline justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-ui transition-colors duration-150",
                  question === q.id ? "bg-ink/6 font-medium text-ink" : "text-ink-2 hover:bg-ink/4 hover:text-ink",
                  !q.available && question !== q.id && "text-ink-3",
                )}
              >
                <span className="min-w-0 break-words">
                  <BreakableText>{q.text}</BreakableText>
                </span>
                <span className="shrink-0 font-mono text-micro text-ink-3">{shortLabels[q.id]}</span>
              </button>
            ))}
          </div>
        </div>
        {scrollState.canScrollUp && (
          <div
            aria-hidden="true"
            data-slot="ask-menu-fade-top"
            className="pointer-events-none absolute inset-x-0 top-0 h-5 bg-linear-to-b from-panel via-panel/55 to-transparent"
          />
        )}
        {scrollState.canScrollDown && (
          <div
            aria-hidden="true"
            data-slot="ask-menu-fade-bottom"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-panel via-panel/55 to-transparent"
          />
        )}
      </div>
      {scrollState.overflows && scrollHint !== null && (
        <div
          data-slot="ask-menu-scroll-hint"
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
    </nav>
  );
}

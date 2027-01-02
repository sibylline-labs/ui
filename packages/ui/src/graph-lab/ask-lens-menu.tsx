"use client";

/**
 * Scrollable all-lenses dropdown for `AskPanel`.
 *
 * Keeps the full question catalog behind a bounded viewport with token-based edge fades and a
 * pinned footer indicator whenever lenses overflow the visible window, clearing both when all
 * lenses fit or as the user reaches either scroll boundary.
 */
import { ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useLayoutEffect, useRef } from "react";
import { cn } from "../cn.ts";
import type { QuestionId } from "./ask.ts";
import {
  computeMenuScrollState,
  EMPTY_MENU_SCROLL_STATE,
  formatMenuScrollHint,
  formatMenuVisibleRange,
  measureMenuScrollContainer,
  sameMenuScrollState,
  type MenuItemMetric,
  type MenuScrollMetrics,
  type MenuScrollState,
} from "./menu-scroll.ts";
import { BreakableText } from "./primitives.tsx";
import { useSyncedScrollState } from "./use-synced-scroll-state.ts";

const ASK_MENU_UNIT = { one: "lens", many: "lenses" } as const;

function measureAskMenu(el: HTMLDivElement): AskMenuScrollState {
  return measureMenuScrollContainer(el, "[data-slot='ask-menu-item']");
}

export type AskMenuQuestion = {
  readonly id: QuestionId;
  readonly text: string;
  readonly available: boolean;
};

export type AskMenuItemMetric = MenuItemMetric;
export type AskMenuScrollMetrics = MenuScrollMetrics;
export type AskMenuScrollState = MenuScrollState;

export { computeMenuScrollState };

export function formatAskMenuScrollHint(state: AskMenuScrollState): string | null {
  return formatMenuScrollHint(state, ASK_MENU_UNIT);
}

export function formatAskMenuVisibleRange(state: AskMenuScrollState): string {
  return formatMenuVisibleRange(state);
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
  const { scrollState, measure, measureOnScroll, reset } = useSyncedScrollState(
    EMPTY_MENU_SCROLL_STATE,
    measureAskMenu,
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
      const inner = node.firstElementChild;
      if (inner instanceof HTMLElement) observer?.observe(inner);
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
    if (el === null) return;
    measure(el);
  }, [questions, measure]);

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
          onScroll={(event) => measureOnScroll(event.currentTarget)}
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
                  "flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-ui transition-colors duration-150",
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
            className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-linear-to-b from-panel via-panel/75 to-transparent"
          />
        )}
        {scrollState.canScrollDown && (
          <div
            aria-hidden="true"
            data-slot="ask-menu-fade-bottom"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-panel via-panel/70 to-transparent"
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

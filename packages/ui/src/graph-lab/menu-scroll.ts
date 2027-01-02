/**
 * Pure scroll-partition and affordance-copy helpers shared by bounded Graph Lab dropdown menus.
 *
 * Computes whether a bounded scrollable list overflows, which edge fades apply, how many items sit
 * above or below the readable viewport, and concise single-line footer copy that clears at either
 * scroll boundary.
 */
import { plural } from "./text.ts";

const SCROLL_EPS = 1;
const MIN_READABLE_PX = 12;

export type MenuItemMetric = {
  readonly top: number;
  readonly bottom: number;
};

export type MenuScrollMetrics = {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly items: readonly MenuItemMetric[];
};

export type MenuScrollState = {
  readonly overflows: boolean;
  readonly canScrollUp: boolean;
  readonly canScrollDown: boolean;
  readonly aboveCount: number;
  readonly visibleStart: number;
  readonly visibleEnd: number;
  readonly belowCount: number;
  readonly total: number;
};

export type MenuScrollUnit = {
  readonly one: string;
  readonly many: string;
};

export const EMPTY_MENU_SCROLL_STATE: MenuScrollState = {
  overflows: false,
  canScrollUp: false,
  canScrollDown: false,
  aboveCount: 0,
  visibleStart: 0,
  visibleEnd: 0,
  belowCount: 0,
  total: 0,
};

export function computeMenuScrollState(metrics: MenuScrollMetrics): MenuScrollState {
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

export function sameMenuScrollState(a: MenuScrollState, b: MenuScrollState): boolean {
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

export function measureMenuScrollContainer(el: HTMLElement, itemSelector: string): MenuScrollState {
  const listRect = el.getBoundingClientRect();
  const items = Array.from(el.querySelectorAll<HTMLElement>(itemSelector), (item) => {
    const rect = item.getBoundingClientRect();
    return { top: rect.top - listRect.top, bottom: rect.bottom - listRect.top };
  });
  return computeMenuScrollState({
    scrollTop: el.scrollTop,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    items,
  });
}

export function formatMenuScrollHint(state: MenuScrollState, unit: MenuScrollUnit): string | null {
  if (!state.overflows) return null;
  if (state.canScrollDown) {
    return state.belowCount > 0
      ? `Scroll · ${plural(state.belowCount, `more ${unit.one}`, `more ${unit.many}`)}`
      : "Scroll for more";
  }
  if (state.canScrollUp) {
    return state.aboveCount > 0
      ? `Scroll up · ${plural(state.aboveCount, unit.one, unit.many)}`
      : "Scroll up";
  }
  return null;
}

export function formatMenuVisibleRange(state: MenuScrollState): string {
  if (state.total === 0 || state.visibleStart <= 0 || state.visibleEnd < state.visibleStart) return "";
  if (state.visibleStart === state.visibleEnd) return `${state.visibleStart} of ${state.total}`;
  return `${state.visibleStart}\u2013${state.visibleEnd} of ${state.total}`;
}

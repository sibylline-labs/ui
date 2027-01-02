/**
 * Pure scroll-partition and affordance-copy helpers shared by bounded Graph Lab scroll surfaces
 * (vertical panels, dropdown menus, and horizontal filter strips).
 *
 * Computes whether a bounded scrollable container overflows, which edge fades apply, how many items
 * sit off-screen on each side of the readable viewport, and concise single-line footer copy that
 * clears at either scroll boundary.
 */
import { plural } from "./text.ts";

const SCROLL_EPS = 1;
const MIN_READABLE_PX = 12;
const MIN_HORIZONTAL_READABLE_PX = 24;
const MIN_STRIP_STEP_PX = 120;
const STRIP_STEP_RATIO = 0.72;

export type VerticalScrollMetrics = {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
};

export type VerticalScrollState = {
  readonly overflows: boolean;
  readonly canScrollUp: boolean;
  readonly canScrollDown: boolean;
};

export const EMPTY_VERTICAL_SCROLL_STATE: VerticalScrollState = {
  overflows: false,
  canScrollUp: false,
  canScrollDown: false,
};

export function computeVerticalScrollState(metrics: VerticalScrollMetrics): VerticalScrollState {
  const overflows = metrics.clientHeight > 0 && metrics.scrollHeight > metrics.clientHeight + SCROLL_EPS;
  const canScrollUp = overflows && metrics.scrollTop > SCROLL_EPS;
  const canScrollDown = overflows && metrics.scrollTop + metrics.clientHeight < metrics.scrollHeight - SCROLL_EPS;
  return { overflows, canScrollUp, canScrollDown };
}

export function sameVerticalScrollState(a: VerticalScrollState, b: VerticalScrollState): boolean {
  return a.overflows === b.overflows && a.canScrollUp === b.canScrollUp && a.canScrollDown === b.canScrollDown;
}

export function measureVerticalScrollContainer(el: HTMLElement): VerticalScrollState {
  return computeVerticalScrollState({
    scrollTop: el.scrollTop,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
  });
}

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
  const { overflows, canScrollUp, canScrollDown } = computeVerticalScrollState(metrics);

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

function formatVisibleRange(state: {
  readonly total: number;
  readonly visibleStart: number;
  readonly visibleEnd: number;
}): string {
  if (state.total === 0 || state.visibleStart <= 0 || state.visibleEnd < state.visibleStart) return "";
  if (state.visibleStart === state.visibleEnd) return `${state.visibleStart} of ${state.total}`;
  return `${state.visibleStart}\u2013${state.visibleEnd} of ${state.total}`;
}

export function formatMenuVisibleRange(state: MenuScrollState): string {
  return formatVisibleRange(state);
}

export type StripItemMetric = {
  readonly left: number;
  readonly right: number;
};

export type StripScrollMetrics = {
  readonly scrollLeft: number;
  readonly clientWidth: number;
  readonly scrollWidth: number;
  readonly items: readonly StripItemMetric[];
};

export type StripScrollState = {
  readonly overflows: boolean;
  readonly canScrollLeft: boolean;
  readonly canScrollRight: boolean;
  readonly beforeCount: number;
  readonly visibleStart: number;
  readonly visibleEnd: number;
  readonly afterCount: number;
  readonly total: number;
};

export const EMPTY_STRIP_SCROLL_STATE: StripScrollState = {
  overflows: false,
  canScrollLeft: false,
  canScrollRight: false,
  beforeCount: 0,
  visibleStart: 0,
  visibleEnd: 0,
  afterCount: 0,
  total: 0,
};

export function computeStripScrollState(metrics: StripScrollMetrics): StripScrollState {
  const total = metrics.items.length;
  const overflows = metrics.clientWidth > 0 && metrics.scrollWidth > metrics.clientWidth + SCROLL_EPS;
  const canScrollLeft = overflows && metrics.scrollLeft > SCROLL_EPS;
  const canScrollRight = overflows && metrics.scrollLeft + metrics.clientWidth < metrics.scrollWidth - SCROLL_EPS;

  if (total === 0) {
    return {
      overflows,
      canScrollLeft,
      canScrollRight,
      beforeCount: 0,
      visibleStart: 0,
      visibleEnd: 0,
      afterCount: 0,
      total: 0,
    };
  }

  if (!overflows) {
    return {
      overflows: false,
      canScrollLeft: false,
      canScrollRight: false,
      beforeCount: 0,
      visibleStart: 1,
      visibleEnd: total,
      afterCount: 0,
      total,
    };
  }

  const edge = Math.min(MIN_HORIZONTAL_READABLE_PX, Math.max(SCROLL_EPS, metrics.clientWidth / 3));
  let beforeCount = 0;
  let afterCount = 0;
  for (const item of metrics.items) {
    if (item.right <= edge) beforeCount += 1;
    else if (item.left >= metrics.clientWidth - edge) afterCount += 1;
  }
  const visibleCount = Math.max(0, total - beforeCount - afterCount);
  return {
    overflows,
    canScrollLeft,
    canScrollRight,
    beforeCount,
    visibleStart: visibleCount > 0 ? beforeCount + 1 : 0,
    visibleEnd: visibleCount > 0 ? beforeCount + visibleCount : 0,
    afterCount,
    total,
  };
}

export function sameStripScrollState(a: StripScrollState, b: StripScrollState): boolean {
  return (
    a.overflows === b.overflows &&
    a.canScrollLeft === b.canScrollLeft &&
    a.canScrollRight === b.canScrollRight &&
    a.beforeCount === b.beforeCount &&
    a.visibleStart === b.visibleStart &&
    a.visibleEnd === b.visibleEnd &&
    a.afterCount === b.afterCount &&
    a.total === b.total
  );
}

export function measureStripScrollContainer(el: HTMLElement, itemSelector: string): StripScrollState {
  const trackRect = el.getBoundingClientRect();
  const items = Array.from(el.querySelectorAll<HTMLElement>(itemSelector), (item) => {
    const rect = item.getBoundingClientRect();
    return { left: rect.left - trackRect.left, right: rect.right - trackRect.left };
  });
  return computeStripScrollState({
    scrollLeft: el.scrollLeft,
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
    items,
  });
}

export function formatStripScrollHint(state: StripScrollState, unit: MenuScrollUnit): string | null {
  if (!state.overflows) return null;
  if (state.canScrollRight) {
    return state.afterCount > 0
      ? `Scroll · ${plural(state.afterCount, `more ${unit.one}`, `more ${unit.many}`)}`
      : "Scroll for more";
  }
  if (state.canScrollLeft) {
    return state.beforeCount > 0
      ? `Scroll left · ${plural(state.beforeCount, unit.one, unit.many)}`
      : "Scroll left";
  }
  return null;
}

export function formatStripVisibleRange(state: StripScrollState): string {
  return formatVisibleRange(state);
}

export function computeStripScrollStep(clientWidth: number): number {
  return Math.max(MIN_STRIP_STEP_PX, Math.round(clientWidth * STRIP_STEP_RATIO));
}

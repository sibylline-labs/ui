"use client";

/**
 * Scroll-state hook that flushes DOM updates synchronously inside `scroll` events so edge fades
 * and visible-range counters paint in the same frame as the browser's new scroll offset, while
 * keeping commit-phase (`ref`, `useLayoutEffect`), `ResizeObserver`, and focus updates non-sync
 * and short-circuiting unchanged measurements via a ref.
 */
import { useCallback, useRef, useState } from "react";
import { flushSync } from "react-dom";

export function useSyncedScrollState<S, E extends HTMLElement = HTMLDivElement>(
  initial: S,
  measureEl: (el: E) => S,
  same: (a: S, b: S) => boolean,
) {
  const [scrollState, setScrollState] = useState<S>(initial);
  const stateRef = useRef<S>(initial);

  const commit = useCallback(
    (next: S, sync: boolean) => {
      if (same(stateRef.current, next)) return;
      stateRef.current = next;
      if (sync) flushSync(() => setScrollState(next));
      else setScrollState(next);
    },
    [same],
  );

  const measure = useCallback(
    (el: E) => {
      const next = measureEl(el);
      commit(next, false);
      return next;
    },
    [measureEl, commit],
  );

  const measureOnScroll = useCallback(
    (el: E) => {
      const next = measureEl(el);
      commit(next, true);
      return next;
    },
    [measureEl, commit],
  );

  const reset = useCallback(() => {
    commit(initial, false);
  }, [initial, commit]);

  return { scrollState, measure, measureOnScroll, reset } as const;
}

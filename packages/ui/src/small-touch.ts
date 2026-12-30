"use client";

import { useSyncExternalStore } from "react";

/** A small touch screen, where a keyboard takes half the page and a list under the field has no room. */
const SMALL_TOUCH = "(max-width: 640px) and (pointer: coarse)";

const watchSmallTouch = (changed: () => void) => {
  const query = matchMedia(SMALL_TOUCH);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

export const useSmallTouch = (): boolean =>
  useSyncExternalStore(
    watchSmallTouch,
    () => matchMedia(SMALL_TOUCH).matches,
    () => false,
  );

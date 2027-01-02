/** Waits for client hydration to settle on SSR showcase pages before tests inspect layout or interact with controls. */
import type { Page } from "playwright-core";

/** Mirrors `SMALL_TOUCH` in `packages/ui/src/small-touch.ts`. */
const SMALL_TOUCH = "(max-width: 640px) and (pointer: coarse)";
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Waits for web fonts and client-side hydration commits that replace SSR controls on `/`:
 * - `CommandPaletteTrigger` binds its dialog controller and swaps from plain `<button>` to `[aria-haspopup="dialog"]` on every viewport.
 * - `Combobox` swaps from SSR desktop `<input>` + toggle `<button>` to a mobile `button[aria-haspopup="dialog"]` when `useSmallTouch()` matches.
 *
 * Non-showcase routes (such as `/graph-lab`) have none of those specimens and resolve after fonts and two animation frames.
 */
export async function waitForHydration(page: Page, timeout = DEFAULT_TIMEOUT_MS): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(
    (smallTouchQuery) => {
      const navTrigger = document.querySelector('[data-specimen="nav-header"] button[aria-label="Search this page"]');
      if (navTrigger && navTrigger.getAttribute("aria-haspopup") !== "dialog") return false;

      const paletteSpecimen = document.querySelector('[data-specimen="command-palette"]');
      if (paletteSpecimen) {
        const triggers = [...paletteSpecimen.querySelectorAll('button:not([role="switch"])')];
        if (triggers.length === 0 || triggers.some((button) => button.getAttribute("aria-haspopup") !== "dialog")) return false;
      }

      const comboboxSpecimen = document.querySelector('[data-specimen="combobox"]');
      if (comboboxSpecimen && matchMedia(smallTouchQuery).matches) {
        const fields = comboboxSpecimen.querySelectorAll('[data-slot="field"]').length;
        const inputs = comboboxSpecimen.querySelectorAll("input").length;
        const triggers = comboboxSpecimen.querySelectorAll('button[aria-haspopup="dialog"]').length;
        if (fields === 0 || inputs > 0 || triggers !== fields) return false;
      }

      return true;
    },
    SMALL_TOUCH,
    { timeout },
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/** Regression checks for `waitForHydration`: proves delayed SSR hydration settles before `watch()` interacts on phone and desktop. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { watch } from "@sibylline-labs/ui/testing";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const COMPACT_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

describe.skipIf(browser === undefined)("showcase SSR hydration guard in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: real TanStack Start SSR HTML, Chromium matchMedia('(max-width: 640px) and (pointer: coarse)'), React useSyncExternalStore hydration commits, controller-bound DialogTrigger, and watch() pointerdown snapshots exist only in a real browser against the built Worker.
  test("waitForHydration holds on delayed JS until CommandPaletteTrigger and small-touch Combobox hydrate, keeping watch clean on phone and compact phone", async () => {
    if (!browser) throw new Error("no browser");
    for (const viewport of [PHONE, COMPACT_PHONE] as const) {
      const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
      const page = await context.newPage();
      try {
        const watched = await watch(page, CORNERS);
        let releaseJs!: () => void;
        const jsGate = new Promise<void>((resolve) => {
          releaseJs = resolve;
        });
        let heldScripts = 0;
        await page.route("**/*.js", async (route) => {
          heldScripts += 1;
          await jsGate;
          await route.continue();
        });

        await page.goto(home(), { waitUntil: "domcontentloaded" });
        const before = await page.evaluate(() => ({
          navHasPopup: document.querySelector('[data-specimen="nav-header"] button[aria-label="Search this page"]')?.getAttribute("aria-haspopup") ?? null,
          comboInputs: document.querySelectorAll('[data-specimen="combobox"] input').length,
          comboDialogTriggers: document.querySelectorAll('[data-specimen="combobox"] button[aria-haspopup="dialog"]').length,
        }));
        expect(before).toEqual({ navHasPopup: null, comboInputs: 2, comboDialogTriggers: 0 });

        let resolved = false;
        const ready = waitForHydration(page).then(() => {
          resolved = true;
        });
        await Bun.sleep(150);
        expect(heldScripts).toBeGreaterThan(0);
        expect(resolved).toBe(false);

        releaseJs();
        await ready;
        expect(resolved).toBe(true);

        const after = await page.evaluate(() => ({
          navHasPopup: document.querySelector('[data-specimen="nav-header"] button[aria-label="Search this page"]')?.getAttribute("aria-haspopup") ?? null,
          comboInputs: document.querySelectorAll('[data-specimen="combobox"] input').length,
          comboDialogTriggers: document.querySelectorAll('[data-specimen="combobox"] button[aria-haspopup="dialog"]').length,
        }));
        expect(after).toEqual({ navHasPopup: "dialog", comboInputs: 0, comboDialogTriggers: 2 });

        await page.locator("[data-specimen=dialog]").getByRole("button").first().click();
        const dialog = page.getByRole("dialog", { name: "Cancel this booking?" });
        await dialog.waitFor({ state: "visible" });
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        expect(await watched.found()).toEqual([]);
      } finally {
        await context.close();
      }
    }
  }, SLOW);

  // admits: integration: verifies non-small-touch desktop Combobox stays <input> while CommandPaletteTrigger connects and non-showcase /graph-lab resolves cleanly in a real browser.
  test("waitForHydration resolves cleanly on desktop showcase and /graph-lab without hanging", async () => {
    if (!browser) throw new Error("no browser");

    const desktopCtx = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const desktop = await desktopCtx.newPage();
    try {
      const watched = await watch(desktop, CORNERS);
      let releaseJs!: () => void;
      const jsGate = new Promise<void>((resolve) => {
        releaseJs = resolve;
      });
      await desktop.route("**/*.js", async (route) => {
        await jsGate;
        await route.continue();
      });

      await desktop.goto(home(), { waitUntil: "domcontentloaded" });
      let resolved = false;
      const ready = waitForHydration(desktop).then(() => {
        resolved = true;
      });
      await Bun.sleep(150);
      expect(resolved).toBe(false);

      releaseJs();
      await ready;

      const state = await desktop.evaluate(() => ({
        navHasPopup: document.querySelector('[data-specimen="nav-header"] button[aria-label="Search this page"]')?.getAttribute("aria-haspopup") ?? null,
        comboInputs: document.querySelectorAll('[data-specimen="combobox"] input').length,
        comboDialogTriggers: document.querySelectorAll('[data-specimen="combobox"] button[aria-haspopup="dialog"]').length,
      }));
      expect(state).toEqual({ navHasPopup: "dialog", comboInputs: 2, comboDialogTriggers: 0 });

      await desktop.locator("[data-specimen=dialog]").getByRole("button").first().click();
      const dialog = desktop.getByRole("dialog", { name: "Cancel this booking?" });
      await dialog.waitFor({ state: "visible" });
      await desktop.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      expect(await watched.found()).toEqual([]);
    } finally {
      await desktopCtx.close();
    }

    const graphCtx = await browser.newContext({ ...PHONE, reducedMotion: "reduce" });
    const graph = await graphCtx.newPage();
    try {
      await graph.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await waitForHydration(graph);
      await graph.locator("canvas").first().waitFor({ state: "visible" });
    } finally {
      await graphCtx.close();
    }
  }, SLOW);

  // admits: integration: exercises real watch() pointerdown snapshot, live matchMedia change, and disturbed() in Chrome to confirm the pre-hydration Combobox swap signal remains active and non-tautological.
  test("watch still flags a pre-hydration Combobox swap during dialog open as a regression control", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...PHONE, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.addInitScript(() => {
        let small = false;
        const listeners = new Set<() => void>();
        const origMatchMedia = window.matchMedia.bind(window);
        window.matchMedia = ((query: string) => {
          if (query === "(max-width: 640px) and (pointer: coarse)") {
            const mediaList = {
              media: query,
              get matches() {
                return small;
              },
              onchange: null,
              addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
              removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
              addListener: (listener: () => void) => listeners.add(listener),
              removeListener: (listener: () => void) => listeners.delete(listener),
              dispatchEvent: () => true,
            };
            (window as unknown as { flipSmallTouch?: () => void }).flipSmallTouch = () => {
              small = true;
              for (const listener of listeners) listener();
            };
            return mediaList as unknown as MediaQueryList;
          }
          return origMatchMedia(query);
        }) as typeof window.matchMedia;
      });

      const watched = await watch(page, CORNERS);
      await page.goto(home(), { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      const cancel = page.locator("[data-specimen=dialog]").getByRole("button").first();
      await cancel.scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        document.querySelector("[data-specimen=dialog] button")?.addEventListener(
          "pointerdown",
          () => {
            (window as unknown as { flipSmallTouch?: () => void }).flipSmallTouch?.();
          },
          { once: true },
        );
      });
      await cancel.click();
      await page.getByRole("dialog", { name: "Cancel this booking?" }).waitFor({ state: "visible" });
      const defects = await watched.found();
      expect(defects).toEqual([
        expect.stringContaining('after a tap on <button> "Cancel booking": opening <div> "" took away <input> ""'),
        expect.stringContaining('after a tap on <button> "Cancel booking": opening <div> "" took away <button> "Show stations for From"'),
        expect.stringContaining('after a tap on <button> "Cancel booking": opening <div> "" took away <input> "Edinburgh, or EDB"'),
      ]);
    } finally {
      await context.close();
    }
  }, SLOW);
});

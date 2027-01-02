/**
 * Disjoint browser regression suite for GraphLab `AskPanel` touch/overlay lens notes:
 * verifies desktop/laptop hover-capable side-by-side viewports preserve desktop hover guidance,
 * while phone touch (`375x812`), narrow overlay (`< 64rem`), and coarse-pointer touch tablets
 * display accurate select guidance with zero hover/click/double-click instructions, dynamically
 * respond to viewport resizes across `64rem`, dismiss the mobile Ask overlay on row tap to reveal
 * the highlighted graph `FocusBanner`, and pass `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA
 * across all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Locator, Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const NARROW_MOUSE = { viewport: { width: 768, height: 1024 } } as const;
const TABLET_TOUCH = { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const POINTER_VERB = /\b(hover|double-click|click)\b/i;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 8; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function open(
  viewport: typeof DESKTOP | typeof LAPTOP | typeof NARROW_MOUSE | typeof TABLET_TOUCH | typeof PHONE,
  track = true,
): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
  await waitForHydration(page);
  await page.locator("canvas").first().waitFor({ state: "visible" });
  await settle(page);
  return page;
}

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

async function wear(page: Page, skin: SkinName, theme: "light" | "dark"): Promise<void> {
  await page.evaluate(
    ({ s, t }) => {
      document.documentElement.dataset["skin"] = s;
      if (t === "dark") document.documentElement.setAttribute("data-theme", "dark");
      else document.documentElement.removeAttribute("data-theme");
    },
    { s: skin, t: theme },
  );
  await settle(page);
}

async function chooseLens(ask: Locator, label: RegExp, touch: boolean): Promise<string[]> {
  const trigger = ask.locator("button[aria-expanded]");
  if (touch) await trigger.tap();
  else await trigger.click();
  const item = ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: label });
  if (touch) await item.tap();
  else await item.click();
  return ask.locator("[data-slot=ask-note]").allInnerTexts();
}

async function rootAtAuthBroker(page: Page, ask: Locator, touch: boolean): Promise<void> {
  await chooseLens(ask, /Overview/, touch);
  const row = ask.getByRole("button", { name: /^auth-broker/ }).first();
  if (touch) await row.tap();
  else await row.click();
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.waitFor({ state: "visible" });
  const walkBtn = inspector.getByRole("button", { name: "Walk from here", exact: true });
  if (touch) await walkBtn.tap();
  else await walkBtn.click();
  const closeBtn = inspector.getByRole("button", { name: "Close the inspector (Esc)" });
  if (touch) await closeBtn.tap();
  else await closeBtn.click();
  await inspector.waitFor({ state: "hidden" });
  await settle(page);
}

describe.skipIf(browser === undefined)("GraphLab AskPanel hover vs touch/overlay lens notes in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium matchMedia('(min-width: 64rem) and (hover: hover)') synchronization with Tailwind lg layout, React 19 useSyncExternalStore hydration, dynamic resize change events, watch/checkPage, and axeDefects exist only in a real browser.
  test("desktop and laptop mouse AskPanel retain desktop hover notes across all 5 hover lenses and adapt dynamically on viewport resize across 64rem", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });

    expect(await chooseLens(ask, /Unstated/, false)).toEqual(["Hover a row to highlight the affected nodes and seams."]);
    expect(await chooseLens(ask, /Trust/, false)).toEqual(["Hover a root to light its full forward blast radius."]);
    expect(await chooseLens(ask, /Custody/, false)).toEqual([
      "Hover a secret to highlight its reads custodians and forward calls blast radius.",
    ]);

    await rootAtAuthBroker(page, ask, false);
    expect(await chooseLens(ask, /Reach/, false)).toEqual(["Hover a door to light its forward calls path."]);
    expect(await chooseLens(ask, /SPOF/, false)).toEqual(["Hover to preview the cut."]);

    // Verify dynamic MediaQueryList "change" listener across the 64rem (1024px) boundary.
    expect(await chooseLens(ask, /Unstated/, false)).toEqual(["Hover a row to highlight the affected nodes and seams."]);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await page.setViewportSize({ width: 768, height: 1024 });
    await settle(page);
    await page.getByRole("button", { name: /^Ask/ }).click();
    await ask.waitFor({ state: "visible" });
    await settle(page);
    expect(await ask.locator("[data-slot=ask-note]").allInnerTexts()).toEqual([
      "Select a row to highlight the affected nodes and seams on the graph.",
    ]);

    await page.setViewportSize({ width: 1280, height: 840 });
    await settle(page);
    expect(await ask.locator("[data-slot=ask-note]").allInnerTexts()).toEqual([
      "Hover a row to highlight the affected nodes and seams.",
    ]);
    await close(page);

    // Laptop 1024px mouse sits at exact lg (64rem) boundary and keeps desktop hover hints.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    await laptopAsk.waitFor({ state: "visible" });
    expect(await chooseLens(laptopAsk, /Unstated/, false)).toEqual(["Hover a row to highlight the affected nodes and seams."]);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);
  }, SLOW);

  // admits: integration: live Chromium mobile overlay geometry, touch pointer media queries, tap-to-highlight FocusBanner flow, watch/checkPage, and axeDefects across all 4 skins exist only in a real browser.
  test("phone touch, narrow overlay, and touch-tablet AskPanel render select notes without hover instructions and pass layout/axe across all skins", async () => {
    const phone = await open(PHONE, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await settle(phone);

    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    expect(await phone.getByRole("button", { name: /^Graph/ }).isVisible()).toBe(true);

    // Unrooted lenses on phone touch never mention hover, click, or double-click.
    const governNotes = await chooseLens(ask, /Unstated/, true);
    expect(governNotes).toEqual(["Select a row to highlight the affected nodes and seams on the graph."]);

    // Check clean layout and WCAG 2.2 AA contrast across all 4 skins on phone Ask Unstated view (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    expect(await chooseLens(ask, /Trust/, true)).toEqual(["Select a root to view its full forward blast radius."]);
    expect(await chooseLens(ask, /Custody/, true)).toEqual([
      "Select a secret to inspect its reads custodians and forward calls blast radius.",
    ]);
    expect(await chooseLens(ask, /Fix first/, true)).toEqual([
      "Ranked by trust-anchor risk (self-forgeable, unanchored, unprobed, unobserved). Select a seam to inspect its boolean formula.",
    ]);
    expect(await chooseLens(ask, /Path/, true)).toEqual(["Pick a root first: choose one above."]);
    expect(await chooseLens(ask, /Shared/, true)).toEqual(["Pick a root first: choose one above."]);

    // Root at auth-broker and reopen Ask to verify Reach and SPOF touch notes as well.
    await rootAtAuthBroker(phone, ask, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(phone);

    const reachNotes = await chooseLens(ask, /Reach/, true);
    expect(reachNotes).toEqual(["Select a door to inspect it and light its forward calls path."]);
    const spofNotes = await chooseLens(ask, /SPOF/, true);
    expect(spofNotes).toEqual(["Select a seam to show the cut on the graph."]);

    for (const note of [...governNotes, ...reachNotes, ...spofNotes]) {
      expect(note).not.toMatch(POINTER_VERB);
    }

    // Tapping a govern row dismisses the Ask overlay and reveals the highlighted graph FocusBanner.
    await chooseLens(ask, /Unstated/, true);
    await ask.locator("[data-slot=ask-list] li").nth(1).locator("button").first().tap();
    await settle(phone);
    expect(await ask.isVisible()).toBe(false);
    expect(await phone.getByRole("button", { name: /^Ask/ }).isVisible()).toBe(true);
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await close(phone);

    // Narrow non-touch desktop window (< 64rem) hides canvas behind Graph toggle and shows select notes.
    const narrow = await open(NARROW_MOUSE, true);
    await narrow.getByRole("button", { name: /^Ask/ }).click();
    const narrowAsk = narrow.getByRole("complementary", { name: "Ask the graph" });
    await narrowAsk.waitFor({ state: "visible" });
    expect(await chooseLens(narrowAsk, /Unstated/, false)).toEqual([
      "Select a row to highlight the affected nodes and seams on the graph.",
    ]);
    await close(narrow);

    // Touch tablet landscape (>= 64rem, coarse/no-hover pointer) shows side-by-side canvas with select notes.
    const tabletTouch = await open(TABLET_TOUCH, true);
    const tabletAsk = tabletTouch.getByRole("complementary", { name: "Ask the graph" });
    await tabletAsk.waitFor({ state: "visible" });
    expect(await chooseLens(tabletAsk, /Unstated/, true)).toEqual([
      "Select a row to highlight the affected nodes and seams on the graph.",
    ]);
    await close(tabletTouch);
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `AskPanel` scrollable list bottom padding:
 * verifies `[data-slot=ask-list]` reserves `24px` (`pb-6`) bottom breathing room matching sibling
 * `Inspector` scrollable views (`NodeView` and `SeamInspectorView`), keeping bottom `[data-slot=ask-note]`
 * copy and final sections clear of the viewport bottom edge across desktop (`1280x840`), wide
 * (`1600x760`), and phone touch (`375x812`) viewports, and passing `watch`, `checkPage`, and
 * `axe-core` WCAG 2.2 AA across all four skins.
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
const WIDE = { viewport: { width: 1600, height: 760 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const MIN_BOTTOM_CLEARANCE_PX = 23;

type ViewportSpec = typeof DESKTOP | typeof WIDE | typeof PHONE;

type AskBottomMetrics = {
  readonly paddingTop: string;
  readonly paddingRight: string;
  readonly paddingBottom: string;
  readonly paddingLeft: string;
  readonly maxScroll: number;
  readonly scrollTop: number;
  readonly noteFound: boolean;
  readonly noteGapFromListBottom: number | null;
  readonly noteGapFromViewportBottom: number | null;
  readonly lastChildGapFromListBottom: number | null;
  readonly lastChildGapFromViewportBottom: number | null;
};

type InspectorBottomMetrics = {
  readonly paddingBottom: string;
  readonly maxScroll: number;
  readonly scrollTop: number;
  readonly gapFromAsideBottom: number;
};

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

async function open(viewport: ViewportSpec, track = true): Promise<Page> {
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

async function measureAskBottomAtEnd(list: Locator): Promise<AskBottomMetrics> {
  return list.evaluate((el): AskBottomMetrics => {
    const prev = el.scrollTop;
    el.scrollTop = el.scrollHeight;
    const style = getComputedStyle(el);
    const listRect = el.getBoundingClientRect();
    const lastNote = [...el.querySelectorAll<HTMLElement>("[data-slot=ask-note]")].at(-1);
    const lastChild = el.lastElementChild instanceof HTMLElement ? el.lastElementChild : null;
    const noteRect = lastNote?.getBoundingClientRect();
    const lastChildRect = lastChild?.getBoundingClientRect();
    const metrics: AskBottomMetrics = {
      paddingTop: style.paddingTop,
      paddingRight: style.paddingRight,
      paddingBottom: style.paddingBottom,
      paddingLeft: style.paddingLeft,
      maxScroll: Math.max(0, el.scrollHeight - el.clientHeight),
      scrollTop: el.scrollTop,
      noteFound: Boolean(lastNote),
      noteGapFromListBottom: noteRect ? listRect.bottom - noteRect.bottom : null,
      noteGapFromViewportBottom: noteRect ? window.innerHeight - noteRect.bottom : null,
      lastChildGapFromListBottom: lastChildRect ? listRect.bottom - lastChildRect.bottom : null,
      lastChildGapFromViewportBottom: lastChildRect ? window.innerHeight - lastChildRect.bottom : null,
    };
    el.scrollTop = prev;
    return metrics;
  });
}

async function measureInspectorBottomAtEnd(page: Page): Promise<InspectorBottomMetrics> {
  const metrics = await page.evaluate((): InspectorBottomMetrics | null => {
    const aside = document.querySelector<HTMLElement>('aside[aria-label="Inspector"]');
    if (!aside) return null;
    const body = aside.children[1];
    if (!(body instanceof HTMLElement)) return null;
    const lastContent = body.lastElementChild;
    if (!(lastContent instanceof HTMLElement)) return null;
    const prev = aside.scrollTop;
    aside.scrollTop = aside.scrollHeight;
    const asideRect = aside.getBoundingClientRect();
    const lastRect = lastContent.getBoundingClientRect();
    const result: InspectorBottomMetrics = {
      paddingBottom: getComputedStyle(body).paddingBottom,
      maxScroll: Math.max(0, aside.scrollHeight - aside.clientHeight),
      scrollTop: aside.scrollTop,
      gapFromAsideBottom: asideRect.bottom - lastRect.bottom,
    };
    aside.scrollTop = prev;
    return result;
  });
  if (!metrics) throw new Error("Inspector aside or body is not mounted");
  return metrics;
}

async function scrollListToBottom(list: Locator): Promise<void> {
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
}

async function scrollListToTop(list: Locator): Promise<void> {
  await list.evaluate((el) => {
    el.scrollTop = 0;
  });
}

describe.skipIf(browser === undefined)("GraphLab AskPanel bottom padding in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium computed CSS padding-bottom, scrollable container scrollHeight and bottom-edge clearance for [data-slot=ask-note] across desktop/wide viewports, sibling Inspector pb-6 parity, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop and wide AskPanel reserve pb-6 bottom padding matching sibling Inspector views across overflowing lenses and all 4 skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const list = ask.locator("[data-slot=ask-list]");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await list.waitFor({ state: "visible" });

    // Overview overflows on 1280x840; scrolled to bottom, [data-slot=ask-note] keeps 24px breathing room.
    const overview = await measureAskBottomAtEnd(list);
    expect(overview.paddingTop).toBe("12px");
    expect(overview.paddingRight).toBe("12px");
    expect(overview.paddingLeft).toBe("12px");
    expect(overview.paddingBottom).toBe("24px");
    expect(overview.maxScroll).toBeGreaterThan(0);
    expect(overview.noteFound).toBe(true);
    expect(overview.noteGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(overview.noteGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(overview.lastChildGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    // Check Surface and Fix first overflowing lenses with trailing notes, plus Trust with trailing section.
    for (const lens of ["Surface", "Fix first"] as const) {
      await ask.getByRole("button", { name: lens, exact: true }).click();
      await settle(page);
      const metrics = await measureAskBottomAtEnd(list);
      expect(metrics.paddingBottom).toBe("24px");
      expect(metrics.maxScroll).toBeGreaterThan(0);
      expect(metrics.noteFound).toBe(true);
      expect(metrics.noteGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
      expect(metrics.noteGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    }

    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    const trust = await measureAskBottomAtEnd(list);
    expect(trust.paddingBottom).toBe("24px");
    expect(trust.maxScroll).toBeGreaterThan(0);
    expect(trust.lastChildGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(trust.lastChildGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    // Verify sibling Inspector NodeView and SeamInspectorView match pb-6 (24px) bottom clearance.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    const nodeInspector = await measureInspectorBottomAtEnd(page);
    expect(nodeInspector.paddingBottom).toBe("24px");
    expect(nodeInspector.maxScroll).toBeGreaterThan(0);
    expect(nodeInspector.gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const seamInspector = await measureInspectorBottomAtEnd(page);
    expect(seamInspector.paddingBottom).toBe("24px");
    expect(seamInspector.maxScroll).toBeGreaterThan(0);
    expect(seamInspector.gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    // Scroll Overview to bottom and verify watch/checkPage/axe WCAG 2.2 AA across all 4 skins (govuk is light-only).
    await scrollListToBottom(list);
    await settle(page);
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");
    await scrollListToTop(list);
    await settle(page);
    await close(page);

    // Wide 2xl docked layout (1600x760): both AskPanel and docked Inspector match 24px bottom clearance.
    const wide = await open(WIDE, true);
    const wideAsk = wide.getByRole("complementary", { name: "Ask the graph" });
    const wideList = wideAsk.locator("[data-slot=ask-list]");
    const wideInspector = wide.getByRole("complementary", { name: "Inspector" });
    await wideList.waitFor({ state: "visible" });

    const wideOverview = await measureAskBottomAtEnd(wideList);
    expect(wideOverview.paddingBottom).toBe("24px");
    expect(wideOverview.maxScroll).toBeGreaterThan(0);
    expect(wideOverview.noteGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(wideOverview.noteGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    await wideAsk.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await wideInspector.waitFor({ state: "visible" });
    await settle(wide);

    const wideNodeInspector = await measureInspectorBottomAtEnd(wide);
    expect(wideNodeInspector.paddingBottom).toBe("24px");
    expect(wideNodeInspector.maxScroll).toBeGreaterThan(0);
    expect(wideNodeInspector.gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(await checkPage(wide, CORNERS)).toEqual([]);
    expect(await axeDefects(wide)).toEqual([]);
    await close(wide);
  }, SLOW);

  // admits: integration: live Chromium 375x812 mobile touch overlay [data-slot=ask-list] padding-bottom, scrolled-to-bottom [data-slot=ask-note] clearance above viewport bottom, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("phone touch AskPanel overlay reserves pb-6 bottom padding above bottom viewport edge across overflowing lenses and all 4 skins", async () => {
    const phone = await open(PHONE, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await settle(phone);

    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    const list = ask.locator("[data-slot=ask-list]");
    await list.waitFor({ state: "visible" });

    const overview = await measureAskBottomAtEnd(list);
    expect(overview.paddingTop).toBe("12px");
    expect(overview.paddingRight).toBe("12px");
    expect(overview.paddingLeft).toBe("12px");
    expect(overview.paddingBottom).toBe("24px");
    expect(overview.maxScroll).toBeGreaterThan(0);
    expect(overview.noteFound).toBe(true);
    expect(overview.noteGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(overview.noteGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    await ask.getByRole("button", { name: "Surface", exact: true }).tap();
    await settle(phone);
    const surface = await measureAskBottomAtEnd(list);
    expect(surface.paddingBottom).toBe("24px");
    expect(surface.maxScroll).toBeGreaterThan(0);
    expect(surface.noteFound).toBe(true);
    expect(surface.noteGapFromListBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(surface.noteGapFromViewportBottom!).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    // Return to Overview scrolled to bottom and verify watch/checkPage/axe WCAG 2.2 AA across all 4 skins.
    await ask.getByRole("button", { name: "Overview", exact: true }).tap();
    await settle(phone);
    await scrollListToBottom(list);
    await settle(phone);
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");
    await scrollListToTop(list);
    await settle(phone);
    await close(phone);
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `AskPanel` scroll-position reset:
 * verifies switching Ask lenses via quick-lens chips, the all-questions drawer, and external
 * `search.ask` updates (Node Inspector `Trace`) resets the list scroll container to `scrollTop === 0`
 * with the new lens's first section immediately visible above the fold, while preserving scroll
 * position during same-lens interactions, and passing `watch`, `checkPage`, and `axe-core`
 * WCAG 2.2 AA across all four skins on desktop and phone viewports.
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
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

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

async function open(viewport: typeof DESKTOP | typeof PHONE, track = true): Promise<Page> {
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

async function scrollListTo(list: Locator, top: number): Promise<{ readonly scrollTop: number; readonly maxScroll: number }> {
  return list.evaluate((el, target) => {
    el.scrollTop = target;
    return { scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight };
  }, top);
}

async function readScrollAndHeading(list: Locator, headingText: string) {
  return list.evaluate((el, text) => {
    const heading = [...el.querySelectorAll("h3")].find((node) => node.textContent?.trim() === text);
    const listRect = el.getBoundingClientRect();
    const headingRect = heading?.getBoundingClientRect();
    return {
      scrollTop: el.scrollTop,
      headingFound: Boolean(heading),
      headingTopOffset: headingRect ? Math.round(headingRect.top - listRect.top) : null,
      headingVisibleAtTop: Boolean(headingRect && headingRect.top >= listRect.top && headingRect.bottom <= listRect.bottom),
    };
  }, headingText);
}

describe.skipIf(browser === undefined)("GraphLab AskPanel scroll reset in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM Element.scrollTop reset across React keyed remount, viewport-relative Posture breakdown visibility, focus preservation, watch/checkPage, and axe WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop AskPanel resets scrollTop to 0 when switching lenses via quick-lens chips, all-questions drawer, and Inspector Trace while preserving same-lens scroll", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const list = ask.locator("[data-slot=ask-list]");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await list.waitFor({ state: "visible" });

    // Scroll Overview list down and verify same-lens row selection preserves scroll offset.
    const scrolledOverview = await scrollListTo(list, 10_000);
    expect(scrolledOverview.maxScroll).toBeGreaterThan(150);
    expect(scrolledOverview.scrollTop).toBeGreaterThan(150);

    const lowerRow = list.getByRole("button", { name: /^webhook-ingest/ }).last();
    await lowerRow.click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(150);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    // Re-scroll Overview to bottom, then switch to Trust via quick-lens button.
    const beforeTrust = await scrollListTo(list, 10_000);
    expect(beforeTrust.scrollTop).toBeGreaterThan(150);
    const trustButton = ask.getByRole("button", { name: "Trust", exact: true });
    await trustButton.click();
    await settle(page);

    const onTrust = await readScrollAndHeading(list, "Posture breakdown");
    expect(onTrust).toEqual({
      scrollTop: 0,
      headingFound: true,
      headingTopOffset: expect.any(Number),
      headingVisibleAtTop: true,
    });
    expect(onTrust.headingTopOffset!).toBeGreaterThanOrEqual(0);
    expect(onTrust.headingTopOffset!).toBeLessThanOrEqual(32);
    expect(await trustButton.evaluate((el) => el === document.activeElement)).toBe(true);

    // Verify clean layout and WCAG 2.2 AA contrast on Trust at scrollTop === 0 across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // Clicking the already-active Trust chip keeps scrollTop at 0 (and captures Trust at top before scrolling down).
    await trustButton.click();
    await settle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);

    // Scroll Trust to bottom, then switch back to Overview via the all-questions drawer.
    const scrolledTrust = await scrollListTo(list, 10_000);
    expect(scrolledTrust.scrollTop).toBeGreaterThan(150);
    await ask.locator("button[aria-expanded]").click();
    await settle(page);
    await ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: /Overview/ }).click();
    await settle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);

    // Switch lens externally via Node Inspector's Trace button (changes search.ask from "trust" to "path").
    await list.getByRole("button", { name: /^auth-broker/ }).last().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: "Walk from here", exact: true }).click();
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").filter({ hasText: "checkout-api/orders" }).first().click();
    await inspector.getByRole("button", { name: "checkout-api/orders", exact: true }).click();
    await inspector.getByRole("button", { name: "Trace", exact: true }).waitFor({ state: "visible" });
    await settle(page);
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    const scrolledBeforeTrace = await scrollListTo(list, 10_000);
    expect(scrolledBeforeTrace.maxScroll).toBeGreaterThan(100);
    expect(scrolledBeforeTrace.scrollTop).toBeGreaterThan(100);
    await inspector.getByRole("button", { name: "Trace", exact: true }).click();
    await settle(page);
    expect(await ask.locator("button[aria-expanded]").innerText()).toContain("Ask · Path");
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch overlay AskPanel scroll container reset across quick-lens tap and all-questions drawer within 375px viewport and watch/checkPage/axe checks exist only in a mobile browser.
  test("mobile AskPanel resets scrollTop to 0 when switching lenses via quick-lens tap and all-questions drawer within 375px viewport", async () => {
    const page = await open(PHONE, true);
    await page.getByRole("button", { name: /^Ask/ }).tap();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const list = ask.locator("[data-slot=ask-list]");
    await list.waitFor({ state: "visible" });

    // Scroll Overview to bottom and tap Trust quick-lens chip.
    const scrolledOverview = await scrollListTo(list, 10_000);
    expect(scrolledOverview.maxScroll).toBeGreaterThan(150);
    expect(scrolledOverview.scrollTop).toBeGreaterThan(150);

    await ask.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(page);
    const onTrust = await readScrollAndHeading(list, "Posture breakdown");
    expect(onTrust).toEqual({
      scrollTop: 0,
      headingFound: true,
      headingTopOffset: expect.any(Number),
      headingVisibleAtTop: true,
    });
    expect(onTrust.headingTopOffset!).toBeGreaterThanOrEqual(0);
    expect(onTrust.headingTopOffset!).toBeLessThanOrEqual(32);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Tapping the already-active Trust chip keeps scrollTop at 0 (and captures Trust at top before scrolling down).
    await ask.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);

    // Scroll Trust to bottom and switch to Overview via all-questions drawer.
    const scrolledTrust = await scrollListTo(list, 10_000);
    expect(scrolledTrust.scrollTop).toBeGreaterThan(150);
    await ask.locator("button[aria-expanded]").tap();
    await settle(page);
    await ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: /Overview/ }).tap();
    await settle(page);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);
});

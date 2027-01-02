/**
 * Disjoint browser regression suite for GraphLab mobile `FilterBar` horizontal scroll affordance:
 * verifies on `< lg` viewports (`375x812` phone and `768x1024` tablet) that overflowing filter chips
 * stay on a single compact row with token-based edge fades and in-flow `Scroll filters left` /
 * `Scroll filters right` controls, updates fades and button states live across mid-scroll,
 * scroll-end, chip toggling, and estate switching without height jumps, omits fades and scroll
 * controls on `>= lg` wrapped viewports (`1024x768`, `1280x840`), and passes `watch`, `checkPage`,
 * and `axe-core` WCAG 2.2 AA across all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const TABLET = { viewport: { width: 768, height: 1024 } } as const;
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

async function open(viewport: typeof DESKTOP | typeof LAPTOP | typeof TABLET | typeof PHONE, track = true): Promise<Page> {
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

async function readFilterBarState(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>("[data-slot='filter-bar']");
    if (bar === null) return null;
    const track = bar.querySelector<HTMLElement>("[data-slot='filter-bar-track']");
    const fadeLeft = bar.querySelector<HTMLElement>("[data-slot='filter-bar-fade-left']");
    const fadeRight = bar.querySelector<HTMLElement>("[data-slot='filter-bar-fade-right']");
    const controls = bar.querySelector<HTMLElement>("[data-slot='filter-bar-scroll-controls']");
    const leftBtn = bar.querySelector<HTMLButtonElement>("button[aria-label='Scroll filters left']");
    const rightBtn = bar.querySelector<HTMLButtonElement>("button[aria-label='Scroll filters right']");
    const chips = [...bar.querySelectorAll<HTMLButtonElement>("[data-slot='filter-chip']")];
    const barRect = bar.getBoundingClientRect();
    const trackRect = track?.getBoundingClientRect();
    const firstChipRect = chips[0]?.getBoundingClientRect();
    const lastChipRect = chips.at(-1)?.getBoundingClientRect();
    const rightBtnRect = rightBtn?.getBoundingClientRect();

    return {
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
      barHeight: Math.round(barRect.height),
      barRight: Math.round(barRect.right),
      clientWidth: track?.clientWidth ?? 0,
      scrollWidth: track?.scrollWidth ?? 0,
      scrollLeft: Math.round(track?.scrollLeft ?? 0),
      chipCount: chips.length,
      firstChipLeft: firstChipRect ? Math.round(firstChipRect.left) : null,
      lastChipRightGap: trackRect && lastChipRect ? Math.round(trackRect.right - lastChipRect.right) : null,
      hasFadeLeft: fadeLeft !== null && fadeLeft.getBoundingClientRect().width > 0,
      hasFadeRight: fadeRight !== null && fadeRight.getBoundingClientRect().width > 0,
      controlsVisible: controls !== null && controls.getBoundingClientRect().width > 0,
      leftDisabled: leftBtn?.disabled ?? null,
      rightDisabled: rightBtn?.disabled ?? null,
      rightBtnRight: rightBtnRect ? Math.round(rightBtnRect.right) : null,
      rightBtnTitle: rightBtn?.getAttribute("title") ?? null,
      leftBtnTitle: leftBtn?.getAttribute("title") ?? null,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab FilterBar mobile horizontal scroll affordance in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium < lg flex overflow geometry, single-row height stability, token edge fade paint, ResizeObserver/estate-switch sync, step-button scrolling, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("phone 375x812 and tablet 768x1024 FilterBar renders token edge fades and aligned scroll controls, updates live across stepping, toggling, and estate switching without height jump, and passes watch/checkPage/axe across all four skins", async () => {
    const page = await open(PHONE, true);
    await page.getByRole("button", { name: "Controls" }).tap();
    await settle(page);
    await page.getByRole("button", { name: /^Filters/ }).tap();
    await settle(page);

    // 1. At start on 375x812 phone: single-row 41px bar aligned to 16px margins, right fade active, left fade absent.
    const atStart = await readFilterBarState(page);
    expect(atStart).not.toBeNull();
    expect(atStart!.docScrollWidth).toBeLessThanOrEqual(375);
    expect(atStart!.barHeight).toBeLessThanOrEqual(44);
    expect(atStart!.scrollWidth).toBeGreaterThan(atStart!.clientWidth + 400);
    expect(atStart!.scrollLeft).toBe(0);
    expect(atStart!.chipCount).toBe(11);
    expect(atStart!.firstChipLeft).toBe(16);
    expect(atStart!.rightBtnRight).toBe(359);
    expect(atStart!.hasFadeLeft).toBe(false);
    expect(atStart!.hasFadeRight).toBe(true);
    expect(atStart!.controlsVisible).toBe(true);
    expect(atStart!.leftDisabled).toBe(true);
    expect(atStart!.rightDisabled).toBe(false);
    expect(atStart!.rightBtnTitle).toMatch(/^Scroll · \d+ more filters?$/);

    // 2. Verify clean single-row geometry, edge fades, and WCAG 2.2 AA across all 4 skins (light + dark).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const state = await readFilterBarState(page);
        expect({
          skin,
          theme,
          barHeight: state!.barHeight,
          hasFadeLeft: state!.hasFadeLeft,
          hasFadeRight: state!.hasFadeRight,
          controlsVisible: state!.controlsVisible,
        }).toEqual({
          skin,
          theme,
          barHeight: atStart!.barHeight,
          hasFadeLeft: false,
          hasFadeRight: true,
          controlsVisible: true,
        });
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 3. Programmatic horizontal scroll synchronizes left edge fade and left step control in the same animation frame.
    const sameFrameFilter = await page.evaluate(async () => {
      const bar = document.querySelector<HTMLElement>("[data-slot='filter-bar']")!;
      const track = bar.querySelector<HTMLElement>("[data-slot='filter-bar-track']")!;
      return new Promise<{
        readonly scrollLeft: number;
        readonly hasFadeLeft: boolean;
        readonly leftDisabled: boolean | null;
      }>((resolve) => {
        track.addEventListener(
          "scroll",
          () => {
            requestAnimationFrame(() => {
              const fadeLeft = bar.querySelector<HTMLElement>("[data-slot='filter-bar-fade-left']");
              const leftBtn = bar.querySelector<HTMLButtonElement>("button[aria-label='Scroll filters left']");
              resolve({
                scrollLeft: Math.round(track.scrollLeft),
                hasFadeLeft: fadeLeft !== null && fadeLeft.getBoundingClientRect().width > 0,
                leftDisabled: leftBtn?.disabled ?? null,
              });
            });
          },
          { once: true },
        );
        track.scrollLeft = 500;
      });
    });
    expect(sameFrameFilter.scrollLeft).toBeGreaterThan(200);
    expect(sameFrameFilter.hasFadeLeft).toBe(true);
    expect(sameFrameFilter.leftDisabled).toBe(false);
    await page.locator("[data-slot='filter-bar-track']").evaluate((el) => {
      el.scrollLeft = 0;
    });
    await settle(page);

    // 4. Step right once to mid-scroll: both fades active, both buttons enabled, zero height jump.
    const nextBtn = page.getByRole("button", { name: "Scroll filters right" });
    const prevBtn = page.getByRole("button", { name: "Scroll filters left" });
    await nextBtn.tap();
    await settle(page);
    const atMid = await readFilterBarState(page);
    expect(atMid!.scrollLeft).toBeGreaterThan(150);
    expect(atMid!.hasFadeLeft).toBe(true);
    expect(atMid!.hasFadeRight).toBe(true);
    expect(atMid!.leftDisabled).toBe(false);
    expect(atMid!.rightDisabled).toBe(false);
    expect(Math.abs(atMid!.barHeight - atStart!.barHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 4. Step right to scroll-end: right fade clears, left fade remains, right button disables, last chip has clean padding.
    for (let step = 0; step < 8; step += 1) {
      if (await nextBtn.isDisabled()) break;
      await nextBtn.tap();
      await settle(page);
    }
    const atEnd = await readFilterBarState(page);
    expect(atEnd!.scrollLeft).toBeGreaterThan(atMid!.scrollLeft);
    expect(atEnd!.hasFadeLeft).toBe(true);
    expect(atEnd!.hasFadeRight).toBe(false);
    expect(atEnd!.leftDisabled).toBe(false);
    expect(atEnd!.rightDisabled).toBe(true);
    expect(atEnd!.leftBtnTitle).toMatch(/^Scroll left · \d+ filters?$/);
    expect(atEnd!.lastChipRightGap).toBeGreaterThanOrEqual(12);
    expect(Math.abs(atEnd!.barHeight - atStart!.barHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 5. Toggle a scrolled-to chip (`Reads`) cleanly at scroll-end: inserting `Reset` on the left and `all`
    //    after `Reads` keeps both `Reads` and `all` completely inside the track with zero right-edge clipping.
    const readsChip = page.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Reads/ });
    await readsChip.tap();
    await settle(page);
    expect(await readsChip.getAttribute("aria-pressed")).toBe("false");
    const afterReadsToggle = await readFilterBarState(page);
    expect(afterReadsToggle!.hasFadeRight).toBe(false);
    expect(afterReadsToggle!.rightDisabled).toBe(true);
    const readsAndAllBounds = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>("[data-slot='filter-bar']")!;
      const track = bar.querySelector<HTMLElement>("[data-slot='filter-bar-track']")!.getBoundingClientRect();
      const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")];
      const reads = buttons.find((b) => b.innerText.trim().startsWith("Reads"))?.getBoundingClientRect();
      const allBtn = buttons.find((b) => b.innerText.trim() === "all")?.getBoundingClientRect();
      return {
        readsVisible: reads !== undefined && reads.left >= track.left + 20 && reads.right <= track.right - 20,
        allVisible: allBtn !== undefined && allBtn.left >= track.left + 20 && allBtn.right <= track.right - 12,
      };
    });
    expect(readsAndAllBounds).toEqual({ readsVisible: true, allVisible: true });

    for (let step = 0; step < 8; step += 1) {
      if (await prevBtn.isDisabled()) break;
      await prevBtn.tap();
      await settle(page);
    }
    const backAtStart = await readFilterBarState(page);
    expect(backAtStart!.scrollLeft).toBe(0);
    expect(backAtStart!.hasFadeLeft).toBe(false);
    expect(backAtStart!.hasFadeRight).toBe(true);
    expect(backAtStart!.leftDisabled).toBe(true);
    expect(backAtStart!.rightDisabled).toBe(false);

    await page.locator("[data-slot='filter-bar']").getByRole("button", { name: "Reset" }).tap();
    await settle(page);
    expect(await readsChip.getAttribute("aria-pressed")).toBe("true");

    // 6. Switching estate to `storefront` re-measures chip count dynamically while keeping overflow affordance clean.
    await page.getByRole("radio", { name: "storefront" }).tap();
    await settle(page);
    const storefrontState = await readFilterBarState(page);
    expect(storefrontState!.chipCount).toBe(8);
    expect(storefrontState!.hasFadeRight).toBe(true);
    expect(storefrontState!.controlsVisible).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);

    // 7. Tablet 768x1024 (< lg) also renders the single-row scroll affordance and updates cleanly to scroll-end.
    const tablet = await open(TABLET, true);
    await tablet.getByRole("button", { name: "Controls" }).click();
    await settle(tablet);
    await tablet.getByRole("button", { name: /^Filters/ }).click();
    await settle(tablet);

    const tabletStart = await readFilterBarState(tablet);
    expect(tabletStart!.barHeight).toBeLessThanOrEqual(44);
    expect(tabletStart!.hasFadeLeft).toBe(false);
    expect(tabletStart!.hasFadeRight).toBe(true);
    expect(tabletStart!.controlsVisible).toBe(true);
    expect(tabletStart!.leftDisabled).toBe(true);
    expect(tabletStart!.rightDisabled).toBe(false);
    expect(await checkPage(tablet, CORNERS)).toEqual([]);
    expect(await axeDefects(tablet)).toEqual([]);

    const tabletNext = tablet.getByRole("button", { name: "Scroll filters right" });
    for (let step = 0; step < 4; step += 1) {
      if (await tabletNext.isDisabled()) break;
      await tabletNext.click();
      await settle(tablet);
    }
    const tabletEnd = await readFilterBarState(tablet);
    expect(tabletEnd!.hasFadeLeft).toBe(true);
    expect(tabletEnd!.hasFadeRight).toBe(false);
    expect(tabletEnd!.rightDisabled).toBe(true);
    expect(tabletEnd!.lastChipRightGap).toBeGreaterThanOrEqual(12);
    expect(await checkPage(tablet, CORNERS)).toEqual([]);
    expect(await axeDefects(tablet)).toEqual([]);
    await close(tablet);
  }, SLOW);

  // admits: integration: responsive >= lg breakpoint transition from horizontal strip to multi-row wrapping (omitting edge fades and scroll controls) plus watch/checkPage/axeDefects exist only in a real browser.
  test("laptop 1024x768 and desktop 1280x840 FilterBar wraps cleanly without mobile edge fades or scroll controls", async () => {
    for (const viewport of [LAPTOP, DESKTOP] as const) {
      const page = await open(viewport, true);
      await page.getByRole("button", { name: /^Filters/ }).click();
      await settle(page);

      const state = await readFilterBarState(page);
      expect(state).not.toBeNull();
      expect(state!.scrollWidth).toBeLessThanOrEqual(state!.clientWidth + 1);
      expect(state!.hasFadeLeft).toBe(false);
      expect(state!.hasFadeRight).toBe(false);
      expect(state!.controlsVisible).toBe(false);
      if (viewport === LAPTOP) expect(state!.barHeight).toBeGreaterThanOrEqual(60);
      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);
      await close(page);
    }
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `Inspector` bottom scroll fade and cue:
 * verifies overflowing `SeamInspectorView` and `NodeView` panels render a bottom token fade and
 * `Scroll for more` cue via `useSyncedScrollState`, synchronize in the same animation frame on
 * scroll, clear cleanly at scroll-end and on dynamic section collapse (`ResizeObserver`), stay
 * absent on non-overflowing views, keep keyboard-focused controls clear of the cue, preserve
 * `0px` `scrollHeight` impact and `24px` bottom padding, and pass `watch`, `checkPage`, and
 * `axeDefects` WCAG 2.2 AA across laptop (`1024x768`), desktop (`1280x840`), wide docked
 * (`1600x760`), phone (`375x667`), and all four skins.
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
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const WIDE = { viewport: { width: 1600, height: 760 } } as const;
const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const MIN_BOTTOM_CLEARANCE_PX = 23;

type ViewportSpec = typeof LAPTOP | typeof DESKTOP | typeof WIDE | typeof PHONE;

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

async function readInspectorCueState(inspector: Locator) {
  return inspector.evaluate((aside) => {
    const cue = aside.querySelector<HTMLElement>("[data-slot='inspector-scroll-cue']");
    const fade = aside.querySelector<HTMLElement>("[data-slot='inspector-fade-bottom']");
    const hint = aside.querySelector<HTMLElement>("[data-slot='inspector-scroll-hint']");
    const asideRect = aside.getBoundingClientRect();
    const borderBottom = Number.parseFloat(getComputedStyle(aside).borderBottomWidth) || 0;
    const asideInnerBottom = asideRect.bottom - borderBottom;
    const fadeRect = fade?.getBoundingClientRect();
    const hintRect = hint?.getBoundingClientRect();
    const body = aside.children[1] instanceof HTMLElement ? aside.children[1] : null;
    const lastContent = body?.lastElementChild instanceof HTMLElement ? body.lastElementChild : null;
    const lastRect = lastContent?.getBoundingClientRect();

    return {
      docScrollWidth: document.documentElement.scrollWidth,
      clientHeight: aside.clientHeight,
      scrollHeight: aside.scrollHeight,
      scrollTop: Math.round(aside.scrollTop),
      maxScroll: Math.max(0, aside.scrollHeight - aside.clientHeight),
      hasCue: cue !== null,
      cueAnchorHeight: cue ? Math.round(cue.getBoundingClientRect().height) : null,
      cuePointerEvents: cue ? getComputedStyle(cue).pointerEvents : null,
      hasFadeBottom: fadeRect !== undefined && fadeRect.height > 0,
      fadeHeight: fadeRect ? Math.round(fadeRect.height) : 0,
      hasHint: hintRect !== undefined && hintRect.height > 0,
      hintHeight: hintRect ? Math.round(hintRect.height) : 0,
      hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
      hintBottomDelta: hintRect ? Math.abs(Math.round(hintRect.bottom - asideInnerBottom)) : null,
      fadeTouchesHint:
        fadeRect !== undefined && hintRect !== undefined ? Math.abs(fadeRect.bottom - hintRect.top) <= 1 : null,
      hintSingleLine: hintRect !== undefined ? hintRect.height <= 36 : null,
      gapFromAsideBottom: lastRect ? Math.round(asideRect.bottom - lastRect.bottom) : null,
    };
  });
}

async function scrollAndCaptureSameFrame(inspector: Locator, targetScrollTop: number) {
  return inspector.evaluate(async (aside, nextTop) => {
    return new Promise<{
      readonly scrollTop: number;
      readonly hasFadeBottom: boolean;
      readonly hasHint: boolean;
      readonly hintText: string | null;
    }>((resolve) => {
      aside.addEventListener(
        "scroll",
        () => {
          requestAnimationFrame(() => {
            const fade = aside.querySelector<HTMLElement>("[data-slot='inspector-fade-bottom']");
            const hint = aside.querySelector<HTMLElement>("[data-slot='inspector-scroll-hint']");
            resolve({
              scrollTop: Math.round(aside.scrollTop),
              hasFadeBottom: fade !== null && fade.getBoundingClientRect().height > 0,
              hasHint: hint !== null && hint.getBoundingClientRect().height > 0,
              hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
            });
          });
        },
        { once: true },
      );
      aside.scrollTop = nextTop;
    });
  }, targetScrollTop);
}

async function openNodeViaJump(page: Page, query: string): Promise<void> {
  const jump = page.getByRole("combobox", { name: "Jump to node or root" });
  await jump.click();
  await jump.fill(query);
  await settle(page);
  const listbox = page.getByRole("listbox", { name: "Jump results" });
  await listbox.getByRole("option", { name: new RegExp(query) }).first().click({ modifiers: ["Shift"] });
  await settle(page);
}

describe.skipIf(browser === undefined)("GraphLab Inspector bottom scroll fade and cue in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium sticky bottom-0 h-0 layout geometry, zero scrollHeight impact, ResizeObserver collapse/expand sync, flushSync same-frame scroll paint, keyboard scroll-pb clearance, watch/checkPage, and axeDefects WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("laptop 1024x768 and desktop 1280x840 floating Inspector shows bottom fade and scroll cue on overflowing SeamInspectorView and NodeView, clears on scroll-end and collapse, omits cue on non-overflowing views, syncs same-frame, and passes watch/checkPage/axe across all four skins", async () => {
    // 1. Laptop 1024x768: overflowing SeamInspectorView & NodeView, same-frame scroll sync, and non-overflowing targets.
    const laptop = await open(LAPTOP, true);
    const laptopErrors: string[] = [];
    laptop.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") laptopErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    laptop.on("pageerror", (err) => laptopErrors.push(`pageerror: ${err.message}`));

    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });

    await laptopAsk.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(laptop);
    await laptopAsk.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await laptopInspector.waitFor({ state: "visible" });
    await settle(laptop);

    const laptopSeamTop = await readInspectorCueState(laptopInspector);
    expect(laptopSeamTop.maxScroll).toBeGreaterThan(50);
    expect(laptopSeamTop.scrollTop).toBe(0);
    expect(laptopSeamTop.hasCue).toBe(true);
    expect(laptopSeamTop.cueAnchorHeight).toBe(0);
    expect(laptopSeamTop.cuePointerEvents).toBe("none");
    expect(laptopSeamTop.hasFadeBottom).toBe(true);
    expect(laptopSeamTop.fadeHeight).toBe(24);
    expect(laptopSeamTop.hasHint).toBe(true);
    expect(laptopSeamTop.hintText).toBe("Scroll for more");
    expect(laptopSeamTop.hintSingleLine).toBe(true);
    expect(laptopSeamTop.hintBottomDelta).toBeLessThanOrEqual(1);
    expect(laptopSeamTop.fadeTouchesHint).toBe(true);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);

    // Same-frame scroll to bottom clears both fade and cue immediately without altering scrollHeight.
    const laptopSeamBottomSameFrame = await scrollAndCaptureSameFrame(laptopInspector, 10_000);
    expect(laptopSeamBottomSameFrame.scrollTop).toBeGreaterThan(50);
    expect(laptopSeamBottomSameFrame.hasFadeBottom).toBe(false);
    expect(laptopSeamBottomSameFrame.hasHint).toBe(false);
    expect(laptopSeamBottomSameFrame.hintText).toBeNull();
    await settle(laptop);

    const laptopSeamBottom = await readInspectorCueState(laptopInspector);
    expect(laptopSeamBottom.scrollHeight).toBe(laptopSeamTop.scrollHeight);
    expect(laptopSeamBottom.hasCue).toBe(false);
    expect(laptopSeamBottom.gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);

    // Same-frame scroll back to top restores fade and cue immediately.
    const laptopSeamBackTop = await scrollAndCaptureSameFrame(laptopInspector, 0);
    expect(laptopSeamBackTop.scrollTop).toBe(0);
    expect(laptopSeamBackTop.hasFadeBottom).toBe(true);
    expect(laptopSeamBackTop.hasHint).toBe(true);
    expect(laptopSeamBackTop.hintText).toBe("Scroll for more");

    // Overflowing NodeView (`audit-sink/ingest`) shows cue at top and clears at bottom.
    await laptopInspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await settle(laptop);
    await laptopAsk.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(laptop);
    await laptopAsk.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await laptopInspector.waitFor({ state: "visible" });
    await settle(laptop);

    const laptopNodeTop = await readInspectorCueState(laptopInspector);
    expect(laptopNodeTop.maxScroll).toBeGreaterThan(50);
    expect(laptopNodeTop.hasFadeBottom).toBe(true);
    expect(laptopNodeTop.hasHint).toBe(true);
    expect(laptopNodeTop.hintText).toBe("Scroll for more");

    const laptopNodeBottom = await scrollAndCaptureSameFrame(laptopInspector, 10_000);
    expect(laptopNodeBottom.hasFadeBottom).toBe(false);
    expect(laptopNodeBottom.hasHint).toBe(false);

    // Non-overflowing NodeView (`SETTLEMENT_TTL`) and non-overflowing SeamInspectorView (`e-catalog-ttl`) omit cue.
    await laptopInspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await settle(laptop);
    await openNodeViaJump(laptop, "SETTLEMENT_TTL");
    await laptopInspector.waitFor({ state: "visible" });
    await laptopInspector.getByRole("heading", { level: 2, name: "SETTLEMENT_TTL" }).waitFor({ state: "visible" });

    const laptopShortNode = await readInspectorCueState(laptopInspector);
    expect(laptopShortNode.maxScroll).toBeLessThanOrEqual(1);
    expect(laptopShortNode.hasCue).toBe(false);
    expect(laptopShortNode.hasFadeBottom).toBe(false);
    expect(laptopShortNode.hasHint).toBe(false);

    await laptopInspector.locator("button[title='Inspect this seam']").first().click();
    await laptopInspector.getByRole("button", { name: /^Copy seam id: e-catalog-ttl$/ }).waitFor({ state: "visible" });
    await settle(laptop);
    const laptopShortSeam = await readInspectorCueState(laptopInspector);
    expect(laptopShortSeam.maxScroll).toBeLessThanOrEqual(1);
    expect(laptopShortSeam.hasCue).toBe(false);
    expect(laptopShortSeam.hasFadeBottom).toBe(false);
    expect(laptopShortSeam.hasHint).toBe(false);

    expect(laptopErrors).toEqual([]);
    await close(laptop);

    // 2. Desktop 1280x840: overflowing seam across all 4 skins, dynamic collapse/expand sync, keyboard clearance, and non-overflowing node.
    const desktop = await open(DESKTOP, true);
    const desktopErrors: string[] = [];
    desktop.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") desktopErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    desktop.on("pageerror", (err) => desktopErrors.push(`pageerror: ${err.message}`));

    const ask = desktop.getByRole("complementary", { name: "Ask the graph" });
    const inspector = desktop.getByRole("complementary", { name: "Inspector" });

    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(desktop);
    await ask.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(desktop);

    const desktopSeamTop = await readInspectorCueState(inspector);
    expect(desktopSeamTop.maxScroll).toBeGreaterThan(10);
    expect(desktopSeamTop.hasFadeBottom).toBe(true);
    expect(desktopSeamTop.hasHint).toBe(true);
    expect(desktopSeamTop.hintText).toBe("Scroll for more");

    // Verify clean fade, solid sunken cue bar, and WCAG 2.2 AA contrast across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(desktop, skin, theme);
        const state = await readInspectorCueState(inspector);
        expect({
          skin,
          theme,
          hasFadeBottom: state.hasFadeBottom,
          hasHint: state.hasHint,
          hintSingleLine: state.hintSingleLine,
          hintText: state.hintText,
        }).toEqual({
          skin,
          theme,
          hasFadeBottom: true,
          hasHint: true,
          hintSingleLine: true,
          hintText: "Scroll for more",
        });
        expect({ skin, theme, defects: await checkPage(desktop, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(desktop) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(desktop, "sibylline", "light");

    // Dynamic ResizeObserver check: collapsing `Reads custody & config` removes overflow and hides the cue; re-expanding restores it.
    const custodyToggle = inspector.getByRole("button", { name: /^Reads custody & config/ });
    await custodyToggle.click();
    await settle(desktop);
    const collapsed = await readInspectorCueState(inspector);
    expect(collapsed.maxScroll).toBeLessThanOrEqual(1);
    expect(collapsed.hasCue).toBe(false);
    expect(collapsed.hasFadeBottom).toBe(false);
    expect(collapsed.hasHint).toBe(false);

    await custodyToggle.click();
    await settle(desktop);
    const reExpanded = await readInspectorCueState(inspector);
    expect(reExpanded.maxScroll).toBeGreaterThan(10);
    expect(reExpanded.hasFadeBottom).toBe(true);
    expect(reExpanded.hasHint).toBe(true);

    // Scroll to bottom clears cue and keeps full 24px bottom clearance.
    const desktopBottomSameFrame = await scrollAndCaptureSameFrame(inspector, 10_000);
    expect(desktopBottomSameFrame.hasFadeBottom).toBe(false);
    expect(desktopBottomSameFrame.hasHint).toBe(false);
    await settle(desktop);
    const desktopBottom = await readInspectorCueState(inspector);
    expect(desktopBottom.gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    // Switch to overflowing NodeView (`audit-sink/ingest`): cue resets cleanly on target change and Tab keeps focused items clear of cue.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(desktop);
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "audit-sink/ingest" }).waitFor({ state: "visible" });
    await settle(desktop);

    const desktopNodeTop = await readInspectorCueState(inspector);
    expect(desktopNodeTop.scrollTop).toBe(0);
    expect(desktopNodeTop.maxScroll).toBeGreaterThan(10);
    expect(desktopNodeTop.hasFadeBottom).toBe(true);
    expect(desktopNodeTop.hasHint).toBe(true);

    // Focus the first In seam row and Tab to the last seam row: scroll-pb-14 scrolls it cleanly clear and reaches bottom.
    const seamButtons = inspector.locator("button[title='Inspect this seam'], button[title='Not drawn in this view']");
    const seamCount = await seamButtons.count();
    expect(seamCount).toBeGreaterThan(1);
    await seamButtons.nth(seamCount - 2).focus();
    await desktop.keyboard.press("Tab");
    await settle(desktop);
    const focusedClearance = await inspector.evaluate((aside) => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !aside.contains(active)) return null;
      const asideRect = aside.getBoundingClientRect();
      const btnRect = active.getBoundingClientRect();
      const hint = aside.querySelector<HTMLElement>("[data-slot='inspector-scroll-hint']");
      const hintTop = hint ? hint.getBoundingClientRect().top : asideRect.bottom;
      return {
        insideTop: btnRect.top >= asideRect.top - 1,
        clearOfBottomCue: btnRect.bottom <= hintTop + 1,
        hasHint: hint !== null,
      };
    });
    expect(focusedClearance).toEqual({
      insideTop: true,
      clearOfBottomCue: true,
      hasHint: false,
    });

    // Switch directly from overflowing NodeView to non-overflowing `SETTLEMENT_TTL`: cue clears immediately with no stray state.
    await openNodeViaJump(desktop, "SETTLEMENT_TTL");
    await inspector.getByRole("heading", { level: 2, name: "SETTLEMENT_TTL" }).waitFor({ state: "visible" });
    const desktopShortNode = await readInspectorCueState(inspector);
    expect(desktopShortNode.maxScroll).toBeLessThanOrEqual(1);
    expect(desktopShortNode.hasCue).toBe(false);
    expect(desktopShortNode.hasFadeBottom).toBe(false);
    expect(desktopShortNode.hasHint).toBe(false);

    expect(desktopErrors).toEqual([]);
    await close(desktop);
  }, SLOW);

  // admits: integration: responsive 2xl:bg-ground docked surface gradient, max-lg phone full-screen scroll overflow, flushSync zero-warning lifecycle, and watch/checkPage/axeDefects exist only in a real browser.
  test("wide 2xl docked 1600x760 and phone 375x667 Inspector show bottom fade and scroll cue when overflowing, clear at scroll-end, omit cue when non-overflowing, and pass watch/checkPage/axe with zero console warnings", async () => {
    // 1. Wide 2xl docked Inspector (1600x760, `2xl:bg-ground`).
    const wide = await open(WIDE, true);
    const wideErrors: string[] = [];
    wide.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") wideErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    wide.on("pageerror", (err) => wideErrors.push(`pageerror: ${err.message}`));

    const wideAsk = wide.getByRole("complementary", { name: "Ask the graph" });
    const wideInspector = wide.getByRole("complementary", { name: "Inspector" });

    await wideAsk.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(wide);
    await wideAsk.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await wideInspector.waitFor({ state: "visible" });
    await settle(wide);

    const wideSeamTop = await readInspectorCueState(wideInspector);
    expect(wideSeamTop.maxScroll).toBeGreaterThan(50);
    expect(wideSeamTop.hasFadeBottom).toBe(true);
    expect(wideSeamTop.hasHint).toBe(true);
    expect(wideSeamTop.hintText).toBe("Scroll for more");
    expect(wideSeamTop.hintBottomDelta).toBeLessThanOrEqual(1);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(wide, skin, theme);
        expect({ skin, theme, defects: await checkPage(wide, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(wide) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(wide, "sibylline", "light");

    const wideBottomSameFrame = await scrollAndCaptureSameFrame(wideInspector, 10_000);
    expect(wideBottomSameFrame.hasFadeBottom).toBe(false);
    expect(wideBottomSameFrame.hasHint).toBe(false);
    await settle(wide);
    expect((await readInspectorCueState(wideInspector)).gapFromAsideBottom).toBeGreaterThanOrEqual(MIN_BOTTOM_CLEARANCE_PX);

    // Non-overflowing view on wide docked shows no cue.
    await openNodeViaJump(wide, "SETTLEMENT_TTL");
    await wideInspector.getByRole("heading", { level: 2, name: "SETTLEMENT_TTL" }).waitFor({ state: "visible" });
    const wideShortNode = await readInspectorCueState(wideInspector);
    expect(wideShortNode.maxScroll).toBeLessThanOrEqual(1);
    expect(wideShortNode.hasCue).toBe(false);

    expect(wideErrors).toEqual([]);
    await close(wide);

    // 2. Phone full-screen overlay (375x667).
    const phone = await open(PHONE, true);
    const phoneErrors: string[] = [];
    phone.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") phoneErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    phone.on("pageerror", (err) => phoneErrors.push(`pageerror: ${err.message}`));

    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await settle(phone);
    const phoneAsk = phone.getByRole("complementary", { name: "Ask the graph" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });

    await phoneAsk.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(phone);
    await phoneAsk.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().tap();
    await phoneInspector.waitFor({ state: "visible" });
    await settle(phone);

    const phoneTop = await readInspectorCueState(phoneInspector);
    expect(phoneTop.docScrollWidth).toBeLessThanOrEqual(375);
    expect(phoneTop.maxScroll).toBeGreaterThan(20);
    expect(phoneTop.hasFadeBottom).toBe(true);
    expect(phoneTop.hasHint).toBe(true);
    expect(phoneTop.hintText).toBe("Scroll for more");
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    const phoneBottomSameFrame = await scrollAndCaptureSameFrame(phoneInspector, 10_000);
    expect(phoneBottomSameFrame.hasFadeBottom).toBe(false);
    expect(phoneBottomSameFrame.hasHint).toBe(false);
    await settle(phone);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    expect(phoneErrors).toEqual([]);
    await close(phone);
  }, SLOW);
});

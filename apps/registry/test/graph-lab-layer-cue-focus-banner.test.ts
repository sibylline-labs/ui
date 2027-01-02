/**
 * Disjoint browser regression suite for GraphLab `LayerCue` coexistence alongside `FocusBanner`:
 * verifies that selecting an Ask lens row in Bands view with off-screen layers keeps `LayerCue`
 * (`[role=group][aria-label='Graph layers']`) visible, interactive (`Previous layer` / `Next layer`),
 * and clear of `FocusBanner`, open `Inspector` (floating and docked), and painted `LAYER N` canvas
 * headings across desktop (`1280x840`), laptop (`1024x768`), wide (`1600x900`), phone (`375x812`),
 * and narrow phone (`320x568`) viewports, and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA
 * across all four skins and light/dark registers.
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
const WIDE = { viewport: { width: 1600, height: 900 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const NARROW_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const LONG_GOVERN_LABEL = "Calls without trust_anchors or open.because";

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof WIDE | typeof PHONE | typeof NARROW_PHONE;

type Rect = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
};

type HeadingBox = {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type HeadingProbeHost = {
  resetLayerCueHeadingProbe?: () => void;
  readLayerCueHeadingProbe?: () => readonly HeadingBox[];
};

type TopHudSnapshot = {
  readonly canvas: Rect;
  readonly banner: (Rect & { readonly text: string }) | null;
  readonly cue: (Rect & { readonly text: string }) | null;
  readonly inspector: Rect | null;
  readonly headings: readonly HeadingBox[];
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installHeadingProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let calls: HeadingBox[] = [];
    const host = window as unknown as HeadingProbeHost;
    host.resetLayerCueHeadingProbe = () => {
      calls = [];
    };
    host.readLayerCueHeadingProbe = () => [...calls];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220 && /^(LAYER|BAND)\s+\d/i.test(String(text))) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const sx = (m.a * x + m.c * y + m.e) / dpr;
        const sy = (m.b * x + m.d * y + m.f) / dpr;
        const tm = this.measureText(String(text));
        const fontMatch = /(\d+(?:\.\d+)?)px/.exec(this.font);
        const fontPx = fontMatch ? Number(fontMatch[1]) : 10;
        const scaleX = Math.hypot(m.a, m.c) / dpr;
        const scaleY = Math.hypot(m.b, m.d) / dpr;
        const w = tm.width * scaleX;
        const h = fontPx * scaleY;
        const top = this.textBaseline === "bottom" ? sy - h : this.textBaseline === "top" ? sy : sy - h / 2;
        const left =
          this.textAlign === "left" || this.textAlign === "start"
            ? sx
            : this.textAlign === "right" || this.textAlign === "end"
              ? sx - w
              : sx - w / 2;
        calls.push({ text: String(text), left, right: left + w, top, bottom: top + h });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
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
  await installHeadingProbe(page);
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

async function chooseLens(ask: Locator, label: RegExp, touch: boolean): Promise<void> {
  const trigger = ask.locator("button[aria-expanded]");
  if (touch) await trigger.tap();
  else await trigger.click();
  const item = ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: label });
  if (touch) await item.tap();
  else await item.click();
}

async function measureTopHud(page: Page): Promise<TopHudSnapshot> {
  await page.evaluate(() => {
    (window as unknown as HeadingProbeHost).resetLayerCueHeadingProbe?.();
    document.documentElement.classList.toggle("layer-cue-probe-tick");
  });
  await settle(page);
  return page.evaluate((): TopHudSnapshot => {
    const canvasEl = document.querySelector<HTMLElement>(".graph-lab-canvas");
    if (!canvasEl) throw new Error("missing .graph-lab-canvas");
    const cr = canvasEl.getBoundingClientRect();
    const toRel = (r: DOMRect): Rect => ({
      left: r.left - cr.left,
      right: r.right - cr.left,
      top: r.top - cr.top,
      bottom: r.bottom - cr.top,
      width: r.width,
      height: r.height,
    });
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    const bannerEl = clearBtn ? clearBtn.closest<HTMLElement>("div.pointer-events-auto") : null;
    const br = bannerEl ? bannerEl.getBoundingClientRect() : null;
    const cueEl = document.querySelector<HTMLElement>("[role=group][aria-label='Graph layers']");
    const lr = cueEl ? cueEl.getBoundingClientRect() : null;
    const inspEl = document.querySelector<HTMLElement>("aside[aria-label='Inspector']");
    const ir = inspEl ? inspEl.getBoundingClientRect() : null;
    const rawHeadings = (window as unknown as HeadingProbeHost).readLayerCueHeadingProbe?.() ?? [];
    const visibleHeadings = rawHeadings.filter((h) => h.right > 0 && h.left < cr.width);
    return {
      canvas: { left: 0, right: cr.width, top: 0, bottom: cr.height, width: cr.width, height: cr.height },
      banner:
        br && br.width > 0 && br.height > 0
          ? { ...toRel(br), text: bannerEl?.querySelector<HTMLElement>("span.truncate")?.textContent?.trim() ?? "" }
          : null,
      cue: lr && lr.width > 0 && lr.height > 0 ? { ...toRel(lr), text: cueEl?.textContent?.trim() ?? "" } : null,
      inspector: ir && ir.width > 0 && ir.height > 0 ? toRel(ir) : null,
      headings: visibleHeadings,
    };
  });
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function expectDisjointInsideCanvas(snap: TopHudSnapshot): void {
  expect(snap.banner).not.toBeNull();
  expect(snap.cue).not.toBeNull();
  const banner = snap.banner!;
  const cue = snap.cue!;
  expect(rectsOverlap(banner, cue)).toBe(false);
  expect(banner.left).toBeGreaterThanOrEqual(11.5);
  expect(banner.right).toBeLessThanOrEqual(snap.canvas.width - 11.5);
  expect(cue.left).toBeGreaterThanOrEqual(11.5);
  expect(cue.right).toBeLessThanOrEqual(snap.canvas.width - 11.5);
  if (snap.inspector && snap.inspector.left > 0 && snap.inspector.left < snap.canvas.width) {
    // Floating desktop Inspector sits inside the canvas right edge: both top pills must clear it.
    expect(banner.right).toBeLessThanOrEqual(snap.inspector.left - 8);
    expect(cue.right).toBeLessThanOrEqual(snap.inspector.left - 8);
  }
}

describe.skipIf(browser === undefined)("GraphLab LayerCue coexistence with FocusBanner in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium CSS Grid/Flexbox container-query breakpoints (@[60rem], 2xl:@[60rem]), floating vs docked Inspector bounds, real layer stepping, Canvas 2D LAYER heading clearance, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop, laptop, and wide viewports keep LayerCue visible, interactive, and non-overlapping alongside FocusBanner and open Inspector across all skins", async () => {
    // 1. Desktop 1280x840 (canvasW = 960px >= 60rem): side-by-side single top row when Inspector is closed.
    const desktop = await open(DESKTOP, true);
    const ask = desktop.getByRole("complementary", { name: "Ask the graph" });
    const inspector = desktop.getByRole("complementary", { name: "Inspector" });
    const cue = desktop.getByRole("group", { name: "Graph layers" });

    // Pin Objects -> session (Layer 0) and close Inspector: Layer 4 remains off-screen right.
    await chooseLens(ask, /Objects/, false);
    await ask.getByRole("button", { name: /^session/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);

    const desktopSideBySide = await measureTopHud(desktop);
    expectDisjointInsideCanvas(desktopSideBySide);
    expect(desktopSideBySide.banner!.text).toBe("session");
    expect(desktopSideBySide.cue!.text).toContain("more");
    // Side-by-side row 1: LayerCue sits to the right of FocusBanner on the same horizontal centerline.
    expect(desktopSideBySide.cue!.left - desktopSideBySide.banner!.right).toBeGreaterThanOrEqual(12);
    const bannerMidY = (desktopSideBySide.banner!.top + desktopSideBySide.banner!.bottom) / 2;
    const cueMidY = (desktopSideBySide.cue!.top + desktopSideBySide.cue!.bottom) / 2;
    expect(Math.abs(bannerMidY - cueMidY)).toBeLessThanOrEqual(3);

    // Stepping Next layer and Previous layer updates band window while keeping FocusBanner active.
    const beforeStepText = desktopSideBySide.cue!.text;
    await cue.getByRole("button", { name: "Next layer" }).click();
    await settle(desktop);
    const steppedDesktop = await measureTopHud(desktop);
    expectDisjointInsideCanvas(steppedDesktop);
    expect(steppedDesktop.banner!.text).toBe("session");
    expect(steppedDesktop.cue!.text).not.toBe(beforeStepText);

    await cue.getByRole("button", { name: "Previous layer" }).click();
    await settle(desktop);
    const steppedBack = await measureTopHud(desktop);
    expectDisjointInsideCanvas(steppedBack);
    expect(steppedBack.cue!.text).toBe(beforeStepText);

    // Pin Overview -> Services (Layer 0 off-left) and sweep all 4 skins across light/dark registers.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(desktop);
    await ask.getByRole("button", { name: /^Services/ }).first().click();
    await settle(desktop);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(desktop, skin, theme);
        const themed = await measureTopHud(desktop);
        expectDisjointInsideCanvas(themed);
        expect(themed.cue!.left - themed.banner!.right).toBeGreaterThanOrEqual(12);
        expect({ skin, theme, defects: await checkPage(desktop, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(desktop) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(desktop, "sibylline", "light");

    // Max-width 28rem (448px) FocusBanner + zoomed-in off-screen layers stay disjoint on row 1.
    await chooseLens(ask, /Unstated/, false);
    await ask.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).click();
    await desktop.getByRole("button", { name: "Zoom in" }).click();
    await desktop.getByRole("button", { name: "Zoom in" }).click();
    await settle(desktop);
    const desktopLong = await measureTopHud(desktop);
    expectDisjointInsideCanvas(desktopLong);
    expect(desktopLong.banner!.width).toBeLessThanOrEqual(448.5);
    expect(desktopLong.cue!.left - desktopLong.banner!.right).toBeGreaterThanOrEqual(8);

    // Floating Inspector open on desktop (1280x840): stacks cleanly to row 2 left of Inspector.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(desktop);
    await ask.getByRole("button", { name: /^auth-broker/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.getByRole("button", { name: "Zoom in" }).click();
    await desktop.getByRole("button", { name: "Zoom in" }).click();
    await settle(desktop);

    const desktopInspector = await measureTopHud(desktop);
    expectDisjointInsideCanvas(desktopInspector);
    expect(desktopInspector.inspector).not.toBeNull();
    expect(desktopInspector.cue!.top - desktopInspector.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(await checkPage(desktop, CORNERS)).toEqual([]);
    expect(await axeDefects(desktop)).toEqual([]);

    // Rings hides LayerCue while keeping FocusBanner; clearing focus restores standalone top-right LayerCue in Bands.
    await desktop.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await desktop.getByRole("radio", { name: "Rings" }).click();
    await settle(desktop);
    const inRings = await measureTopHud(desktop);
    expect(inRings.banner).not.toBeNull();
    expect(inRings.cue).toBeNull();

    await desktop.getByRole("radio", { name: "Bands" }).click();
    await settle(desktop);
    await desktop.getByRole("button", { name: "Clear focus (Esc)" }).click();
    await settle(desktop);
    const unpinned = await measureTopHud(desktop);
    expect(unpinned.banner).toBeNull();
    expect(unpinned.cue).not.toBeNull();
    expect(unpinned.cue!.top).toBeLessThanOrEqual(16);
    await close(desktop);

    // 2. Laptop 1024x768 (canvasW = 704px < 60rem): stacks cleanly to row 2 with Bands headings below LayerCue.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });
    const laptopCue = laptop.getByRole("group", { name: "Graph layers" });

    await chooseLens(laptopAsk, /Objects/, false);
    await laptopAsk.getByRole("button", { name: /^session/ }).first().click();
    await laptopInspector.waitFor({ state: "visible" });
    await laptop.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await settle(laptop);

    const laptopStacked = await measureTopHud(laptop);
    expectDisjointInsideCanvas(laptopStacked);
    expect(laptopStacked.cue!.top - laptopStacked.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(laptopStacked.headings.length).toBeGreaterThan(0);
    for (const h of laptopStacked.headings) {
      expect(h.top - laptopStacked.cue!.bottom).toBeGreaterThanOrEqual(8);
    }

    const laptopBefore = laptopStacked.cue!.text;
    await laptopCue.getByRole("button", { name: "Next layer" }).click();
    await settle(laptop);
    const laptopStepped = await measureTopHud(laptop);
    expectDisjointInsideCanvas(laptopStepped);
    expect(laptopStepped.cue!.text).not.toBe(laptopBefore);
    for (const h of laptopStepped.headings) {
      expect(h.top - laptopStepped.cue!.bottom).toBeGreaterThanOrEqual(8);
    }

    // Laptop with floating Inspector open (AskPanel hides): stacked cleanly left of floating Inspector.
    await laptopAsk.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(laptop);
    await laptopAsk.getByRole("button", { name: /^auth-broker/ }).first().click();
    await laptopInspector.waitFor({ state: "visible" });
    await laptop.getByRole("button", { name: "Zoom in" }).click();
    await laptop.getByRole("button", { name: "Zoom in" }).click();
    await settle(laptop);
    const laptopInsp = await measureTopHud(laptop);
    expectDisjointInsideCanvas(laptopInsp);
    expect(laptopInsp.cue!.top - laptopInsp.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // 3. Wide 1600x900 with docked 2xl Inspector (canvasW = 928px < 60rem): stacks cleanly inside canvas bounds.
    const wide = await open(WIDE, true);
    const wideAsk = wide.getByRole("complementary", { name: "Ask the graph" });
    const wideInspector = wide.getByRole("complementary", { name: "Inspector" });

    await wideAsk.getByRole("button", { name: /^auth-broker/ }).first().click();
    await wideInspector.waitFor({ state: "visible" });
    await wide.getByRole("button", { name: "Zoom in" }).click();
    await wide.getByRole("button", { name: "Zoom in" }).click();
    await settle(wide);
    const wideInsp = await measureTopHud(wide);
    expectDisjointInsideCanvas(wideInsp);
    expect(wideInsp.cue!.top - wideInsp.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(await checkPage(wide, CORNERS)).toEqual([]);
    expect(await axeDefects(wide)).toEqual([]);
    await close(wide);
  }, SLOW);

  // admits: integration: real Chromium mobile touch flows, 375px/320px flex-col stacking, full-screen Inspector hide/restore via BEHIND_INSPECTOR, Canvas 2D LAYER heading clearance, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("phone 375x812 and 320x568 viewports keep LayerCue visible, centered below FocusBanner, tappable, and non-overlapping across Ask lenses, Inspector open/close, and all skins", async () => {
    const phone = await open(PHONE, true);
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    const inspector = phone.getByRole("complementary", { name: "Inspector" });
    const cue = phone.getByRole("group", { name: "Graph layers" });

    // 1. Pin Objects -> session: fullscreen Inspector hides LayerCue; closing Inspector reveals FocusBanner + LayerCue.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Objects/, true);
    await ask.getByRole("button", { name: /^session/ }).first().tap();
    await inspector.waitFor({ state: "visible" });
    await settle(phone);
    expect(await cue.isVisible()).toBe(false);

    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(phone);

    const phoneSession = await measureTopHud(phone);
    expectDisjointInsideCanvas(phoneSession);
    expect(phoneSession.banner!.text).toBe("session");
    expect(phoneSession.cue!.text).toContain("more");
    expect(phoneSession.cue!.top - phoneSession.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(Math.abs(phoneSession.cue!.left - (375 - phoneSession.cue!.right))).toBeLessThanOrEqual(2);
    for (const h of phoneSession.headings) {
      expect(h.top - phoneSession.cue!.bottom).toBeGreaterThanOrEqual(8);
    }

    // Tapping Next layer and Previous layer steps across Bands layers cleanly with headings below LayerCue.
    const initialCueText = phoneSession.cue!.text;
    await cue.getByRole("button", { name: "Next layer" }).tap();
    await settle(phone);
    const phoneStep1 = await measureTopHud(phone);
    expectDisjointInsideCanvas(phoneStep1);
    expect(phoneStep1.banner!.text).toBe("session");
    expect(phoneStep1.cue!.text).not.toBe(initialCueText);
    for (const h of phoneStep1.headings) {
      expect(h.top - phoneStep1.cue!.bottom).toBeGreaterThanOrEqual(8);
    }

    await cue.getByRole("button", { name: "Previous layer" }).tap();
    await settle(phone);
    const phoneBack = await measureTopHud(phone);
    expectDisjointInsideCanvas(phoneBack);
    expect(phoneBack.cue!.text).toBe("Layers 0–1 · 3 more");
    expect(await cue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);

    // 2. Pin Overview -> Services and sweep all 4 skins across light/dark registers.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Overview/, true);
    await ask.getByRole("button", { name: /^Services/ }).first().tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        const themed = await measureTopHud(phone);
        expectDisjointInsideCanvas(themed);
        expect(themed.cue!.top - themed.banner!.bottom).toBeGreaterThanOrEqual(6);
        expect(Math.abs(themed.banner!.left - (375 - themed.banner!.right))).toBeLessThanOrEqual(2);
        expect(Math.abs(themed.cue!.left - (375 - themed.cue!.right))).toBeLessThanOrEqual(2);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    // 3. Long govern label stays strictly inside [12, 363] with LayerCue centered cleanly underneath.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Unstated/, true);
    await ask.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);

    const phoneLong = await measureTopHud(phone);
    expectDisjointInsideCanvas(phoneLong);
    expect(phoneLong.banner!.left).toBeGreaterThanOrEqual(12);
    expect(phoneLong.banner!.right).toBeLessThanOrEqual(363);
    expect(phoneLong.cue!.top - phoneLong.banner!.bottom).toBeGreaterThanOrEqual(6);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    // Clearing focus restores standalone top-right LayerCue.
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).tap();
    await settle(phone);
    const phoneCleared = await measureTopHud(phone);
    expect(phoneCleared.banner).toBeNull();
    expect(phoneCleared.cue).not.toBeNull();
    expect(phoneCleared.cue!.top).toBeLessThanOrEqual(16);
    await close(phone);

    // 4. Narrow 320x568 phone stays strictly inside [12, 308] and steps layers cleanly.
    const narrow = await open(NARROW_PHONE, true);
    await narrow.getByRole("button", { name: /^Ask/ }).tap();
    const narrowAsk = narrow.getByRole("complementary", { name: "Ask the graph" });
    await narrowAsk.waitFor({ state: "visible" });
    await narrowAsk.getByRole("button", { name: /^Services/ }).first().tap();
    await narrow.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(narrow);

    const narrowSnap = await measureTopHud(narrow);
    expectDisjointInsideCanvas(narrowSnap);
    expect(narrowSnap.cue!.top - narrowSnap.banner!.bottom).toBeGreaterThanOrEqual(6);
    const narrowCue = narrow.getByRole("group", { name: "Graph layers" });
    const narrowBefore = narrowSnap.cue!.text;
    await narrowCue.getByRole("button", { name: "Next layer" }).tap();
    await settle(narrow);
    const narrowAfter = await measureTopHud(narrow);
    expectDisjointInsideCanvas(narrowAfter);
    expect(narrowAfter.cue!.text).not.toBe(narrowBefore);
    expect(await checkPage(narrow, CORNERS)).toEqual([]);
    expect(await axeDefects(narrow)).toEqual([]);
    await close(narrow);
  }, SLOW);
});

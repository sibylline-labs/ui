/**
 * Disjoint browser regression suite for GraphLab mobile `ContextTray` and one-tap `Show all` reset:
 * verifies on `< @2xl` (`< 672px`) viewports (`375x812` phone, `320x568` narrow phone, `640x812`
 * `sm:` Minimap boundary, and `671x812` pre-breakpoint) that filtering out node kinds surfaces a
 * docked footer bar below `.graph-lab-canvas` with withheld-node counts and a one-tap `Show all`
 * button without colliding with `Key +`, the zoom bar, `Legend`/`Shortcuts` popovers, `Minimap`,
 * or painted canvas nodes, transitions seamlessly to the floating bottom-center card at `@2xl+`
 * (`672x812`, `1024x768`), and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all
 * four skins.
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
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const NARROW_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const SM_SPLIT = { viewport: { width: 640, height: 812 } } as const;
const PRE_2XL = { viewport: { width: 671, height: 812 } } as const;
const AT_2XL = { viewport: { width: 672, height: 812 } } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof PHONE | typeof NARROW_PHONE | typeof SM_SPLIT | typeof PRE_2XL | typeof AT_2XL | typeof LAPTOP;

type Rect = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
};

type RecordedCanvasRect = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

type BandsRecorderHost = {
  resetMobileContextTrayProbe?: () => void;
  flushMobileContextTrayProbe?: () => { readonly rects: readonly RecordedCanvasRect[]; readonly labels: readonly string[] };
};

type ContextTraySnapshot = {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly docScrollWidth: number;
  readonly canvas: Rect;
  readonly trayOuter: (Rect & { readonly position: string }) | null;
  readonly tray: (Rect & { readonly text: string }) | null;
  readonly showAll: (Rect & { readonly scrollWidth: number; readonly clientWidth: number }) | null;
  readonly key: Rect | null;
  readonly zoomBar: Rect | null;
  readonly minimap: (Rect & { readonly visible: boolean }) | null;
  readonly hudHitsCol: number;
  readonly hudHitsPill: number;
  readonly gapColToHud: number | null;
  readonly gapPillToHud: number | null;
  readonly trayHitsCol: number;
  readonly trayHitsPill: number;
  readonly telemetryText: string;
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installCanvasProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origBegin = CanvasRenderingContext2D.prototype.beginPath;
    const origMove = CanvasRenderingContext2D.prototype.moveTo;
    const origLine = CanvasRenderingContext2D.prototype.lineTo;
    const origQuad = CanvasRenderingContext2D.prototype.quadraticCurveTo;
    const origFill = CanvasRenderingContext2D.prototype.fill;
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let pts: [number, number][] = [];
    let curRects: RecordedCanvasRect[] = [];
    let curLabels: string[] = [];
    const host = window as unknown as BandsRecorderHost;
    host.resetMobileContextTrayProbe = () => {
      curRects = [];
      curLabels = [];
    };
    host.flushMobileContextTrayProbe = () => ({ rects: [...curRects], labels: [...curLabels] });

    CanvasRenderingContext2D.prototype.beginPath = function (...args: unknown[]) {
      pts = [];
      return Reflect.apply(origBegin, this, args);
    };
    CanvasRenderingContext2D.prototype.moveTo = function (x, y) {
      pts.push([x, y]);
      return origMove.call(this, x, y);
    };
    CanvasRenderingContext2D.prototype.lineTo = function (x, y) {
      pts.push([x, y]);
      return origLine.call(this, x, y);
    };
    CanvasRenderingContext2D.prototype.quadraticCurveTo = function (cx, cy, x, y) {
      pts.push([cx, cy], [x, y]);
      return origQuad.call(this, cx, cy, x, y);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args: unknown[]) {
      if (this.canvas.clientWidth > 220 && pts.length >= 4) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const mapped = pts.map(([x, y]) => [(m.a * x + m.c * y + m.e) / dpr, (m.b * x + m.d * y + m.f) / dpr] as const);
        const xs = mapped.map((p) => p[0]);
        const ys = mapped.map((p) => p[1]);
        const rect = {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minY: Math.min(...ys),
          maxY: Math.max(...ys),
        };
        const w = rect.maxX - rect.minX;
        const h = rect.maxY - rect.minY;
        if (h > 120 && w > 60 && curRects.some((r) => r.maxY - r.minY <= 48)) {
          curRects = [];
          curLabels = [];
        }
        if (w >= 40 && h >= 12) curRects.push(rect);
      }
      return Reflect.apply(origFill, this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) curLabels.push(String(text));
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
  await installCanvasProbe(page);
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

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
}

async function readSnapshot(page: Page): Promise<ContextTraySnapshot> {
  await page.evaluate(() => {
    (window as unknown as BandsRecorderHost).resetMobileContextTrayProbe?.();
    document.documentElement.classList.toggle("mobile-tray-probe-tick");
  });
  await settle(page);
  return page.evaluate((): ContextTraySnapshot => {
    const canvasEl = document.querySelector<HTMLElement>(".graph-lab-canvas");
    if (!canvasEl) throw new Error("missing .graph-lab-canvas");
    const cr = canvasEl.getBoundingClientRect();
    const outerEl = document.querySelector<HTMLElement>("[data-slot='context-tray']");
    const or = outerEl ? outerEl.getBoundingClientRect() : null;
    const trayEl = document.querySelector<HTMLElement>("[role=region][aria-label='Withheld graph layers']");
    const tr = trayEl ? trayEl.getBoundingClientRect() : null;
    const showAllEl = trayEl
      ? [...trayEl.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Show all") ?? null
      : null;
    const sr = showAllEl ? showAllEl.getBoundingClientRect() : null;
    const keyEl = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim().startsWith("Key")) ?? null;
    const kr = keyEl ? keyEl.getBoundingClientRect() : null;
    const zoomOut = document.querySelector<HTMLButtonElement>("button[aria-label='Zoom out']");
    const zoomBarEl = zoomOut?.parentElement ?? null;
    const zr = zoomBarEl ? zoomBarEl.getBoundingClientRect() : null;
    const minimapEl = document.querySelector<HTMLCanvasElement>("canvas[aria-label='Graph overview minimap']");
    const mr = minimapEl ? minimapEl.getBoundingClientRect() : null;
    const minimapStyle = minimapEl ? getComputedStyle(minimapEl) : null;
    const telemetryEl = document.querySelector<HTMLElement>("[data-slot='lab-telemetry']");

    const frame = (window as unknown as BandsRecorderHost).flushMobileContextTrayProbe?.() ?? { rects: [], labels: [] };
    const columns = frame.rects.filter((r) => r.maxY - r.minY > 120);
    const pills = frame.rects.filter((r) => r.maxY - r.minY <= 48 && r.maxX - r.minX >= 40);

    const hudBoxes = [kr, zr]
      .filter((r): r is DOMRect => r !== null && r.width > 0 && r.height > 0)
      .map((r) => ({ minX: r.left - cr.left, maxX: r.right - cr.left, minY: r.top - cr.top, maxY: r.bottom - cr.top }));
    const hudTopRel = hudBoxes.length > 0 ? Math.min(...hudBoxes.map((b) => b.minY)) : null;
    const trayRel =
      tr && tr.width > 0 && tr.height > 0
        ? [{ minX: tr.left - cr.left, maxX: tr.right - cr.left, minY: tr.top - cr.top, maxY: tr.bottom - cr.top }]
        : [];
    const maxColY = columns.reduce((m, c) => Math.max(m, c.maxY), Number.NEGATIVE_INFINITY);
    const maxPillY = pills.reduce((m, p) => Math.max(m, p.maxY), Number.NEGATIVE_INFINITY);

    return {
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: window.innerHeight,
      docScrollWidth: document.documentElement.scrollWidth,
      canvas: { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom, width: cr.width, height: cr.height },
      trayOuter:
        outerEl && or && or.width > 0 && or.height > 0
          ? { left: or.left, right: or.right, top: or.top, bottom: or.bottom, width: or.width, height: or.height, position: getComputedStyle(outerEl).position }
          : null,
      tray:
        trayEl && tr && tr.width > 0 && tr.height > 0
          ? { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom, width: tr.width, height: tr.height, text: trayEl.textContent?.trim() ?? "" }
          : null,
      showAll:
        showAllEl && sr && sr.width > 0 && sr.height > 0
          ? { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom, width: sr.width, height: sr.height, scrollWidth: showAllEl.scrollWidth, clientWidth: showAllEl.clientWidth }
          : null,
      key: kr && kr.width > 0 && kr.height > 0 ? { left: kr.left, right: kr.right, top: kr.top, bottom: kr.bottom, width: kr.width, height: kr.height } : null,
      zoomBar: zr && zr.width > 0 && zr.height > 0 ? { left: zr.left, right: zr.right, top: zr.top, bottom: zr.bottom, width: zr.width, height: zr.height } : null,
      minimap:
        mr && mr.width > 0 && mr.height > 0
          ? { left: mr.left, right: mr.right, top: mr.top, bottom: mr.bottom, width: mr.width, height: mr.height, visible: minimapStyle?.display !== "none" && minimapStyle?.visibility !== "hidden" }
          : null,
      hudHitsCol: columns.filter((r) => hudBoxes.some((t) => r.minX < t.maxX && r.maxX > t.minX && r.minY < t.maxY && r.maxY > t.minY)).length,
      hudHitsPill: pills.filter((r) => hudBoxes.some((t) => r.minX < t.maxX && r.maxX > t.minX && r.minY < t.maxY && r.maxY > t.minY)).length,
      gapColToHud: hudTopRel !== null && Number.isFinite(maxColY) ? Math.round((hudTopRel - maxColY) * 10) / 10 : null,
      gapPillToHud: hudTopRel !== null && Number.isFinite(maxPillY) ? Math.round((hudTopRel - maxPillY) * 10) / 10 : null,
      trayHitsCol: columns.filter((r) => trayRel.some((t) => r.minX < t.maxX && r.maxX > t.minX && r.minY < t.maxY && r.maxY > t.minY)).length,
      trayHitsPill: pills.filter((r) => trayRel.some((t) => r.minX < t.maxX && r.maxX > t.minX && r.minY < t.maxY && r.maxY > t.minY)).length,
      telemetryText: telemetryEl?.textContent?.trim() ?? "",
    };
  });
}

function expectDockedClean(snap: ContextTraySnapshot): void {
  expect(snap.docScrollWidth).toBeLessThanOrEqual(snap.viewportWidth);
  expect(snap.trayOuter).not.toBeNull();
  expect(snap.trayOuter!.position).toBe("static");
  expect(snap.trayOuter!.top).toBeGreaterThanOrEqual(snap.canvas.bottom - 1);
  expect(snap.trayOuter!.bottom).toBeLessThanOrEqual(snap.viewportHeight + 1);
  expect(snap.trayOuter!.left).toBeGreaterThanOrEqual(0);
  expect(snap.trayOuter!.right).toBeLessThanOrEqual(snap.viewportWidth + 0.5);
  expect(snap.tray).not.toBeNull();
  expect(snap.showAll).not.toBeNull();
  expect(snap.showAll!.height).toBeGreaterThanOrEqual(24);
  expect(snap.showAll!.scrollWidth).toBeLessThanOrEqual(snap.showAll!.clientWidth + 1);
  expect(snap.showAll!.right).toBeLessThanOrEqual(snap.viewportWidth - 10);
  if (snap.key) {
    expect(rectsOverlap(snap.trayOuter!, snap.key)).toBe(false);
    expect(snap.trayOuter!.top - snap.key.bottom).toBeGreaterThanOrEqual(10);
  }
  if (snap.zoomBar) {
    expect(rectsOverlap(snap.trayOuter!, snap.zoomBar)).toBe(false);
    expect(snap.trayOuter!.top - snap.zoomBar.bottom).toBeGreaterThanOrEqual(10);
  }
  if (snap.minimap && snap.minimap.visible) {
    expect(rectsOverlap(snap.trayOuter!, snap.minimap)).toBe(false);
  }
}

describe.skipIf(browser === undefined)("GraphLab mobile ContextTray and Show all reset in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium @container < @2xl flex docking, ResizeObserver canvas refit, Canvas 2D painted LAYER 0 clearance, Legend/Shortcuts popover layering, touch tap Show all restore, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("phone 375x812 and narrow 320x568 keep mobile ContextTray visible, non-overlapping, and restorable across Controls, popovers, Ask, Inspector, layouts, and all four skins", async () => {
    const phone = await open(PHONE, true);
    const trayRegion = phone.getByRole("region", { name: "Withheld graph layers" });

    // Unfiltered state omits ContextTray.
    expect(await trayRegion.count()).toBe(0);

    // 1. Expand Controls + Filters and withhold Secrets -> docked mobile footer appears below canvas.
    await phone.getByRole("button", { name: "Controls", exact: true }).tap();
    await settle(phone);
    await phone.getByRole("button", { name: /^Filters/ }).tap();
    await settle(phone);
    const secretsChip = phone.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ });
    await secretsChip.tap();
    await trayRegion.waitFor({ state: "visible" });
    await settle(phone);

    const openSnap = await readSnapshot(phone);
    expectDockedClean(openSnap);
    expect(openSnap.tray!.text).toContain("27 shown");
    expect(openSnap.tray!.text).toContain("3 withheld");
    expect(openSnap.tray!.text).toContain("Show all");
    expect(openSnap.hudHitsCol).toBe(0);
    expect(openSnap.hudHitsPill).toBe(0);
    expect(openSnap.gapColToHud).not.toBeNull();
    expect(openSnap.gapColToHud!).toBeGreaterThanOrEqual(12);
    expect(openSnap.gapPillToHud!).toBeGreaterThanOrEqual(24);

    // 2. Sweep all 4 skins (light + dark; govuk light only) for clean checkPage and WCAG 2.2 AA contrast.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        const themed = await readSnapshot(phone);
        expectDockedClean(themed);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    // 3. Opening Key + and Shortcuts popovers never collides with the docked ContextTray.
    const keyBtn = phone.getByRole("button", { name: "Key", exact: true });
    await keyBtn.tap();
    await settle(phone);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await keyBtn.tap();
    await settle(phone);

    const shortcutsBtn = phone.getByRole("button", { name: "Keyboard shortcuts" });
    await shortcutsBtn.tap();
    await settle(phone);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await shortcutsBtn.tap();
    await settle(phone);

    // 4. Collapsing Controls hides FilterBar on < lg, keeps docked ContextTray visible, and auto-refits canvas cleanly above Key + / ZoomBar.
    await phone.getByRole("button", { name: "Hide", exact: true }).tap();
    await settle(phone);
    expect(await phone.locator("[data-slot='filter-bar']").isVisible()).toBe(false);
    const collapsedSnap = await readSnapshot(phone);
    expectDockedClean(collapsedSnap);
    expect(collapsedSnap.canvas.height).toBeGreaterThan(openSnap.canvas.height + 60);
    expect(collapsedSnap.hudHitsCol).toBe(0);
    expect(collapsedSnap.hudHitsPill).toBe(0);
    expect(collapsedSnap.gapColToHud!).toBeGreaterThanOrEqual(12);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    // 5. Mobile Ask overlay covers cleanly; opening fullscreen Inspector hides ContextTray and closing restores it.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    await settle(phone);
    expect(await checkPage(phone, CORNERS)).toEqual([]);

    await ask.getByRole("button", { name: /^auth-broker/ }).first().tap();
    const inspector = phone.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(phone);
    expect(await trayRegion.isVisible()).toBe(false);

    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await trayRegion.waitFor({ state: "visible" });
    await settle(phone);
    expectDockedClean(await readSnapshot(phone));

    // Clear pinned focus so Bands/Rings/Web checks run on clean filtered state.
    const clearFocus = phone.getByRole("button", { name: "Clear focus (Esc)" });
    if (await clearFocus.isVisible()) {
      await clearFocus.tap();
      await settle(phone);
    }

    // 6. Bands layer stepping, Rings, and Web layouts all keep docked ContextTray visible and clean.
    const nextLayer = phone.getByRole("button", { name: "Next layer" });
    if (await nextLayer.isVisible()) {
      await nextLayer.tap();
      await settle(phone);
      expectDockedClean(await readSnapshot(phone));
    }
    await phone.getByRole("button", { name: "Controls", exact: true }).tap();
    await settle(phone);
    for (const mode of ["Rings", "Web", "Bands"] as const) {
      await phone.getByRole("radio", { name: mode }).tap();
      await settle(phone);
      expectDockedClean(await readSnapshot(phone));
      expect(await checkPage(phone, CORNERS)).toEqual([]);
      expect(await axeDefects(phone)).toEqual([]);
    }

    // 7. Services only switches copy to seam-map counts; one-tap Show all restores all 30 nodes and dismisses ContextTray.
    await phone.locator("[data-slot='filter-bar']").getByRole("button", { name: "Services only" }).tap();
    await settle(phone);
    const seamSnap = await readSnapshot(phone);
    expectDockedClean(seamSnap);
    expect(seamSnap.tray!.text).toContain("7 services");
    expect(seamSnap.tray!.text).toContain("23 withheld");

    await trayRegion.getByRole("button", { name: "Show all" }).tap();
    await trayRegion.waitFor({ state: "hidden" });
    await settle(phone);
    const restoredSnap = await readSnapshot(phone);
    expect(restoredSnap.tray).toBeNull();
    expect(restoredSnap.telemetryText).toContain("30 nodes");
    expect(await secretsChip.getAttribute("aria-pressed")).toBe("true");
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);

    // 8. Narrow 320x568 phone stays inside [0, 320] with zero overflow and working one-tap Show all.
    const narrow = await open(NARROW_PHONE, true);
    const narrowTray = narrow.getByRole("region", { name: "Withheld graph layers" });
    await narrow.getByRole("button", { name: "Controls", exact: true }).tap();
    await settle(narrow);
    await narrow.getByRole("button", { name: /^Filters/ }).tap();
    await settle(narrow);
    await narrow.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ }).tap();
    await narrowTray.waitFor({ state: "visible" });
    await settle(narrow);

    const narrowOpen = await readSnapshot(narrow);
    expectDockedClean(narrowOpen);
    expect(narrowOpen.tray!.text).toContain("3 withheld");
    expect(await checkPage(narrow, CORNERS)).toEqual([]);
    expect(await axeDefects(narrow)).toEqual([]);

    // Collapsing Controls on 320x568 also collapses FilterBar while keeping ContextTray visible and one-tap restorable.
    await narrow.getByRole("button", { name: "Hide", exact: true }).tap();
    await settle(narrow);
    expect(await narrow.locator("[data-slot='filter-bar']").isVisible()).toBe(false);
    const narrowCollapsed = await readSnapshot(narrow);
    expectDockedClean(narrowCollapsed);
    expect(narrowCollapsed.canvas.height).toBeGreaterThan(narrowOpen.canvas.height + 80);
    expect(await checkPage(narrow, CORNERS)).toEqual([]);
    expect(await axeDefects(narrow)).toEqual([]);

    await narrowTray.getByRole("button", { name: "Show all" }).tap();
    await narrowTray.waitFor({ state: "hidden" });
    await settle(narrow);
    expect((await readSnapshot(narrow)).telemetryText).toContain("30 nodes");
    await close(narrow);
  }, SLOW);

  // admits: integration: live Chromium @2xl container-query transition between docked footer and floating card, sm:block Minimap geometry at 640px..671px, and watch/checkPage/axeDefects exist only in a real browser.
  test("sm 640px Minimap coexistence, 671px->672px @2xl breakpoint transition, and 1024px desktop floating parity", async () => {
    // 1. 640x812 (sm:block Minimap active, < @2xl): docked below canvas, zero overlap with Minimap or ZoomBar.
    const sm = await open(SM_SPLIT, true);
    await sm.getByRole("button", { name: "Controls", exact: true }).click();
    await settle(sm);
    await sm.getByRole("button", { name: /^Filters/ }).click();
    await settle(sm);
    await sm.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ }).click();
    await sm.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "visible" });
    await settle(sm);
    const smSnap = await readSnapshot(sm);
    expectDockedClean(smSnap);
    expect(smSnap.minimap?.visible).toBe(true);
    expect(smSnap.hudHitsCol).toBe(0);
    expect(smSnap.hudHitsPill).toBe(0);
    expect(await checkPage(sm, CORNERS)).toEqual([]);
    expect(await axeDefects(sm)).toEqual([]);
    await close(sm);

    // 2. Exact @2xl (672px) container-query boundary: 671px docks in-flow, 672px floats bottom-center between Key + and ZoomBar.
    const pre = await open(PRE_2XL, true);
    await pre.getByRole("button", { name: "Controls", exact: true }).click();
    await settle(pre);
    await pre.getByRole("button", { name: /^Filters/ }).click();
    await settle(pre);
    await pre.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ }).click();
    await pre.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "visible" });
    await settle(pre);
    const preSnap = await readSnapshot(pre);
    expectDockedClean(preSnap);
    expect(await checkPage(pre, CORNERS)).toEqual([]);
    await close(pre);

    const at2xl = await open(AT_2XL, true);
    await at2xl.getByRole("button", { name: "Controls", exact: true }).click();
    await settle(at2xl);
    await at2xl.getByRole("button", { name: /^Filters/ }).click();
    await settle(at2xl);
    await at2xl.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ }).click();
    await at2xl.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "visible" });
    await settle(at2xl);
    const atSnap = await readSnapshot(at2xl);
    expect(atSnap.trayOuter).not.toBeNull();
    expect(atSnap.trayOuter!.position).toBe("absolute");
    expect(atSnap.tray).not.toBeNull();
    expect(atSnap.tray!.top).toBeGreaterThanOrEqual(atSnap.canvas.top);
    expect(atSnap.tray!.bottom).toBeLessThanOrEqual(atSnap.canvas.bottom - 8);
    expect(atSnap.tray!.left).toBeGreaterThanOrEqual(atSnap.key!.right + 8);
    expect(atSnap.tray!.right).toBeLessThanOrEqual(atSnap.zoomBar!.left - 8);
    expect(atSnap.trayHitsCol).toBe(0);
    expect(atSnap.trayHitsPill).toBe(0);
    expect(await checkPage(at2xl, CORNERS)).toEqual([]);
    expect(await axeDefects(at2xl)).toEqual([]);
    await close(at2xl);

    // 3. Laptop 1024x768 floating parity: floating bottom-center card clears Key +, ZoomBar, Legend popover, and LAYER 0.
    const laptop = await open(LAPTOP, true);
    await laptop.getByRole("button", { name: /^Filters/ }).click();
    await settle(laptop);
    await laptop.locator("[data-slot='filter-bar']").getByRole("button", { name: /^Secrets/ }).click();
    const laptopTray = laptop.getByRole("region", { name: "Withheld graph layers" });
    await laptopTray.waitFor({ state: "visible" });
    await settle(laptop);
    const laptopSnap = await readSnapshot(laptop);
    expect(laptopSnap.trayOuter!.position).toBe("absolute");
    expect(laptopSnap.tray!.height).toBeLessThanOrEqual(32);
    expect(laptopSnap.tray!.left).toBeGreaterThanOrEqual(laptopSnap.key!.right + 8);
    expect(laptopSnap.tray!.right).toBeLessThanOrEqual(laptopSnap.zoomBar!.left - 8);
    expect(laptopSnap.trayHitsCol).toBe(0);
    expect(laptopSnap.trayHitsPill).toBe(0);

    // Opening Legend popover on desktop keeps Legend cleanly above ContextTray with zero overlap defects.
    const laptopKey = laptop.getByRole("button", { name: "Key", exact: true });
    await laptopKey.click();
    await settle(laptop);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await laptopKey.click();
    await settle(laptop);

    await laptopTray.getByRole("button", { name: "Show all" }).click();
    await laptopTray.waitFor({ state: "hidden" });
    await settle(laptop);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    await close(laptop);
  }, SLOW);
});

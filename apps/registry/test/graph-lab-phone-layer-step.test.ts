/**
 * Disjoint browser regression suite for GraphLab Bands boundary layer stepping (`Previous layer` /
 * `Next layer`) across phone (`375x812`), narrow phone (`320x568`), laptop (`1024x768`), and
 * desktop (`1280x840`): verifies that stepping back to Layer 0 (including while `FocusBanner` +
 * stacked `LayerCue` are active) or forward to the last layer frames columns symmetrically inside
 * the viewport with zero blank half-viewport regression, zero mid-column peeking on either edge,
 * clean heading clearance below top HUD overlays, and zero `watch` / `checkPage` / `axe-core`
 * WCAG 2.2 AA defects across all four skins and light/dark registers.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Locator, Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const SHOTS = process.env["UI_SHOTS"];
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const NARROW_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof PHONE | typeof NARROW_PHONE | typeof LAPTOP | typeof DESKTOP;

type CanvasRect = {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
};

type HeadingBox = {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type BandsStepProbeHost = {
  resetBandsStepProbe?: () => void;
  readBandsStepProbe?: () => {
    readonly columns: readonly CanvasRect[];
    readonly pills: readonly CanvasRect[];
    readonly headings: readonly HeadingBox[];
  };
};

type BandsStepSnapshot = {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly cueText: string | null;
  readonly cueBottom: number | null;
  readonly bannerLabel: string | null;
  readonly columns: readonly CanvasRect[];
  readonly pills: readonly CanvasRect[];
  readonly headings: readonly HeadingBox[];
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installBandsStepProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origBegin = CanvasRenderingContext2D.prototype.beginPath;
    const origMove = CanvasRenderingContext2D.prototype.moveTo;
    const origLine = CanvasRenderingContext2D.prototype.lineTo;
    const origQuad = CanvasRenderingContext2D.prototype.quadraticCurveTo;
    const origFill = CanvasRenderingContext2D.prototype.fill;
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let pts: [number, number][] = [];
    let columns: CanvasRect[] = [];
    let pills: CanvasRect[] = [];
    let headings: HeadingBox[] = [];
    const host = window as unknown as BandsStepProbeHost;
    host.resetBandsStepProbe = () => {
      pts = [];
      columns = [];
      pills = [];
      headings = [];
    };
    host.readBandsStepProbe = () => ({ columns: [...columns], pills: [...pills], headings: [...headings] });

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
        const rect: CanvasRect = {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minY: Math.min(...ys),
          maxY: Math.max(...ys),
        };
        const w = rect.maxX - rect.minX;
        const h = rect.maxY - rect.minY;
        if (h > 120 && w > 60) {
          // A new frame starts when a column rect is painted after earlier pills or headings were emitted.
          if (pills.length > 0 || (headings.length > 0 && columns.length > 0 && rect.minX <= columns[columns.length - 1]!.minX)) {
            columns = [];
            pills = [];
            headings = [];
          }
          columns.push(rect);
        } else if (w >= 40 && h >= 12 && h <= 48) {
          pills.push(rect);
        }
      }
      return Reflect.apply(origFill, this, args);
    };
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
        headings.push({ text: String(text), left, right: left + w, top, bottom: top + h });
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

async function open(viewport: ViewportSpec, shotPrefix: string): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await installBandsStepProbe(page);
  const watchOpts = SHOTS ? { ...CORNERS, frames: join(SHOTS, shotPrefix) } : CORNERS;
  journeys.set(page, await watch(page, watchOpts));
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

async function measureBandsStep(page: Page): Promise<BandsStepSnapshot> {
  await page.evaluate(() => {
    (window as unknown as BandsStepProbeHost).resetBandsStepProbe?.();
    document.documentElement.classList.toggle("bands-step-probe-tick");
  });
  await settle(page);
  return page.evaluate((): BandsStepSnapshot => {
    const canvasEl = document.querySelector<HTMLElement>(".graph-lab-canvas");
    if (!canvasEl) throw new Error("missing .graph-lab-canvas");
    const cr = canvasEl.getBoundingClientRect();
    const cueEl = document.querySelector<HTMLElement>("[role=group][aria-label='Graph layers']");
    const cueRect = cueEl ? cueEl.getBoundingClientRect() : null;
    const bannerEl = document.querySelector<HTMLElement>("[data-slot='focus-banner']");
    const probe = (window as unknown as BandsStepProbeHost).readBandsStepProbe?.() ?? { columns: [], pills: [], headings: [] };
    const sortedCols = [...probe.columns].toSorted((a, b) => a.minX - b.minX);
    const dedupedCols: CanvasRect[] = [];
    for (const col of sortedCols) {
      const prev = dedupedCols[dedupedCols.length - 1];
      if (!prev || Math.abs(col.minX - prev.minX) > 2) dedupedCols.push(col);
    }
    const visiblePills = probe.pills.filter((p) => p.maxX > 0 && p.minX < cr.width);
    return {
      canvasW: cr.width,
      canvasH: cr.height,
      cueText: cueEl?.textContent?.trim() ?? null,
      cueBottom: cueRect ? cueRect.bottom - cr.top : null,
      bannerLabel: bannerEl?.querySelector<HTMLElement>("span.truncate")?.textContent?.trim() ?? null,
      columns: dedupedCols,
      pills: visiblePills,
      headings: probe.headings.filter((h) => h.right > 0 && h.left < cr.width && h.bottom > 0 && h.top < cr.height),
    };
  });
}

function expectCenteredNoPeek(snap: BandsStepSnapshot, expectedCount: number): void {
  // Only columns that intersect the horizontal viewport count as painted on-screen; none may peek mid-band.
  const onScreen = snap.columns.filter((c) => c.maxX > 0.5 && c.minX < snap.canvasW - 0.5);
  expect(onScreen.length).toBe(expectedCount);
  const hPad = snap.canvasW < 640 ? 15 : 27;
  for (const col of onScreen) {
    expect(col.minX).toBeGreaterThanOrEqual(hPad);
    expect(col.maxX).toBeLessThanOrEqual(snap.canvasW - hPad);
  }
  const first = onScreen[0]!;
  const last = onScreen[onScreen.length - 1]!;
  const spanMid = (first.minX + last.maxX) / 2;
  expect(Math.abs(spanMid - snap.canvasW / 2)).toBeLessThanOrEqual(2.5);
  if (snap.cueBottom !== null) {
    for (const h of snap.headings) {
      expect(h.top - snap.cueBottom).toBeGreaterThanOrEqual(8);
    }
  }
}

describe.skipIf(browser === undefined)("GraphLab Bands boundary layer stepping in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium Canvas 2D column-band projection, ResizeObserver canvas geometry with stacked FocusBanner + LayerCue, touch stepping, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("phone 375x812 and 320x568 Previous layer and Next layer steps frame Layers 0–1 and single-column layers centered without blank left/right half or peeking across all skins", async () => {
    const phone = await open(PHONE, "phone-375-layer-step");
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    const inspector = phone.getByRole("complementary", { name: "Inspector" });
    const cue = phone.getByRole("group", { name: "Graph layers" });

    // 1. Exact FocusBanner + stacked LayerCue reproduction: Objects -> session -> close Inspector -> Next -> Previous.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Objects/, true);
    await ask.getByRole("button", { name: /^session/ }).first().tap();
    await inspector.waitFor({ state: "visible" });
    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(phone);

    await cue.getByRole("button", { name: "Next layer" }).tap();
    await settle(phone);
    const phoneStepNext = await measureBandsStep(phone);
    expect(phoneStepNext.cueText).toBe("Layers 1–2 · 2 more");
    expectCenteredNoPeek(phoneStepNext, 2);

    await cue.getByRole("button", { name: "Previous layer" }).tap();
    await settle(phone);
    const phoneStepBack = await measureBandsStep(phone);
    expect(phoneStepBack.bannerLabel).toBe("session");
    expect(phoneStepBack.cueText).toBe("Layers 0–1 · 3 more");
    expect(await cue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(phoneStepBack, 2);
    // Layer 0 sits in the left half of the 375px viewport (never pushed into the right half).
    const phoneBackVisible = phoneStepBack.columns.filter((c) => c.maxX > 0.5 && c.minX < phoneStepBack.canvasW - 0.5);
    expect(phoneBackVisible[0]!.minX).toBeLessThan(60);

    // Sweep all 4 skins across light/dark registers on the stepped-back Layers 0–1 phone state.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    // 2. Services lens (starts on Layers 1–2) -> Previous layer also centers Layers 0–1 cleanly.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Overview/, true);
    await ask.getByRole("button", { name: /^Services/ }).first().tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);

    await cue.getByRole("button", { name: "Previous layer" }).tap();
    await settle(phone);
    const phoneServicesBack = await measureBandsStep(phone);
    expect(phoneServicesBack.cueText).toBe("Layers 0–1 · 3 more");
    expectCenteredNoPeek(phoneServicesBack, 2);

    // 3. Clear focus and walk all the way forward (L0–1 -> L2–3 -> L3–4) and back (L3–4 -> L1–2 -> L0–1).
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).tap();
    await settle(phone);
    const phoneInit = await measureBandsStep(phone);
    expect(phoneInit.cueText).toBe("Layers 0–1 · 3 more");
    expectCenteredNoPeek(phoneInit, 2);

    await cue.getByRole("button", { name: "Next layer" }).tap();
    await settle(phone);
    const phoneL23 = await measureBandsStep(phone);
    expect(phoneL23.cueText).toBe("Layers 2–3 · 1 more");
    expectCenteredNoPeek(phoneL23, 2);

    await cue.getByRole("button", { name: "Next layer" }).tap();
    await settle(phone);
    const phoneL34 = await measureBandsStep(phone);
    expect(phoneL34.cueText).toBe("Layers 3–4");
    expect(await cue.getByRole("button", { name: "Next layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(phoneL34, 2);

    await cue.getByRole("button", { name: "Previous layer" }).tap();
    await settle(phone);
    const phoneBack12 = await measureBandsStep(phone);
    expect(phoneBack12.cueText).toBe("Layers 1–2 · 2 more");
    expectCenteredNoPeek(phoneBack12, 2);

    await cue.getByRole("button", { name: "Previous layer" }).tap();
    await settle(phone);
    const phoneBack01 = await measureBandsStep(phone);
    expect(phoneBack01.cueText).toBe("Layers 0–1 · 3 more");
    expect(await cue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(phoneBack01, 2);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);

    // 4. Narrow 320x568 phone (single-column viewport): every layer L0..L4 stays centered with zero peeking in both directions.
    const narrow = await open(NARROW_PHONE, "phone-320-layer-step");
    const narrowCue = narrow.getByRole("group", { name: "Graph layers" });
    const narrowL0 = await measureBandsStep(narrow);
    expect(narrowL0.cueText).toBe("Layer 0 · 4 more");
    expectCenteredNoPeek(narrowL0, 1);

    for (const [expected, minPills] of [
      ["Layer 1 · 3 more", 2],
      ["Layer 2 · 2 more", 3],
      ["Layer 3 · 1 more", 6],
      ["Layer 4", 5],
    ] as const) {
      await narrowCue.getByRole("button", { name: "Next layer" }).tap();
      await settle(narrow);
      const step = await measureBandsStep(narrow);
      expect(step.cueText).toBe(expected);
      expectCenteredNoPeek(step, 1);
      // Every node in Layers 1–4 sits cleanly inside [cueBottom, canvasH - 48] rather than off-screen or behind the zoom bar.
      const clearPills = step.pills.filter((p) => p.minY >= (step.cueBottom ?? 46) && p.maxY <= step.canvasH - 48);
      expect(clearPills.length).toBeGreaterThanOrEqual(minPills);
    }
    expect(await narrowCue.getByRole("button", { name: "Next layer" }).isDisabled()).toBe(true);

    for (const [expected, minPills] of [
      ["Layer 3 · 1 more", 6],
      ["Layer 2 · 2 more", 3],
      ["Layer 1 · 3 more", 2],
      ["Layer 0 · 4 more", 5],
    ] as const) {
      await narrowCue.getByRole("button", { name: "Previous layer" }).tap();
      await settle(narrow);
      const step = await measureBandsStep(narrow);
      expect(step.cueText).toBe(expected);
      expectCenteredNoPeek(step, 1);
      const clearPills = step.pills.filter((p) => p.minY >= (step.cueBottom ?? 46) && p.maxY <= step.canvasH - 48);
      expect(clearPills.length).toBeGreaterThanOrEqual(minPills);
    }
    expect(await narrowCue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);
    expect(await checkPage(narrow, CORNERS)).toEqual([]);
    expect(await axeDefects(narrow)).toEqual([]);
    await close(narrow);
  }, SLOW);

  // admits: integration: live Chromium desktop/laptop Canvas 2D boundary-step framing, AskPanel Services lens stepping, and watch/checkPage/axe verification exist only in a real browser.
  test("laptop 1024x768 and desktop 1280x840 boundary layer steps fill the viewport symmetrically without single-column edge crowding or mid-column peeking", async () => {
    // 1. Laptop 1024x768 (canvasW = 704px): L0–2 <-> L2–4 and Services -> Previous layer -> L0–2.
    const laptop = await open(LAPTOP, "laptop-1024-layer-step");
    const laptopCue = laptop.getByRole("group", { name: "Graph layers" });
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });

    const lapInit = await measureBandsStep(laptop);
    expect(lapInit.cueText).toBe("Layers 0–2 · 2 more");
    expectCenteredNoPeek(lapInit, 3);

    await laptopCue.getByRole("button", { name: "Next layer" }).click();
    await settle(laptop);
    const lapRight = await measureBandsStep(laptop);
    expect(lapRight.cueText).toBe("Layers 2–4");
    expect(await laptopCue.getByRole("button", { name: "Next layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(lapRight, 3);

    await laptopCue.getByRole("button", { name: "Previous layer" }).click();
    await settle(laptop);
    const lapLeft = await measureBandsStep(laptop);
    expect(lapLeft.cueText).toBe("Layers 0–2 · 2 more");
    expect(await laptopCue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(lapLeft, 3);

    await laptopAsk.getByRole("button", { name: /^Services/ }).first().click();
    await settle(laptop);
    await laptopCue.getByRole("button", { name: "Previous layer" }).click();
    await settle(laptop);
    const lapServicesBack = await measureBandsStep(laptop);
    expect(lapServicesBack.cueText).toBe("Layers 0–2 · 2 more");
    expectCenteredNoPeek(lapServicesBack, 3);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // 2. Desktop 1280x840 (canvasW = 960px): L0–3 <-> L1–4 and Services -> Previous layer -> L0–3.
    const desktop = await open(DESKTOP, "desktop-1280-layer-step");
    const desktopCue = desktop.getByRole("group", { name: "Graph layers" });
    const desktopAsk = desktop.getByRole("complementary", { name: "Ask the graph" });

    const deskInit = await measureBandsStep(desktop);
    expect(deskInit.cueText).toBe("Layers 0–3 · 1 more");
    expectCenteredNoPeek(deskInit, 4);

    await desktopCue.getByRole("button", { name: "Next layer" }).click();
    await settle(desktop);
    const deskRight = await measureBandsStep(desktop);
    expect(deskRight.cueText).toBe("Layers 1–4");
    expect(await desktopCue.getByRole("button", { name: "Next layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(deskRight, 4);

    await desktopCue.getByRole("button", { name: "Previous layer" }).click();
    await settle(desktop);
    const deskLeft = await measureBandsStep(desktop);
    expect(deskLeft.cueText).toBe("Layers 0–3 · 1 more");
    expect(await desktopCue.getByRole("button", { name: "Previous layer" }).isDisabled()).toBe(true);
    expectCenteredNoPeek(deskLeft, 4);

    await desktopAsk.getByRole("button", { name: /^Services/ }).first().click();
    await settle(desktop);
    await desktopCue.getByRole("button", { name: "Previous layer" }).click();
    await settle(desktop);
    const deskServicesBack = await measureBandsStep(desktop);
    expect(deskServicesBack.cueText).toBe("Layers 0–3 · 1 more");
    expectCenteredNoPeek(deskServicesBack, 4);
    expect(await checkPage(desktop, CORNERS)).toEqual([]);
    expect(await axeDefects(desktop)).toEqual([]);
    await close(desktop);
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab Bands column eyebrow top clearance without an active
 * FocusBanner (`topInset === 0`): verifies that auto-framing adjacent-layer seams and node targets on
 * laptop (`1024x768`), short desktop (`1280x720`), standard desktop (`1280x840`), and wide docked
 * (`1600x900`) viewports never slices `LAYER N` eyebrow headings across `y = 0` or hides them behind
 * the standalone top-right `LayerCue`, while keeping both seam endpoints clear of the floating
 * Inspector and passing `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all four skins.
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
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const SHORT_DESKTOP = { viewport: { width: 1280, height: 720 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const WIDE = { viewport: { width: 1600, height: 900 } } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof LAPTOP | typeof SHORT_DESKTOP | typeof DESKTOP | typeof WIDE;

type Rect = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type PaintedTextBox = Rect & {
  readonly text: string;
  readonly alpha: number;
};

type EyebrowProbeHost = {
  resetEyebrowProbe?: () => void;
  readEyebrowProbe?: () => readonly PaintedTextBox[];
};

type EyebrowMetrics = {
  readonly canvas: { readonly width: number; readonly height: number };
  readonly clearRight: number;
  readonly zoom: number;
  readonly bannerVisible: boolean;
  readonly cue: Rect | null;
  readonly visibleHeadings: readonly PaintedTextBox[];
  readonly clippedHeadings: readonly string[];
  readonly cueOverlappingHeadings: readonly string[];
  readonly minVisibleHeadingTop: number | null;
  readonly labels: readonly PaintedTextBox[];
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installEyebrowProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let calls: PaintedTextBox[] = [];
    const host = window as unknown as EyebrowProbeHost;
    host.resetEyebrowProbe = () => {
      calls = [];
    };
    host.readEyebrowProbe = () => [...calls];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) {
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
        calls.push({
          text: String(text),
          left,
          right: left + w,
          top,
          bottom: top + h,
          alpha: Number(this.globalAlpha.toFixed(3)),
        });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let frame = 0; frame < 10; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function open(viewport: ViewportSpec, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await installEyebrowProbe(page);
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

async function measureEyebrows(page: Page): Promise<EyebrowMetrics> {
  await page.evaluate(() => {
    (window as unknown as EyebrowProbeHost).resetEyebrowProbe?.();
    document.documentElement.classList.toggle("bands-eyebrow-probe-tick");
  });
  await settle(page);
  return page.evaluate((): EyebrowMetrics => {
    const canvasEl = document.querySelector<HTMLElement>(".graph-lab-canvas");
    if (!canvasEl) throw new Error("missing .graph-lab-canvas");
    const cr = canvasEl.getBoundingClientRect();
    const toRel = (r: DOMRect): Rect => ({
      left: r.left - cr.left,
      right: r.right - cr.left,
      top: r.top - cr.top,
      bottom: r.bottom - cr.top,
    });
    const inspEl = document.querySelector<HTMLElement>("aside[aria-label='Inspector']");
    const ir = inspEl ? inspEl.getBoundingClientRect() : null;
    const clearRight = ir && ir.width > 0 && ir.left < cr.right ? Math.round(ir.left - cr.left) : Math.round(cr.width);
    const bannerEl = document.querySelector<HTMLElement>("[data-slot='focus-banner']");
    const br = bannerEl ? bannerEl.getBoundingClientRect() : null;
    const bannerVisible = Boolean(br && br.width > 0 && br.height > 0);
    const cueEl = document.querySelector<HTMLElement>("[role=group][aria-label='Graph layers']");
    const lr = cueEl ? cueEl.getBoundingClientRect() : null;
    const cue = lr && lr.width > 0 && lr.height > 0 ? toRel(lr) : null;
    const zoomRaw = document.querySelector("button[aria-label='Zoom out'] + span")?.textContent?.trim() ?? "0";
    const labels = (window as unknown as EyebrowProbeHost).readEyebrowProbe?.() ?? [];
    const visibleHeadings = labels.filter(
      (t) => /^(LAYER|ROOT|DEPENDS|DEPENDED|L\d)\b/i.test(t.text) && t.right > 0 && t.left < clearRight && t.bottom > -4,
    );
    const clippedHeadings = visibleHeadings.filter((h) => h.top < 12).map((h) => h.text);
    const cueOverlappingHeadings = cue
      ? visibleHeadings
          .filter((h) => h.left < cue.right && h.right > cue.left && h.top < cue.bottom && h.bottom > cue.top)
          .map((h) => h.text)
      : [];
    const minVisibleHeadingTop = visibleHeadings.length > 0 ? Math.min(...visibleHeadings.map((h) => h.top)) : null;
    return {
      canvas: { width: cr.width, height: cr.height },
      clearRight,
      zoom: Number.parseInt(zoomRaw, 10),
      bannerVisible,
      cue,
      visibleHeadings,
      clippedHeadings,
      cueOverlappingHeadings,
      minVisibleHeadingTop,
      labels,
    };
  });
}

function assertEyebrowsAndEndpointsClean(
  m: EyebrowMetrics,
  endpoints: readonly string[],
  expectedHeadings: readonly string[],
): void {
  expect(m.bannerVisible).toBe(false);
  expect(m.visibleHeadings.length).toBeGreaterThanOrEqual(expectedHeadings.length);
  for (const h of expectedHeadings) {
    expect(m.visibleHeadings.map((x) => x.text)).toContain(h);
  }
  expect(m.clippedHeadings).toEqual([]);
  expect(m.cueOverlappingHeadings).toEqual([]);
  expect(m.minVisibleHeadingTop).not.toBeNull();
  expect(m.minVisibleHeadingTop!).toBeGreaterThanOrEqual(12);
  if (m.cue) {
    expect(m.minVisibleHeadingTop! - m.cue.bottom).toBeGreaterThanOrEqual(12);
  }
  for (const name of endpoints) {
    const label = m.labels.find((l) => l.text === name);
    expect(label, `expected endpoint label '${name}' painted on canvas`).toBeDefined();
    expect(label!.left).toBeGreaterThanOrEqual(20);
    expect(label!.right + 14).toBeLessThanOrEqual(m.clearRight);
    expect(label!.top).toBeGreaterThanOrEqual(24);
    expect(label!.bottom).toBeLessThanOrEqual(m.canvas.height - 24);
    expect(label!.alpha).toBe(1);
  }
}

describe.skipIf(browser === undefined)("GraphLab Bands eyebrow top clearance without FocusBanner in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium Canvas 2D fillText screen transforms for LAYER column eyebrow headings, real LayerCue and floating Inspector DOM bounding rects at 1024x768, 1280x720, 1280x840, and 1600x900, React seam selection framing, watch/checkPage, and axeDefects across all four skins exist only in a real browser.
  test("laptop (1024x768), short desktop (1280x720), desktop (1280x840), and wide (1600x900) Bands seam framing keeps visible LAYER eyebrow headings strictly below y=0 and LayerCue while keeping endpoints clear of Inspector", async () => {
    for (const [label, viewport] of [
      ["laptop", LAPTOP],
      ["short-desktop", SHORT_DESKTOP],
      ["desktop", DESKTOP],
      ["wide", WIDE],
    ] as const) {
      const page = await open(viewport, true);
      const ask = page.getByRole("complementary", { name: "Ask the graph" });
      const inspector = page.getByRole("complementary", { name: "Inspector" });

      // Navigate Custody -> WEBHOOK_HMAC_KEY -> webhook-ingest so FocusBanner clears (topInset === 0).
      await ask.getByRole("button", { name: "Custody", exact: true }).click();
      await settle(page);
      await ask.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "WEBHOOK_HMAC_KEY" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);

      // Wide docked 1600x900 single-node focus previously collided LAYER 2 · 3 with top-right LayerCue.
      if (label === "wide") {
        const nodeMetrics = await measureEyebrows(page);
        assertEyebrowsAndEndpointsClean(nodeMetrics, ["webhook-ingest"], ["LAYER 1 · 2", "LAYER 2 · 3"]);
        expect(nodeMetrics.zoom).toBe(125);
      }

      // 1. Out reads seam: webhook-ingest -> queue/events (LAYER 1 · 2 and LAYER 2 · 3).
      await inspector.getByRole("button", { name: /queue\/events/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-ing-queue" }).waitFor({ state: "visible" });
      await settle(page);
      const outReads = await measureEyebrows(page);
      assertEyebrowsAndEndpointsClean(outReads, ["webhook-ingest", "queue/events"], ["LAYER 1 · 2", "LAYER 2 · 3"]);
      if (label === "laptop") expect(outReads.zoom).toBeGreaterThanOrEqual(100);

      // Check all four skins (light + dark where supported) on the primary 1024x768 laptop seam state.
      if (label === "laptop") {
        for (const skin of SKIN_NAMES) {
          const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
          for (const theme of themes) {
            await wear(page, skin, theme);
            const themed = await measureEyebrows(page);
            expect({ skin, theme, clipped: themed.clippedHeadings, overlap: themed.cueOverlappingHeadings }).toEqual({
              skin,
              theme,
              clipped: [],
              overlap: [],
            });
            expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
            expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
          }
        }
        await wear(page, "sibylline", "light");
      }

      // 2. Out calls seam: webhook-ingest -> auth-broker (LAYER 2 · 3 previously buried behind LayerCue).
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: /auth-broker/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-ing-auth" }).waitFor({ state: "visible" });
      await settle(page);
      const outCalls = await measureEyebrows(page);
      assertEyebrowsAndEndpointsClean(outCalls, ["webhook-ingest", "auth-broker"], ["LAYER 1 · 2", "LAYER 2 · 3"]);

      // 3. In calls seam: billing-hook -> webhook-ingest (LAYER 1 · 2 previously collided with LayerCue).
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: /billing-hook/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-bill-ing" }).waitFor({ state: "visible" });
      await settle(page);
      const inCalls = await measureEyebrows(page);
      assertEyebrowsAndEndpointsClean(inCalls, ["billing-hook", "webhook-ingest"], ["LAYER 0 · 14", "LAYER 1 · 2"]);

      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);
      await close(page);
    }
  }, SLOW);
});

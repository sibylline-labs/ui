/**
 * Disjoint browser regression suite for GraphLab seam selection framing and selected-edge highlight:
 * verifies selecting Out and In seams from Node Inspector keeps both endpoints visible clear of the
 * floating desktop Inspector at `1280x840` and `1024x768`, renders a continuous accent halo, bold
 * foreground stroke, and edge-type fallback chip (`reads`) without dimming unrelated sibling labels,
 * refits cleanly on mobile (`375x812`) Inspector close, and passes `watch`, `checkPage`, and
 * `axe-core` WCAG 2.2 AA across all four skins.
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
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type PaintedLabel = {
  readonly text: string;
  readonly sx: number;
  readonly sy: number;
  readonly right: number;
  readonly alpha: number;
};

type PaintedStroke = {
  readonly style: string;
  readonly lineWidth: number;
  readonly alpha: number;
  readonly dash: readonly number[];
};

type SeamCanvasProbe = {
  readonly lowAlphaFills: number;
  readonly labels: readonly PaintedLabel[];
  readonly strokes: readonly PaintedStroke[];
};

type SeamProbeHost = {
  resetSeamFramingProbe?: () => void;
  readSeamFramingProbe?: () => SeamCanvasProbe;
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
    const origFill = CanvasRenderingContext2D.prototype.fill;
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    const origStroke = CanvasRenderingContext2D.prototype.stroke;
    let fillAlphas: number[] = [];
    let labels: PaintedLabel[] = [];
    let strokes: PaintedStroke[] = [];
    const host = window as unknown as SeamProbeHost;
    host.resetSeamFramingProbe = () => {
      fillAlphas = [];
      labels = [];
      strokes = [];
    };
    host.readSeamFramingProbe = () => ({
      lowAlphaFills: fillAlphas.filter((a) => a > 0.01 && a < 0.35).length,
      labels: [...labels],
      strokes: [...strokes],
    });
    CanvasRenderingContext2D.prototype.fill = function (...args: unknown[]) {
      if (this.canvas.clientWidth > 220) {
        const alpha = Number(this.globalAlpha.toFixed(3));
        if (alpha > 0.01) fillAlphas.push(alpha);
      }
      return Reflect.apply(origFill, this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const sx = (m.a * Number(x) + m.c * Number(y) + m.e) / dpr;
        const sy = (m.b * Number(x) + m.d * Number(y) + m.f) / dpr;
        const tw = this.measureText(String(text)).width * (m.a / dpr);
        labels.push({
          text: String(text),
          sx: Math.round(sx),
          sy: Math.round(sy),
          right: Math.round(sx + tw),
          alpha: Number(this.globalAlpha.toFixed(3)),
        });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
    CanvasRenderingContext2D.prototype.stroke = function (...args: unknown[]) {
      if (this.canvas.clientWidth > 220) {
        strokes.push({
          style: String(this.strokeStyle),
          lineWidth: Number(this.lineWidth.toFixed(2)),
          alpha: Number(this.globalAlpha.toFixed(3)),
          dash: this.getLineDash(),
        });
      }
      return Reflect.apply(origStroke, this, args);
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

async function open(viewport: typeof DESKTOP | typeof LAPTOP | typeof PHONE, track = true): Promise<Page> {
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

async function repaintAndReadProbe(page: Page): Promise<SeamCanvasProbe> {
  await page.evaluate(() => (window as unknown as SeamProbeHost).resetSeamFramingProbe?.());
  await page.evaluate(() => {
    const html = document.documentElement;
    html.setAttribute("data-seam-probe", String(Date.now()));
    html.removeAttribute("data-seam-probe");
    html.classList.toggle("graph-lab-seam-probe-repaint");
  });
  await settle(page);
  return page.evaluate(
    () =>
      (window as unknown as SeamProbeHost).readSeamFramingProbe?.() ?? {
        lowAlphaFills: -1,
        labels: [],
        strokes: [],
      },
  );
}

async function clearRegionRight(page: Page): Promise<number> {
  const canvasBox = await page.locator("canvas").first().boundingBox();
  const inspectorBox = await page.getByRole("complementary", { name: "Inspector" }).boundingBox();
  if (!canvasBox || !inspectorBox) throw new Error("missing canvas or inspector bounding box");
  return Math.round(inspectorBox.x - canvasBox.x);
}

function assertEndpointsClear(
  probe: SeamCanvasProbe,
  names: readonly string[],
  clearRight: number,
  canvasHeight: number,
): void {
  for (const name of names) {
    const match = probe.labels.find((l) => l.text === name);
    expect(match, `expected endpoint label '${name}' to be painted on canvas`).toBeDefined();
    expect(match!.sx).toBeGreaterThanOrEqual(20);
    expect(match!.right + 14).toBeLessThanOrEqual(clearRight);
    expect(match!.sy).toBeGreaterThanOrEqual(24);
    expect(match!.sy).toBeLessThanOrEqual(canvasHeight - 24);
    expect(match!.alpha).toBe(1);
  }
}

describe.skipIf(browser === undefined)("GraphLab seam selection framing and highlight in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium layout geometry, floating Inspector clearance across 1280x840 and 1024x768, Canvas 2D transformed endpoint coordinates, halo/stroke/chip paint, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop (1280x840) and laptop (1024x768) Node Inspector Out and In seam selection frames both endpoints clear of floating Inspector with distinct selected-edge highlight across all skins", async () => {
    for (const [label, viewport] of [
      ["desktop", DESKTOP],
      ["laptop", LAPTOP],
    ] as const) {
      const page = await open(viewport, true);
      const ask = page.getByRole("complementary", { name: "Ask the graph" });
      const inspector = page.getByRole("complementary", { name: "Inspector" });

      // Reproduce the exact zoom-125% Layer 1 node inspection flow: Custody -> WEBHOOK_HMAC_KEY -> webhook-ingest.
      await ask.getByRole("button", { name: "Custody", exact: true }).click();
      await settle(page);
      await ask.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "WEBHOOK_HMAC_KEY" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);

      const canvasBox = await page.locator("canvas").first().boundingBox();
      if (!canvasBox) throw new Error(`missing canvas box on ${label}`);
      const clearRight = await clearRegionRight(page);

      // 1. Out reads seam: webhook-ingest -> queue/events (e-ing-queue).
      await inspector.getByRole("button", { name: /queue\/events/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-ing-queue" }).waitFor({ state: "visible" });
      await settle(page);

      const outProbe = await repaintAndReadProbe(page);
      assertEndpointsClear(outProbe, ["webhook-ingest", "queue/events"], clearRight, canvasBox.height);

      // Selected reads edge paints continuous accent halo (>= 9px solid), bold dashed foreground stroke (>= 2.4px), and midpoint "reads" chip.
      const haloStrokes = outProbe.strokes.filter((s) => s.lineWidth >= 9 && s.dash.length === 0 && s.alpha > 0.15 && s.alpha < 0.5);
      expect(haloStrokes.length).toBeGreaterThanOrEqual(1);
      const boldReadsStrokes = outProbe.strokes.filter((s) => s.lineWidth >= 2.4 && s.dash.length === 2 && s.alpha === 1);
      expect(boldReadsStrokes.length).toBeGreaterThanOrEqual(1);
      expect(boldReadsStrokes[0]!.dash[0]).toBeGreaterThan(3);

      const readsChip = outProbe.labels.find((l) => l.text === "reads");
      expect(readsChip).toBeDefined();
      expect(readsChip!.alpha).toBe(1);
      expect(readsChip!.sx).toBeGreaterThanOrEqual(20);
      expect(readsChip!.right).toBeLessThanOrEqual(clearRight);

      // Selecting a seam from Node Inspector keeps sibling labels un-dimmed and produces zero low-alpha fills.
      expect(outProbe.lowAlphaFills).toBe(0);
      expect(outProbe.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);

      if (label === "desktop") {
        // Verify all four skins (light + dark where supported) render cleanly with zero page-check or axe defects.
        for (const skin of SKIN_NAMES) {
          const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
          for (const theme of themes) {
            await wear(page, skin, theme);
            expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
            expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
          }
        }
        await wear(page, "sibylline", "light");
      } else {
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);
      }

      // 2. Return to webhook-ingest -> Out calls seam: webhook-ingest -> auth-broker (e-ing-auth, service-binding).
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: /auth-broker/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-ing-auth" }).waitFor({ state: "visible" });
      await settle(page);

      const callsProbe = await repaintAndReadProbe(page);
      assertEndpointsClear(callsProbe, ["webhook-ingest", "auth-broker"], clearRight, canvasBox.height);
      expect(callsProbe.labels.find((l) => l.text === "service-binding")).toBeDefined();

      // 3. Return to webhook-ingest -> In calls seam: billing-hook -> webhook-ingest (e-bill-ing, Layer 0 -> Layer 1).
      await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
      await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
      await settle(page);
      await inspector.getByRole("button", { name: /billing-hook/ }).first().click();
      await inspector.getByRole("button", { name: "Copy seam id: e-bill-ing" }).waitFor({ state: "visible" });
      await settle(page);

      const inProbe = await repaintAndReadProbe(page);
      assertEndpointsClear(inProbe, ["billing-hook", "webhook-ingest"], clearRight, canvasBox.height);
      expect(inProbe.labels.find((l) => l.text === "https")).toBeDefined();
      expect(inProbe.lowAlphaFills).toBe(0);

      // 4. Switching layout to Rings while a seam is selected keeps both endpoints clear of floating desktop Inspector.
      if (label === "desktop") {
        await page.getByRole("radio", { name: "Rings" }).click();
        await settle(page);
        const ringsProbe = await repaintAndReadProbe(page);
        assertEndpointsClear(ringsProbe, ["billing-hook", "webhook-ingest"], clearRight, canvasBox.height);
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);
        await page.getByRole("radio", { name: "Bands" }).click();
        await settle(page);
      }

      await close(page);
    }
  }, SLOW);

  // admits: integration: mobile 375x812 touch Inspector seam navigation, suppressed focus replay on Inspector close, and watch/checkPage/axeDefects exist only in a mobile browser.
  test("mobile (375x812) Node Inspector seam selection and Inspector close refits cleanly with readable zoom and zero dimmed labels", async () => {
    const page = await open(PHONE, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(page);

    await ask.getByRole("button", { name: "Custody", exact: true }).tap();
    await settle(page);
    await ask.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).first().tap();
    await inspector.getByRole("heading", { level: 2, name: "WEBHOOK_HMAC_KEY" }).waitFor({ state: "visible" });
    await settle(page);

    await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().tap();
    await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
    await settle(page);

    await inspector.getByRole("button", { name: /queue\/events/ }).first().tap();
    await inspector.getByRole("button", { name: "Copy seam id: e-ing-queue" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    const zoomAfterClose = Number.parseInt(await page.locator("button[aria-label='Zoom out'] + span").innerText(), 10);
    expect(zoomAfterClose).toBeGreaterThanOrEqual(55);
    const afterClose = await repaintAndReadProbe(page);
    expect(afterClose.lowAlphaFills).toBe(0);
    expect(afterClose.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);
});

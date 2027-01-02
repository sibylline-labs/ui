/**
 * Disjoint browser regression suite for GraphLab `hoverEdge` lifecycle and dimmed-node legibility:
 * verifies hovering/clicking seams in Inspector `SeamList` and closing Inspector leaves zero residual
 * canvas highlight, and that dimmed non-focused pills remain legible on light and dark registers across
 * all four skins in Bands and Rings views.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type PaintedLabel = { readonly text: string; readonly alpha: number };
type CanvasProbeSummary = {
  readonly lowAlphaFills: number;
  readonly dimmedFills: number;
  readonly minFillAlpha: number | null;
  readonly labels: readonly PaintedLabel[];
};
type CanvasProbeHost = {
  resetGraphLabProbe?: () => void;
  readGraphLabProbe?: () => CanvasProbeSummary;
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
    let fillAlphas: number[] = [];
    let labels: PaintedLabel[] = [];
    const host = window as unknown as CanvasProbeHost;
    host.resetGraphLabProbe = () => {
      fillAlphas = [];
      labels = [];
    };
    host.readGraphLabProbe = () => ({
      lowAlphaFills: fillAlphas.filter((a) => a > 0.01 && a < 0.35).length,
      dimmedFills: fillAlphas.filter((a) => a > 0.01 && a < 0.99).length,
      minFillAlpha: fillAlphas.length > 0 ? Math.min(...fillAlphas) : null,
      labels: [...labels],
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
        labels.push({ text: String(text), alpha: Number(this.globalAlpha.toFixed(3)) });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
}

async function open(viewport: typeof DESKTOP | typeof PHONE, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await installCanvasProbe(page);
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator("canvas").first().waitFor({ state: "visible" });
  await settle(page);
  return page;
}

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 8; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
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

async function repaintAndReadProbe(page: Page): Promise<CanvasProbeSummary> {
  await page.evaluate(() => (window as unknown as CanvasProbeHost).resetGraphLabProbe?.());
  // Trigger a clean repaint on the live canvas via a harmless attribute/class touch observed by useCanvasPalette.
  await page.evaluate(() => {
    const html = document.documentElement;
    html.setAttribute("data-probe-tick", String(Date.now()));
    html.removeAttribute("data-probe-tick");
    html.classList.toggle("graph-lab-probe-repaint");
  });
  await settle(page);
  return page.evaluate(
    () =>
      (window as unknown as CanvasProbeHost).readGraphLabProbe?.() ?? {
        lowAlphaFills: -1,
        dimmedFills: -1,
        minFillAlpha: null,
        labels: [],
      },
  );
}

/** Opens Node Inspector for a drawn node that has at least one visible seam in `SeamList`, without pinning an Ask row. */
async function openNodeWithSeamViaCanvas(page: Page): Promise<void> {
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const drawnSeams = inspector.locator("button[title='Inspect this seam']");
  const box = await page.locator("canvas").first().boundingBox();
  if (!box) throw new Error("missing canvas bounding box");
  for (let fx = 0.35; fx <= 0.9; fx += 0.05) {
    for (let fy = 0.25; fy <= 0.72; fy += 0.06) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await settle(page);
      if ((await inspector.isVisible()) && (await drawnSeams.count()) > 0) return;
    }
  }
  throw new Error("could not click a node with drawn seams on canvas to open Inspector");
}

describe.skipIf(browser === undefined)("GraphLab hoverEdge clearing and dimmed legibility in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM mouseenter/click/unmount ordering on Inspector SeamList, React scoped state resets, and Canvas 2D paint alpha exist only in a real browser.
  test("clicking a seam in Inspector and closing Inspector leaves zero residual canvas highlight or dimmed nodes", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Capture full-canvas clean label baseline (fit full bounds so every node is inside the viewport).
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const initProbe = await repaintAndReadProbe(page);
    expect(initProbe.lowAlphaFills).toBe(0);
    const initNodeLabels = new Set(initProbe.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha === 1).map((l) => l.text));
    expect(initNodeLabels.size).toBeGreaterThanOrEqual(25);

    // Path 1: Ask row -> hover seam -> click seam -> press Escape (clears focus + closes Inspector).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const firstSeam = inspector.locator("button[title='Inspect this seam']").first();
    await firstSeam.hover();
    await settle(page);
    await firstSeam.click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);

    const afterEscape = await repaintAndReadProbe(page);
    expect(afterEscape.lowAlphaFills).toBe(0);
    const escapeLitLabels = afterEscape.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha === 1);
    const escapeDimLabels = afterEscape.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1);
    expect(escapeDimLabels).toEqual([]);
    expect(escapeLitLabels.length).toBeGreaterThanOrEqual(25);

    // Path 2: Canvas node click (no Ask row pinned) -> hover seam (verifies live hover dims cleanly with labels!) -> click seam -> Close button (X).
    await openNodeWithSeamViaCanvas(page);
    await settle(page);
    const seamBtn = inspector.locator("button[title='Inspect this seam']").first();
    await seamBtn.waitFor({ state: "visible" });
    await seamBtn.hover();
    await settle(page);
    const duringHover = await repaintAndReadProbe(page);
    expect(duringHover.lowAlphaFills).toBe(0);
    const hoverDimLabels = duringHover.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1);
    expect(hoverDimLabels.length).toBeGreaterThan(0);
    for (const label of hoverDimLabels) {
      expect(label.alpha).toBeGreaterThanOrEqual(0.56);
    }

    await seamBtn.click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    // SeamInspectorView is open and no Ask row is pinned, so hoverEdge must already be cleared.
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);

    const afterButtonClose = await repaintAndReadProbe(page);
    expect(afterButtonClose.lowAlphaFills).toBe(0);
    expect(afterButtonClose.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);
    expect(afterButtonClose.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha === 1).length).toBeGreaterThanOrEqual(25);

    // Path 3: Hover seam -> close Inspector directly via Close button (X) without clicking seam.
    await openNodeWithSeamViaCanvas(page);
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").first().hover();
    await settle(page);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const afterDirectClose = await repaintAndReadProbe(page);
    expect(afterDirectClose.lowAlphaFills).toBe(0);
    expect(afterDirectClose.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);

    // Path 4: Hover seam -> switch Ask lens (scope change clears hoverEdge).
    await openNodeWithSeamViaCanvas(page);
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").first().hover();
    await settle(page);
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const afterLensSwitch = await repaintAndReadProbe(page);
    expect(afterLensSwitch.lowAlphaFills).toBe(0);
    expect(afterLensSwitch.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: dimmed Canvas 2D label emission, alpha floors, and visual skin/register polarity across light and dark modes in Bands and Rings exist only in a real browser.
  test("dimmed non-focused nodes retain legible labels on light and dark registers across all four skins in Bands and Rings", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Pin audit-sink/ingest so 4 nodes are focused and 26 sibling nodes are dimmed context.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);

    for (const skin of SKIN_NAMES) {
      for (const theme of ["light", "dark"] as const) {
        await wear(page, skin, theme);

        // Bands layout: dimmed cards paint above 0.44 fill floor and emit legible labels at >= 0.56 alpha.
        await page.getByRole("radio", { name: "Bands" }).click();
        await page.getByRole("button", { name: "Fit the graph (F)" }).click();
        await settle(page);
        const bands = await repaintAndReadProbe(page);
        expect({ skin, theme, layout: "bands", lowAlphaFills: bands.lowAlphaFills }).toEqual({
          skin,
          theme,
          layout: "bands",
          lowAlphaFills: 0,
        });
        const bandsDimmed = bands.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1);
        const bandsLit = bands.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha === 1);
        expect(bandsLit.length).toBeGreaterThanOrEqual(4);
        expect(bandsDimmed.length).toBeGreaterThanOrEqual(20);
        for (const label of bandsDimmed) {
          expect(label.alpha).toBeGreaterThanOrEqual(0.56);
        }

        // Rings layout: dimmed dots and radial labels remain present and above alpha floors.
        await page.getByRole("radio", { name: "Rings" }).click();
        await settle(page);
        const rings = await repaintAndReadProbe(page);
        expect({ skin, theme, layout: "rings", lowAlphaFills: rings.lowAlphaFills }).toEqual({
          skin,
          theme,
          layout: "rings",
          lowAlphaFills: 0,
        });
        const ringsDimmed = rings.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1);
        const ringsLit = rings.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha === 1);
        expect(ringsLit.length).toBeGreaterThanOrEqual(4);
        expect(ringsDimmed.length).toBeGreaterThanOrEqual(10);
        for (const label of ringsDimmed) {
          expect(label.alpha).toBeGreaterThanOrEqual(0.56);
        }
      }
    }

    await wear(page, "sibylline", "light");
    await page.getByRole("radio", { name: "Bands" }).click();
    await page.getByRole("button", { name: "Clear focus (Esc)" }).click();
    await settle(page);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: mobile touch Inspector open/seam-inspect/close journey and dimmed canvas state exist only in a mobile browser viewport.
  test("mobile GraphLab seam inspection and Inspector close leave a clean canvas", async () => {
    const page = await open(PHONE, true);
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Closing Inspector without navigating away preserves readable mobile focus framing until cleared.
    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await page.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    const zoomAfterPinnedClose = Number.parseInt(await page.locator("button[aria-label='Zoom out'] + span").innerText(), 10);
    expect(zoomAfterPinnedClose).toBeGreaterThanOrEqual(55);

    await page.getByRole("button", { name: "Clear focus (Esc)" }).click();
    await settle(page);
    const zoomAfterClear = Number.parseInt(await page.locator("button[aria-label='Zoom out'] + span").innerText(), 10);
    expect(zoomAfterClear).toBeGreaterThanOrEqual(55);

    // Navigating to a seam inside Inspector clears the stale Ask focus pin immediately, so closing Inspector leaves a clean canvas.
    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await page.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    const zoomAfterSeamClose = Number.parseInt(await page.locator("button[aria-label='Zoom out'] + span").innerText(), 10);
    expect(zoomAfterSeamClose).toBeGreaterThanOrEqual(55);
    expect(await page.getByRole("button", { name: "Clear focus (Esc)" }).count()).toBe(0);

    const afterClear = await repaintAndReadProbe(page);
    expect(afterClear.lowAlphaFills).toBe(0);
    expect(afterClear.labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1)).toEqual([]);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);
});

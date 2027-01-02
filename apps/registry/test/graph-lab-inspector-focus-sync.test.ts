/**
 * Disjoint browser regression suite for GraphLab Inspector navigation focus synchronization:
 * verifies navigating via Inspector links (`SeamList`, `CustodyReadsSection`, `EndpointChip`)
 * or direct canvas node selection clears any stale pinned Ask-row `FocusBanner` and canvas
 * subgraph dimming across desktop floating, wide docked, and phone full-screen viewports,
 * while closing Inspector without navigating away preserves an active Ask-row pin.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import type { Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const WIDE = { viewport: { width: 1600, height: 760 } } as const;
const PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof DESKTOP | typeof WIDE | typeof PHONE;

type PaintedLabel = { readonly text: string; readonly alpha: number };
type CanvasProbeHost = {
  resetFocusSyncProbe?: () => void;
  readFocusSyncProbe?: () => readonly PaintedLabel[];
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
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let labels: PaintedLabel[] = [];
    const host = window as unknown as CanvasProbeHost;
    host.resetFocusSyncProbe = () => {
      labels = [];
    };
    host.readFocusSyncProbe = () => [...labels];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) {
        labels.push({ text: String(text), alpha: Number(this.globalAlpha.toFixed(3)) });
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

async function readFocusBannerLabel(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    if (!clearBtn) return null;
    const banner = clearBtn.closest<HTMLElement>("div.pointer-events-auto");
    return banner?.querySelector<HTMLElement>("span.truncate")?.textContent?.trim() ?? null;
  });
}

async function readDimmedNodeLabels(page: Page): Promise<readonly PaintedLabel[]> {
  await page.evaluate(() => (window as unknown as CanvasProbeHost).resetFocusSyncProbe?.());
  await page.evaluate(() => {
    const html = document.documentElement;
    html.setAttribute("data-focus-sync-probe", String(Date.now()));
    html.removeAttribute("data-focus-sync-probe");
    html.classList.toggle("graph-lab-focus-sync-repaint");
  });
  await settle(page);
  const labels = await page.evaluate(() => (window as unknown as CanvasProbeHost).readFocusSyncProbe?.() ?? []);
  return labels.filter((l) => !l.text.startsWith("LAYER ") && l.alpha < 1);
}

async function clickDifferentCanvasNode(page: Page, forbiddenHeading: string): Promise<string> {
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const canvas = page.locator("canvas").first();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("missing canvas bounding box");
  for (let fx = 0.25; fx <= 0.85; fx += 0.04) {
    for (let fy = 0.24; fy <= 0.76; fy += 0.05) {
      const px = box.x + box.width * fx;
      const py = box.y + box.height * fy;
      await page.mouse.move(px, py);
      await settle(page);
      const cls = (await canvas.getAttribute("class")) ?? "";
      if (!cls.includes("cursor-pointer")) continue;
      const hoveredNode = await page.evaluate(() => {
        const tip = document.querySelector<HTMLElement>(".graph-lab-canvas .pointer-events-none.z-20");
        if (!tip || !tip.textContent?.includes("Double-click to walk")) return null;
        return tip.querySelector<HTMLElement>(".font-medium")?.textContent?.trim() ?? null;
      });
      if (hoveredNode && hoveredNode !== forbiddenHeading) {
        await page.mouse.click(px, py);
        await inspector.waitFor({ state: "visible" });
        await page.mouse.move(4, 4);
        await settle(page);
        return hoveredNode;
      }
    }
  }
  throw new Error(`could not select a canvas node distinct from ${forbiddenHeading}`);
}

describe.skipIf(browser === undefined)("GraphLab Inspector navigation focus sync in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium React state sync across AskPanel, FocusBanner, Inspector, SeamInspectorView, Canvas 2D dimmed alpha paint, watch/checkPage, and axeDefects exists only in a real browser.
  test("desktop Inspector navigation via SeamList, CustodyReadsSection, EndpointChip, and canvas selection clears stale Ask focus banner and canvas dimming while onClose preserves active pin", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Overview -> audit-sink/ingest pins FocusBanner & dims non-focused canvas nodes.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("audit-sink/ingest");
    expect((await readDimmedNodeLabels(page)).length).toBeGreaterThan(0);

    // Clicking a seam in Inspector SeamList clears the stale audit-sink/ingest focus pill & canvas dimming.
    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBeNull();
    expect(await ask.locator("button.ring-1").count()).toBe(0);
    expect(await readDimmedNodeLabels(page)).toEqual([]);

    // Re-clicking audit-sink/ingest in Ask cleanly re-pins it rather than toggling off.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.getByRole("heading", { name: "audit-sink/ingest" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("audit-sink/ingest");

    // 2. Trust lens -> auth-broker -> checkout-api -> CustodyReadsSection link to JWT_SIGNING_PRIVATE_KEY.
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^auth-broker → checkout-api/ }).first().click();
    await inspector.getByRole("button", { name: "Copy seam id: e-auth-checkout" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("auth-broker → checkout-api");
    expect((await readDimmedNodeLabels(page)).length).toBeGreaterThan(0);

    await inspector.getByRole("button", { name: /JWT_SIGNING_PRIVATE_KEY/ }).first().click();
    await inspector.getByRole("heading", { name: "JWT_SIGNING_PRIVATE_KEY" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBeNull();
    expect(await ask.locator("button.ring-1").count()).toBe(0);
    expect(await readDimmedNodeLabels(page)).toEqual([]);

    // 3. Trust lens -> auth-broker -> checkout-api -> EndpointChip link to auth-broker.
    await ask.getByRole("button", { name: /^auth-broker → checkout-api/ }).first().click();
    await inspector.getByRole("button", { name: "Copy seam id: e-auth-checkout" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("auth-broker → checkout-api");

    await inspector.getByRole("button", { name: "auth-broker", exact: true }).first().click();
    await inspector.getByRole("heading", { name: "auth-broker" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBeNull();
    expect(await ask.locator("button.ring-1").count()).toBe(0);
    expect(await readDimmedNodeLabels(page)).toEqual([]);

    // 4. Closing Inspector without navigating away preserves active Ask pin; selecting another canvas node clears it.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.getByRole("heading", { name: "audit-sink/ingest" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("audit-sink/ingest");

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    expect(await readFocusBannerLabel(page)).toBe("audit-sink/ingest");

    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const canvasPicked = await clickDifferentCanvasNode(page, "audit-sink/ingest");
    expect(canvasPicked).not.toBe("audit-sink/ingest");
    expect(await readFocusBannerLabel(page)).toBeNull();
    expect(await readDimmedNodeLabels(page)).toEqual([]);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: responsive 2xl static docked and max-lg full-screen Inspector layouts plus touch/mobile focus lifecycle and Canvas 2D paint alpha exist only in a real browser.
  test("wide docked and phone full-screen Inspector navigation clears stale Ask focus banner and leaves a clean canvas", async () => {
    // Wide docked (1600x760).
    const wide = await open(WIDE, true);
    const wideAsk = wide.getByRole("complementary", { name: "Ask the graph" });
    const wideInspector = wide.getByRole("complementary", { name: "Inspector" });

    await wideAsk.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await wideInspector.waitFor({ state: "visible" });
    await settle(wide);
    expect(await readFocusBannerLabel(wide)).toBe("audit-sink/ingest");

    await wideInspector.locator("button[title='Inspect this seam']").first().click();
    await wideInspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(wide);
    expect(await readFocusBannerLabel(wide)).toBeNull();
    expect(await readDimmedNodeLabels(wide)).toEqual([]);

    await wideInspector.getByRole("button", { name: "catalog-api", exact: true }).first().click();
    await wideInspector.getByRole("heading", { name: "catalog-api" }).waitFor({ state: "visible" });
    await settle(wide);
    expect(await readFocusBannerLabel(wide)).toBeNull();
    expect(await readDimmedNodeLabels(wide)).toEqual([]);

    expect(await checkPage(wide, CORNERS)).toEqual([]);
    expect(await axeDefects(wide)).toEqual([]);
    await close(wide);

    // Phone full-screen (375x667).
    const phone = await open(PHONE, true);
    const phoneAsk = phone.getByRole("complementary", { name: "Ask the graph" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });

    await phone.getByRole("button", { name: /^Ask/ }).click();
    await settle(phone);
    await phoneAsk.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(phone);
    await phoneAsk.getByRole("button", { name: /^auth-broker → checkout-api/ }).first().click();
    await phoneInspector.getByRole("button", { name: "Copy seam id: e-auth-checkout" }).waitFor({ state: "visible" });
    await settle(phone);

    await phoneInspector.getByRole("button", { name: /JWT_SIGNING_PRIVATE_KEY/ }).first().click();
    await phoneInspector.getByRole("heading", { name: "JWT_SIGNING_PRIVATE_KEY" }).waitFor({ state: "visible" });
    await settle(phone);

    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await phoneInspector.waitFor({ state: "hidden" });
    await settle(phone);
    expect(await readFocusBannerLabel(phone)).toBeNull();
    expect(await readDimmedNodeLabels(phone)).toEqual([]);

    const phoneZoom = Number.parseInt(await phone.locator("button[aria-label='Zoom out'] + span").innerText(), 10);
    expect(phoneZoom).toBeGreaterThanOrEqual(55);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);
  }, SLOW);
});

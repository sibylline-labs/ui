/**
 * Disjoint browser regression suite for GraphLab Inspector scroll reset:
 * verifies `<aside aria-label="Inspector">` resets `scrollTop` to `0` when switching between
 * scrolled nodes and seams across desktop floating, wide docked, and phone full-screen layouts,
 * while preserving scroll offset during in-place interactions on the same inspected target.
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

type InspectorMetrics = {
  readonly badge: string;
  readonly heading: string;
  readonly copyId: string;
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly maxScroll: number;
};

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

async function readInspectorScroll(page: Page): Promise<InspectorMetrics> {
  const metrics = await page.evaluate((): InspectorMetrics | null => {
    const aside = document.querySelector<HTMLElement>('aside[aria-label="Inspector"]');
    if (!aside) return null;
    return {
      badge: aside.querySelector("div.sticky span")?.textContent?.trim() ?? "",
      heading: aside.querySelector("h2")?.textContent?.trim() ?? "",
      copyId: aside.querySelector<HTMLButtonElement>('button[aria-label^="Copy "]')?.getAttribute("aria-label") ?? "",
      scrollTop: aside.scrollTop,
      scrollHeight: aside.scrollHeight,
      clientHeight: aside.clientHeight,
      maxScroll: Math.max(0, aside.scrollHeight - aside.clientHeight),
    };
  });
  if (!metrics) throw new Error("Inspector aside is not mounted");
  return metrics;
}

async function scrollInspectorToBottom(page: Page): Promise<InspectorMetrics> {
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await settle(page);
  const metrics = await readInspectorScroll(page);
  expect(metrics.maxScroll).toBeGreaterThan(0);
  expect(metrics.scrollTop).toBeGreaterThan(0);
  return metrics;
}

describe.skipIf(browser === undefined)("GraphLab Inspector scroll reset in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM scrollTop retention on persistent overflow-y-auto aside across keyed child remounts, layout overflow math, watch/checkPage, and axeDefects exist only in a real browser.
  test("desktop Inspector resets scrollTop to 0 when switching node->seam, seam->seam, seam->node, and node->node while preserving scroll on same-target interactions", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Node -> Seam: scroll audit-sink/ingest to bottom, then open a drawn seam.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    await scrollInspectorToBottom(page);

    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    const seamFromNode = await readInspectorScroll(page);
    expect(seamFromNode.badge).toBe("Seam");
    expect(seamFromNode.maxScroll).toBeGreaterThan(0);
    expect(seamFromNode.scrollTop).toBe(0);

    // 2. Seam -> Seam: switch via Trust lens from scrolled e-auth-catalog to e-auth-checkout.
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^auth-broker → catalog-api/ }).first().click();
    await inspector.getByRole("button", { name: "Copy seam id: e-auth-catalog" }).waitFor({ state: "visible" });
    await settle(page);
    await scrollInspectorToBottom(page);

    await ask.getByRole("button", { name: /^auth-broker → checkout-api/ }).first().click();
    await inspector.getByRole("button", { name: "Copy seam id: e-auth-checkout" }).waitFor({ state: "visible" });
    await settle(page);
    const seamFromSeam = await readInspectorScroll(page);
    expect(seamFromSeam.badge).toBe("Seam");
    expect(seamFromSeam.copyId).toBe("Copy seam id: e-auth-checkout");
    expect(seamFromSeam.maxScroll).toBeGreaterThan(0);
    expect(seamFromSeam.scrollTop).toBe(0);

    // 3. Seam -> Node: scroll e-auth-checkout to bottom, then click bottom custody read row.
    await scrollInspectorToBottom(page);
    await inspector.getByRole("button", { name: /JWT_SIGNING_PRIVATE_KEY/ }).first().click();
    await inspector.getByRole("heading", { name: "JWT_SIGNING_PRIVATE_KEY" }).waitFor({ state: "visible" });
    await settle(page);
    const nodeFromSeam = await readInspectorScroll(page);
    expect(nodeFromSeam.badge).toBe("Node");
    expect(nodeFromSeam.heading).toBe("JWT_SIGNING_PRIVATE_KEY");
    expect(nodeFromSeam.maxScroll).toBeGreaterThan(0);
    expect(nodeFromSeam.scrollTop).toBe(0);

    // 4. Same-target interaction: toggling the agent-prompt checkbox while scrolled must not jump back to 0.
    await inspector.evaluate((el) => {
      el.scrollTop = 100;
    });
    await settle(page);
    const beforeSameTarget = await readInspectorScroll(page);
    expect(beforeSameTarget.scrollTop).toBeGreaterThan(0);
    const includeNeighbors = inspector.getByRole("checkbox", { name: "Include 1-degree connections" });
    await includeNeighbors.click();
    await settle(page);
    const afterSameTarget = await readInspectorScroll(page);
    expect(afterSameTarget.heading).toBe("JWT_SIGNING_PRIVATE_KEY");
    expect(afterSameTarget.scrollTop).toBeGreaterThan(0);

    // 5. Node -> Node: scroll JWT_SIGNING_PRIVATE_KEY to bottom, then switch to audit-sink/ingest via Ask panel.
    await scrollInspectorToBottom(page);
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.getByRole("heading", { name: "audit-sink/ingest" }).waitFor({ state: "visible" });
    await settle(page);
    const nodeFromNode = await readInspectorScroll(page);
    expect(nodeFromNode.badge).toBe("Node");
    expect(nodeFromNode.heading).toBe("audit-sink/ingest");
    expect(nodeFromNode.maxScroll).toBeGreaterThan(0);
    expect(nodeFromNode.scrollTop).toBe(0);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: responsive 2xl static docked and max-lg full-screen overflow-y-auto layout modes and touch/click target switches exist only in a real browser.
  test("wide docked and phone full-screen Inspector viewports reset scrollTop to 0 across node and seam transitions", async () => {
    // Wide 2xl docked panel (1600x760).
    const wide = await open(WIDE, true);
    const wideAsk = wide.getByRole("complementary", { name: "Ask the graph" });
    const wideInspector = wide.getByRole("complementary", { name: "Inspector" });

    await wideAsk.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await wideInspector.waitFor({ state: "visible" });
    await settle(wide);
    await scrollInspectorToBottom(wide);

    await wideInspector.locator("button[title='Inspect this seam']").first().click();
    await wideInspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(wide);
    const wideSeam = await readInspectorScroll(wide);
    expect(wideSeam.badge).toBe("Seam");
    expect(wideSeam.maxScroll).toBeGreaterThan(0);
    expect(wideSeam.scrollTop).toBe(0);

    await wideAsk.getByRole("button", { name: /^auth-broker/ }).first().click();
    await wideInspector.getByRole("heading", { name: "auth-broker" }).waitFor({ state: "visible" });
    await settle(wide);
    await scrollInspectorToBottom(wide);

    await wideAsk.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await wideInspector.getByRole("heading", { name: "audit-sink/ingest" }).waitFor({ state: "visible" });
    await settle(wide);
    const wideNode = await readInspectorScroll(wide);
    expect(wideNode.badge).toBe("Node");
    expect(wideNode.maxScroll).toBeGreaterThan(0);
    expect(wideNode.scrollTop).toBe(0);

    expect(await checkPage(wide, CORNERS)).toEqual([]);
    expect(await axeDefects(wide)).toEqual([]);
    await close(wide);

    // Phone full-screen overlay (375x667).
    const phone = await open(PHONE, true);
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });

    await phone.getByRole("button", { name: /^Ask/ }).click();
    await settle(phone);
    await phone.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^auth-broker/ }).first().click();
    await phoneInspector.waitFor({ state: "visible" });
    await settle(phone);
    await scrollInspectorToBottom(phone);

    await phoneInspector.locator("button[title='Inspect this seam']").first().click();
    await phoneInspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(phone);
    const phoneSeam = await readInspectorScroll(phone);
    expect(phoneSeam.badge).toBe("Seam");
    expect(phoneSeam.maxScroll).toBeGreaterThan(0);
    expect(phoneSeam.scrollTop).toBe(0);

    await scrollInspectorToBottom(phone);
    await phoneInspector.getByRole("button", { name: /JWT_SIGNING_PRIVATE_KEY/ }).first().click();
    await phoneInspector.getByRole("heading", { name: "JWT_SIGNING_PRIVATE_KEY" }).waitFor({ state: "visible" });
    await settle(phone);
    const phoneNode = await readInspectorScroll(phone);
    expect(phoneNode.badge).toBe("Node");
    expect(phoneNode.heading).toBe("JWT_SIGNING_PRIVATE_KEY");
    expect(phoneNode.maxScroll).toBeGreaterThan(0);
    expect(phoneNode.scrollTop).toBe(0);

    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await phoneInspector.waitFor({ state: "hidden" });
    await settle(phone);

    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);
  }, SLOW);
});

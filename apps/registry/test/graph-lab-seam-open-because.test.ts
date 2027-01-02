/**
 * Disjoint browser regression suite for Seam Inspector `OpenBecauseBadge` deduplication:
 * verifies inspecting an `open-justified` seam renders the `Open by design` explanation once via
 * `OpenBecauseBadge` without a duplicated plain-text `posture.summary` paragraph above it, while
 * preserving `posture.summary` on non-`open-justified` seams, confirming sibling door `NodeView`
 * (`DoorFacts`) renders `OpenBecauseBadge` once, and standing clean under `watch`, `checkPage`,
 * and `axeDefects` WCAG 2.2 AA across all four skins (light and dark registers) on desktop and
 * phone viewports.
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
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const OPEN_REASON = "Public browser storefront ingress";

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

async function open(viewport: typeof DESKTOP | typeof PHONE, track = true): Promise<Page> {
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

type TrustSectionSnapshot = {
  readonly badgeCount: number;
  readonly openByDesignCount: number;
  readonly reasonCount: number;
  readonly summaryParagraphs: readonly string[];
  readonly openBadgeText: string | null;
};

async function readTrustPostureSection(inspector: Locator): Promise<TrustSectionSnapshot> {
  return inspector.evaluate((aside, reason) => {
    const heading = [...aside.querySelectorAll("h3")].find((el) => el.textContent?.includes("Trust posture"));
    const section = heading?.closest("section");
    const visibleText = (section as HTMLElement | null)?.innerText.replace(/\s+/g, " ").trim() ?? "";
    const summaryParagraphs = [...(section?.querySelectorAll(":scope > div > p") ?? [])].map((el) =>
      (el as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
    );
    const openBadges = [...(section?.querySelectorAll("[data-slot=open-because-badge]") ?? [])];
    const escaped = reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return {
      badgeCount: openBadges.length,
      openByDesignCount: (visibleText.match(/Open by design/g) ?? []).length,
      reasonCount: (visibleText.match(new RegExp(escaped, "g")) ?? []).length,
      summaryParagraphs,
      openBadgeText: (openBadges[0] as HTMLElement | undefined)?.innerText.replace(/\s+/g, " ").trim() ?? null,
    };
  }, OPEN_REASON);
}

describe.skipIf(browser === undefined)("GraphLab Seam Inspector OpenBecauseBadge deduplication in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium SeamInspectorView and sibling NodeView DOM rendering, TrustPostureBadge/OpenBecauseBadge layout, watch/checkPage geometry, and axeDefects WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Seam Inspector renders Open by design once via OpenBecauseBadge, preserves unanchored summary, and keeps sibling door NodeView deduplicated across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Open Trust lens and inspect the primary open-justified seam (edge-gateway/public -> edge-gateway).
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^edge-gateway\/public → edge-gateway/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const openSnapshot = await readTrustPostureSection(inspector);
    expect(openSnapshot).toEqual({
      badgeCount: 1,
      openByDesignCount: 1,
      reasonCount: 1,
      summaryParagraphs: [],
      openBadgeText: `Open by design open.because ${OPEN_REASON}`,
    });

    // TrustPostureBadge stays intact alongside OpenBecauseBadge.
    const postureTrigger = inspector.locator("[data-slot=trust-posture-badge]").getByRole("button", { name: "Open", exact: true });
    await postureTrigger.waitFor({ state: "visible" });

    // Verify layout and WCAG 2.2 AA contrast across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // Inspect the second open-justified seam (edge-gateway/public -> checkout-api) as well.
    await ask.getByRole("button", { name: /^edge-gateway\/public → checkout-api/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readTrustPostureSection(inspector)).toEqual({
      badgeCount: 1,
      openByDesignCount: 1,
      reasonCount: 1,
      summaryParagraphs: [],
      openBadgeText: `Open by design open.because ${OPEN_REASON}`,
    });

    // Click the door endpoint chip to confirm sibling NodeView (DoorFacts) also renders OpenBecauseBadge once.
    await inspector.getByRole("button", { name: "edge-gateway/public", exact: true }).click();
    await inspector.getByRole("heading", { name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(page);
    const doorSnapshot = await inspector.evaluate((aside, reason) => {
      const visibleText = (aside as HTMLElement).innerText.replace(/\s+/g, " ").trim();
      const escaped = reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return {
        badgeCount: aside.querySelectorAll("[data-slot=open-because-badge]").length,
        openByDesignCount: (visibleText.match(/Open by design/g) ?? []).length,
        reasonCount: (visibleText.match(new RegExp(escaped, "g")) ?? []).length,
      };
    }, OPEN_REASON);
    expect(doorSnapshot).toEqual({ badgeCount: 1, openByDesignCount: 1, reasonCount: 1 });

    // Inspect an alarm-unanchored seam to prove posture.summary stays visible for non-open-justified postures.
    await ask.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readTrustPostureSection(inspector)).toEqual({
      badgeCount: 0,
      openByDesignCount: 0,
      reasonCount: 0,
      summaryParagraphs: ["No trust_anchors declared and no open.because justification"],
      openBadgeText: null,
    });

    await close(page);
  }, SLOW);

  // admits: integration: mobile 375px full-screen SeamInspectorView sheet rendering, open-justified single-explanation layout, viewport containment, and watch/checkPage/axeDefects checks exist only in a mobile browser.
  test("mobile Seam Inspector sheet renders Open by design once via OpenBecauseBadge within 375px viewport and preserves unanchored summary", async () => {
    const page = await open(PHONE, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^edge-gateway\/public → edge-gateway/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readTrustPostureSection(inspector)).toEqual({
      badgeCount: 1,
      openByDesignCount: 1,
      reasonCount: 1,
      summaryParagraphs: [],
      openBadgeText: `Open by design open.because ${OPEN_REASON}`,
    });

    const openBadgeBox = await inspector.locator("[data-slot=open-because-badge]").boundingBox();
    expect(openBadgeBox).not.toBeNull();
    expect(openBadgeBox!.x).toBeGreaterThanOrEqual(0);
    expect(openBadgeBox!.x + openBadgeBox!.width).toBeLessThanOrEqual(375);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Close Inspector, reopen Ask, and inspect an alarm-unanchored seam on mobile.
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readTrustPostureSection(inspector)).toEqual({
      badgeCount: 0,
      openByDesignCount: 0,
      reasonCount: 0,
      summaryParagraphs: ["No trust_anchors declared and no open.because justification"],
      openBadgeText: null,
    });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);
});

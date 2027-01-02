/**
 * Disjoint browser regression suite for GraphLab door formatting across Ask lenses:
 * verifies Custody (`secretsLens`), Surface (`surface`), and Reach (`doorReach`) render
 * owner-qualified door labels (`owner/name`) without duplicating a leading `owner/` prefix
 * (`audit-sink/ingest`, `edge-gateway/public`, `checkout-api/orders`) while keeping bare door
 * names owner-qualified (`auth-broker/jwks`, `webhook-ingest/billing-hook`,
 * `webhook-ingest/webhook-events`), verifies Surface subtitles render unanchored doors cleanly as
 * `Unanchored` (never `Unanchored ((none))`), stay cleanly contained inside desktop (`1280x840`)
 * and phone (`375x812`) viewports, and pass `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA
 * across all four skins.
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
const DUPLICATED_PREFIX_RE = /\b([a-z0-9][a-z0-9_.-]*)\s*\/\s*\1\//i;

const EXPECTED_SURFACE_DOORS = [
  "auth-broker/jwks",
  "edge-gateway/public",
  "webhook-ingest/billing-hook",
  "webhook-ingest/webhook-events",
  "checkout-api/orders",
  "audit-sink/ingest",
] as const;

const EXPECTED_SURFACE_DETAILS: Readonly<Record<(typeof EXPECTED_SURFACE_DOORS)[number], string>> = {
  "auth-broker/jwks": "no accepted object · Unanchored · into auth-broker",
  "edge-gateway/public": "Anonymous · Open: Public browser storefront ingress · into edge-gateway, checkout-api",
  "webhook-ingest/billing-hook": "no accepted object · Unanchored · into webhook-ingest",
  "webhook-ingest/webhook-events": "no accepted object · Unanchored · into webhook-ingest",
  "checkout-api/orders": "no accepted object · no outbound calls seam",
  "audit-sink/ingest": "no accepted object · no outbound calls seam",
};

const EXPECTED_CHECKOUT_REACH_DOORS = [
  "edge-gateway/public",
  "webhook-ingest/billing-hook",
  "webhook-ingest/webhook-events",
  "auth-broker/jwks",
] as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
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

async function readAskRows(ask: Locator) {
  return ask.evaluate((aside) => {
    const list = aside.querySelector<HTMLElement>("[data-slot=ask-list]");
    const listRect = list?.getBoundingClientRect();
    return [...aside.querySelectorAll<HTMLElement>("[data-slot=ask-row]")].map((row) => {
      const titleEl = row.querySelector<HTMLElement>("[data-slot=ask-title]");
      const detailEl = row.querySelector<HTMLElement>("button > div:nth-child(2)");
      const titleRect = titleEl?.getBoundingClientRect();
      const detailRect = detailEl?.getBoundingClientRect();
      const insideList = Boolean(
        listRect &&
          titleRect &&
          titleRect.left >= listRect.left - 0.5 &&
          titleRect.right <= listRect.right + 0.5,
      );
      const detailInsideList = Boolean(
        !detailEl ||
          (listRect &&
            detailRect &&
            detailRect.left >= listRect.left - 0.5 &&
            detailRect.right <= listRect.right + 0.5),
      );
      return {
        title: titleEl?.textContent?.trim() ?? "",
        detail: detailEl?.textContent?.trim() ?? "",
        insideList,
        detailInsideList,
      };
    });
  });
}

describe.skipIf(browser === undefined)("GraphLab door owner-prefix formatting in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM rendering of Custody, Surface, and Reach Ask lens door labels, Inspector Forward reach chip parity, watch/checkPage layout geometry, and axe-core WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Custody, Surface, and Reach lenses render deduplicated owner-qualified door names across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Custody lens: LEDGER_SIGNING_KEY reach summary renders audit-sink/ingest, matching Inspector Forward reach chips.
    await ask.getByRole("button", { name: "Custody", exact: true }).click();
    await settle(page);

    const custodyRows = await readAskRows(ask);
    const ledgerRow = custodyRows.find((row) => row.title === "LEDGER_SIGNING_KEY");
    expect(ledgerRow?.detail).toBe("held by catalog-api · reaches catalog-api, audit-sink/ingest");
    for (const row of custodyRows) {
      expect(row.title).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.detail).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.insideList).toBe(true);
    }

    await ask.getByRole("button", { name: /^LEDGER_SIGNING_KEY\b/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const reachChipTexts = await inspector
      .locator("section")
      .filter({ hasText: "Forward reach" })
      .getByRole("button", { name: "audit-sink/ingest", exact: true })
      .allInnerTexts();
    expect(reachChipTexts).toEqual(["audit-sink/ingest"]);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    // 2. Surface lens: all 6 doors render compact owner/name and clean posture subtitles (no `Unanchored ((none))`) across all skins.
    await ask.getByRole("button", { name: "Surface", exact: true }).click();
    await settle(page);

    const surfaceRows = await readAskRows(ask);
    expect(surfaceRows.map((row) => row.title)).toEqual([...EXPECTED_SURFACE_DOORS]);
    for (const row of surfaceRows) {
      expect(row.title).not.toContain(" / ");
      expect(row.title).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.detail).toBe(EXPECTED_SURFACE_DETAILS[row.title as (typeof EXPECTED_SURFACE_DOORS)[number]]);
      expect(row.detail).not.toContain("((");
      expect(row.detail).not.toContain("(none)");
      expect(row.insideList).toBe(true);
      expect(row.detailInsideList).toBe(true);
    }

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 3. Reach lens: picking checkout-api renders deduplicated reaching door rows matching the path detail below them.
    await ask.locator("button[aria-expanded]").click();
    await ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: /Reach/ }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^checkout-api\b/ }).first().click();
    await settle(page);

    const reachRows = await readAskRows(ask);
    const doorRows = reachRows.filter((row) => !row.title.startsWith("Impact floor"));
    expect(doorRows.map((row) => row.title)).toEqual([...EXPECTED_CHECKOUT_REACH_DOORS]);
    for (const row of doorRows) {
      expect(row.title).not.toContain(" / ");
      expect(row.title).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.insideList).toBe(true);
    }

    // Selecting a door row in Reach aligns FocusBanner and Inspector heading with the row label.
    await ask.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await inspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).isVisible()).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch Ask drawer interaction, 375px viewport containment of Custody and Surface owner-qualified door labels, and watch/checkPage/axeDefects exist only in a mobile browser.
  test("mobile Custody and Surface lenses render deduplicated owner-qualified door names cleanly within 375px viewport", async () => {
    const page = await open(PHONE, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(page);

    // 1. Custody lens on phone.
    await ask.getByRole("button", { name: "Custody", exact: true }).tap();
    await settle(page);

    const custodyRows = await readAskRows(ask);
    const ledgerRow = custodyRows.find((row) => row.title === "LEDGER_SIGNING_KEY");
    expect(ledgerRow?.detail).toBe("held by catalog-api · reaches catalog-api, audit-sink/ingest");
    for (const row of custodyRows) {
      expect(row.title).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.detail).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.insideList).toBe(true);
    }
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 2. Surface lens on phone.
    await ask.getByRole("button", { name: "Surface", exact: true }).tap();
    await settle(page);

    const surfaceRows = await readAskRows(ask);
    expect(surfaceRows.map((row) => row.title)).toEqual([...EXPECTED_SURFACE_DOORS]);
    for (const row of surfaceRows) {
      expect(row.title).not.toContain(" / ");
      expect(row.title).not.toMatch(DUPLICATED_PREFIX_RE);
      expect(row.detail).toBe(EXPECTED_SURFACE_DETAILS[row.title as (typeof EXPECTED_SURFACE_DOORS)[number]]);
      expect(row.detail).not.toContain("((");
      expect(row.detail).not.toContain("(none)");
      expect(row.insideList).toBe(true);
      expect(row.detailInsideList).toBe(true);
    }
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Tapping a Surface door opens its mobile Inspector cleanly.
    await ask.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().tap();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await inspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).isVisible()).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    await close(page);
  }, SLOW);
});

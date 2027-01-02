/**
 * Disjoint browser regression suite for Seam Inspector door-to-owner custody read attribution:
 * verifies inspecting a `door -> owning-service` seam (`billing-hook -> webhook-ingest`,
 * `webhook-events -> webhook-ingest`, `jwks -> auth-broker`) badges owning-service custody reads
 * as `callee` rather than `both` (matching the Custody sidebar and the secret's Node Inspector),
 * while preserving cross-service `caller` / `callee` attribution on `auth-broker -> checkout-api/orders`
 * and `edge-gateway/public -> checkout-api`, and standing clean under `watch`, `checkPage`, and
 * `axeDefects` WCAG 2.2 AA across all four skins on desktop and phone viewports.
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

type CustodyRowSnapshot = {
  readonly name: string;
  readonly side: string;
};

type CustodySectionSnapshot = {
  readonly header: string | null;
  readonly rows: readonly CustodyRowSnapshot[];
};

async function readCustodyReadsSection(inspector: Locator): Promise<CustodySectionSnapshot> {
  const toggle = inspector.getByRole("button", { name: /^Reads custody & config/ });
  await toggle.waitFor({ state: "visible" });
  await toggle.scrollIntoViewIfNeeded();
  return inspector.evaluate((aside) => {
    const btn = [...aside.querySelectorAll("section > button")].find((el) => el.textContent?.includes("Reads custody & config"));
    if (!btn) return { header: null, rows: [] };
    const section = btn.closest("section");
    const rows = [...(section?.querySelectorAll("ul > li > button") ?? [])].map((el) => {
      const spans = [...el.querySelectorAll("span")].map((s) => s.textContent?.trim() ?? "");
      return {
        name: spans[0] ?? "",
        side: spans.at(-1) ?? "",
      };
    });
    return {
      header: btn.textContent?.replace(/\s+/g, " ").trim() ?? null,
      rows,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab Seam Inspector door-to-owner custody reads in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium SeamInspectorView custody badge rendering on door-to-owner and cross-service seams, Node Inspector custodian consistency, watch/checkPage geometry, and axeDefects WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Seam Inspector badges door-to-owner custody reads as callee and preserves cross-service attribution across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Confirm Custody sidebar declares single-custodian invariant for held secrets.
    await ask.getByRole("button", { name: "Custody", exact: true }).click();
    await settle(page);
    await ask.getByText("Each held secret has a single custodian").waitFor({ state: "visible" });

    // Switch to Trust lens and inspect door -> owning-service seam: billing-hook -> webhook-ingest (e-bill-ing).
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: e-bill-ing$/ }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 2 (1 secret)",
      rows: [
        { name: "WEBHOOK_HMAC_KEY", side: "callee" },
        { name: "queue/events", side: "callee" },
      ],
    });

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

    // Clicking WEBHOOK_HMAC_KEY from Seam Inspector confirms single custodian webhook-ingest in Node Inspector.
    await inspector.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).click();
    await inspector.getByRole("heading", { level: 2, name: "WEBHOOK_HMAC_KEY" }).waitFor({ state: "visible" });
    await settle(page);
    const custodians = await inspector.evaluate((aside) => {
      const label = [...aside.querySelectorAll("div")].find((el) => el.textContent?.trim() === "Custodians (reads)");
      const container = label?.parentElement;
      return [...(container?.querySelectorAll("button") ?? [])].map((b) => b.textContent?.trim() ?? "");
    });
    expect(custodians).toEqual(["webhook-ingest"]);

    // Inspect remaining door -> owning-service seams: webhook-events -> webhook-ingest and jwks -> auth-broker.
    await ask.getByRole("button", { name: /^webhook-events → webhook-ingest/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: e-ev-ing$/ }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 2 (1 secret)",
      rows: [
        { name: "WEBHOOK_HMAC_KEY", side: "callee" },
        { name: "queue/events", side: "callee" },
      ],
    });

    await ask.getByRole("button", { name: /^jwks → auth-broker/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: e-jwks-auth$/ }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 2 (1 secret)",
      rows: [
        { name: "JWT_SIGNING_PRIVATE_KEY", side: "callee" },
        { name: "APP_ORIGIN", side: "callee" },
      ],
    });

    // Cross-service svc -> door seam preserves caller reads and door-owner callee reads.
    await ask.getByRole("button", { name: /^auth-broker → checkout-api\/orders/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: e-auth-orders$/ }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 3 (1 secret)",
      rows: [
        { name: "JWT_SIGNING_PRIVATE_KEY", side: "caller" },
        { name: "APP_ORIGIN", side: "caller" },
        { name: "ledger-postgres", side: "callee" },
      ],
    });

    // Cross-service door -> svc seam preserves callee reads.
    await ask.getByRole("button", { name: /^edge-gateway\/public → checkout-api/ }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: e-pub-checkout$/ }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 1",
      rows: [{ name: "ledger-postgres", side: "callee" }],
    });

    await close(page);
  }, SLOW);

  // admits: integration: mobile 375px full-screen SeamInspectorView sheet custody badge rendering, viewport containment, and watch/checkPage/axeDefects checks exist only in a real mobile browser.
  test("mobile Seam Inspector sheet badges door-to-owner custody reads as callee within 375px viewport", async () => {
    const page = await open(PHONE, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^billing-hook → webhook-ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: e-bill-ing$/ }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readCustodyReadsSection(inspector)).toEqual({
      header: "Reads custody & config · 2 (1 secret)",
      rows: [
        { name: "WEBHOOK_HMAC_KEY", side: "callee" },
        { name: "queue/events", side: "callee" },
      ],
    });

    const hmacRowBox = await inspector.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).boundingBox();
    expect(hmacRowBox).not.toBeNull();
    expect(hmacRowBox!.x).toBeGreaterThanOrEqual(0);
    expect(hmacRowBox!.x + hmacRowBox!.width).toBeLessThanOrEqual(375);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);
});

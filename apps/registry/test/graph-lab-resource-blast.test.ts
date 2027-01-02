/**
 * Disjoint browser regression suite for GraphLab Node Inspector resource blast-radius heading
 * and reader attribution: verifies plain `res` nodes render `Resource blast radius` + `Readers (reads)`
 * above `Forward reach` without an empty chip container, trust-root `res` nodes keep
 * `Root-of-trust blast radius` with freshness/unprobed chips, isolated plain `res` nodes omit the
 * empty section, and `secret` nodes keep `Custodians (reads)` across desktop, laptop, phone, and
 * all four skins with `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA.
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
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let fixtureJs = "";
let stylesheetHref = "";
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

async function openLive(viewport: ViewportSpec, track = true): Promise<Page> {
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

async function openFixture(viewport: ViewportSpec, sel?: string, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  const base = home();
  await page.route(
    (url) => url.pathname === "/__graph-lab-resource-blast.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-resource-blast",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GraphLab resource blast fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-resource-blast.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  const query = sel ? `?sel=${encodeURIComponent(sel)}` : "";
  await page.goto(`${base}__graph-lab-resource-blast${query}`, { waitUntil: "networkidle" });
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

async function inspectViaJump(page: Page, inspector: Locator, nodeName: string): Promise<void> {
  const input = page.getByRole("combobox", { name: "Jump to node or root" });
  await input.click();
  await input.fill(nodeName);
  await page.getByRole("listbox", { name: "Jump results" }).waitFor({ state: "visible" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Enter");
  await inspector.getByRole("heading", { level: 2, name: nodeName }).waitFor({ state: "visible" });
  await settle(page);
}

async function readBlastSection(inspector: Locator) {
  return inspector.evaluate((aside) => {
    const insRect = aside.getBoundingClientRect();
    const section = [...aside.querySelectorAll("section")].find((sec) => {
      const text = sec.querySelector("h3")?.textContent?.trim() ?? "";
      return text === "Resource blast radius" || text === "Root-of-trust blast radius";
    });
    if (!section) return null;

    const sectionHeading = section.querySelector("h3")?.textContent?.trim() ?? null;
    const chipRow = section.querySelector<HTMLElement>("div.flex.flex-wrap.items-center");
    const statusChips = chipRow ? [...chipRow.children].map((el) => el.textContent?.trim() ?? "") : null;

    const subheadingEls = [...section.querySelectorAll<HTMLElement>("div.font-mono")];
    const directEl = subheadingEls.find((el) => {
      const text = el.textContent?.trim() ?? "";
      return text === "Readers (reads)" || text === "Custodians (reads)";
    });
    const directHeading = directEl?.textContent?.trim() ?? null;
    const directButtons = directEl?.parentElement
      ? [...directEl.parentElement.querySelectorAll<HTMLButtonElement>("button")].map((btn) => btn.textContent?.trim() ?? "")
      : [];

    const forwardEl = subheadingEls.find((el) => (el.textContent?.trim() ?? "").startsWith("Forward reach"));
    const forwardReach = forwardEl?.textContent?.trim() ?? null;
    const directBeforeForwardReach = Boolean(
      directEl &&
        forwardEl &&
        (directEl.compareDocumentPosition(forwardEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    );

    const frameButton = [...section.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("Frame blast radius"),
    );
    const allButtonsInsideInspector = [...section.querySelectorAll<HTMLButtonElement>("button")].every((btn) => {
      const rect = btn.getBoundingClientRect();
      return rect.left >= insRect.left - 0.5 && rect.right <= insRect.right + 0.5;
    });

    return {
      nodeHeading: aside.querySelector("h2")?.textContent?.trim() ?? null,
      sectionHeading,
      hasStatusChipRow: chipRow !== null,
      statusChips,
      directHeading,
      directButtons,
      directBeforeForwardReach,
      forwardReach,
      frameButtonLabel: frameButton?.textContent?.replace(/\s+/g, " ").trim() ?? null,
      allButtonsInsideInspector,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab resource blast-radius heading & readers attribution in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-resource-blast-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-resource-blast-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
    }
    fixtureJs = await built.outputs[0].text();

    server = await serve();
    const html = await fetch(server.home).then((reply) => reply.text());
    const match = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/);
    if (!match?.[1]) throw new Error("could not find built stylesheet link in showcase HTML");
    stylesheetHref = match[1];
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live /graph-lab Worker SSR + hydration, AnchorBlastSection heading/reader DOM order, interactive reader chip navigation, zero empty chip row spacing, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across all 4 skins and desktop/laptop/phone viewports exist only in a real browser.
  test("live /graph-lab plain resources show Resource blast radius and clickable Readers (reads) without an empty chip row while secrets keep Root-of-trust blast radius and Custodians (reads)", async () => {
    const page = await openLive(DESKTOP, true);
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Plain resource `queue/events`: Resource blast radius + Readers (reads) above Forward reach, no empty chip row.
    await inspectViaJump(page, inspector, "queue/events");
    expect(await readBlastSection(inspector)).toEqual({
      nodeHeading: "queue/events",
      sectionHeading: "Resource blast radius",
      hasStatusChipRow: false,
      statusChips: null,
      directHeading: "Readers (reads)",
      directButtons: ["webhook-ingest"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 6 services · 2 doors",
      frameButtonLabel: "Frame blast radius (8)",
      allButtonsInsideInspector: true,
    });

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ target: "queue/events", skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
          target: "queue/events",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "queue/events", skin, theme, axe: await axeDefects(page) }).toEqual({
          target: "queue/events",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(page, "sibylline", "light");

    // Clicking the reader chip in `Readers (reads)` navigates directly to `webhook-ingest`.
    await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
    await settle(page);

    // 2. Plain resource `ledger-postgres`: Resource blast radius + Readers (reads) -> `checkout-api`.
    await inspectViaJump(page, inspector, "ledger-postgres");
    expect(await readBlastSection(inspector)).toEqual({
      nodeHeading: "ledger-postgres",
      sectionHeading: "Resource blast radius",
      hasStatusChipRow: false,
      statusChips: null,
      directHeading: "Readers (reads)",
      directButtons: ["checkout-api"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 2 services · 1 door",
      frameButtonLabel: "Frame blast radius (3)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 3. Estate-held secret `WEBHOOK_HMAC_KEY`: unchanged Root-of-trust blast radius + Custodians (reads).
    await inspectViaJump(page, inspector, "WEBHOOK_HMAC_KEY");
    expect(await readBlastSection(inspector)).toEqual({
      nodeHeading: "WEBHOOK_HMAC_KEY",
      sectionHeading: "Root-of-trust blast radius",
      hasStatusChipRow: true,
      statusChips: ["Estate-held (reads)"],
      directHeading: "Custodians (reads)",
      directButtons: ["webhook-ingest"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 6 services · 2 doors",
      frameButtonLabel: "Frame blast radius (8)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);

    // 4. Laptop 1024x768 check on `queue/events`.
    const laptop = await openLive(LAPTOP, true);
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });
    await inspectViaJump(laptop, laptopInspector, "queue/events");
    expect(await readBlastSection(laptopInspector)).toEqual({
      nodeHeading: "queue/events",
      sectionHeading: "Resource blast radius",
      hasStatusChipRow: false,
      statusChips: null,
      directHeading: "Readers (reads)",
      directButtons: ["webhook-ingest"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 6 services · 2 doors",
      frameButtonLabel: "Frame blast radius (8)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // 5. Phone 375x812 check: navigate Ask -> Custody -> WEBHOOK_HMAC_KEY -> webhook-ingest -> queue/events.
    const phone = await openLive(PHONE, true);
    const phoneAsk = phone.getByRole("complementary", { name: "Ask the graph" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await phoneAsk.waitFor({ state: "visible" });
    await settle(phone);
    await phoneAsk.getByRole("button", { name: "Custody", exact: true }).tap();
    await settle(phone);
    await phoneAsk.getByRole("button", { name: /^WEBHOOK_HMAC_KEY\b/ }).first().tap();
    await phoneInspector.getByRole("heading", { level: 2, name: "WEBHOOK_HMAC_KEY" }).waitFor({ state: "visible" });
    await settle(phone);
    await phoneInspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().tap();
    await phoneInspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
    await phoneInspector.getByRole("button", { name: /queue\/events/ }).first().tap();
    await settle(phone);
    await phoneInspector.getByRole("button", { name: "queue/events", exact: true }).first().tap();
    await phoneInspector.getByRole("heading", { level: 2, name: "queue/events" }).waitFor({ state: "visible" });
    await settle(phone);

    expect(await readBlastSection(phoneInspector)).toEqual({
      nodeHeading: "queue/events",
      sectionHeading: "Resource blast radius",
      hasStatusChipRow: false,
      statusChips: null,
      directHeading: "Readers (reads)",
      directButtons: ["webhook-ingest"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 6 services · 2 doors",
      frameButtonLabel: "Frame blast radius (8)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);
  }, SLOW);

  // admits: integration: compiled Tailwind styling, multi-reader deduplication, probed/unprobed trust-root resource chips, isolated resource section omission, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across all 4 skins and mobile viewports exist only in a real browser.
  test("fixture trust-root resources keep Root-of-trust blast radius with status chips, multi-reader resources deduplicate Readers (reads), and isolated plain resources omit the section", async () => {
    // 1. Probed + observed trust-root resource with a direct reader (`srn:res:vendor/jwks`).
    const jwksPage = await openFixture(DESKTOP, "srn:res:vendor/jwks", true);
    const jwksInspector = jwksPage.getByRole("complementary", { name: "Inspector" });
    await jwksInspector.getByRole("heading", { level: 2, name: "jwks" }).waitFor({ state: "visible" });
    await settle(jwksPage);
    expect(await readBlastSection(jwksInspector)).toEqual({
      nodeHeading: "jwks",
      sectionHeading: "Root-of-trust blast radius",
      hasStatusChipRow: true,
      statusChips: ["✓ OBSERVED (5m) (jwks)"],
      directHeading: "Readers (reads)",
      directButtons: ["auth-broker"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 3 services · 0 doors",
      frameButtonLabel: "Frame blast radius (3)",
      allButtonsInsideInspector: true,
    });

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(jwksPage, skin, theme);
        expect({ target: "jwks", skin, theme, defects: await checkPage(jwksPage, CORNERS) }).toEqual({
          target: "jwks",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "jwks", skin, theme, axe: await axeDefects(jwksPage) }).toEqual({
          target: "jwks",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(jwksPage, "sibylline", "light");
    await close(jwksPage);

    // 2. Unprobed anchored trust-root resource (`srn:res:vendor/unprobed-anchor`).
    const unprobedPage = await openFixture(DESKTOP, "srn:res:vendor/unprobed-anchor", true);
    const unprobedInspector = unprobedPage.getByRole("complementary", { name: "Inspector" });
    await unprobedInspector.getByRole("heading", { level: 2, name: "unprobed-anchor" }).waitFor({ state: "visible" });
    await settle(unprobedPage);
    expect(await readBlastSection(unprobedInspector)).toEqual({
      nodeHeading: "unprobed-anchor",
      sectionHeading: "Root-of-trust blast radius",
      hasStatusChipRow: true,
      statusChips: ["Unprobed anchor"],
      directHeading: null,
      directButtons: [],
      directBeforeForwardReach: false,
      forwardReach: "Forward reach · 3 services · 0 doors",
      frameButtonLabel: "Frame blast radius (3)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(unprobedPage, CORNERS)).toEqual([]);
    expect(await axeDefects(unprobedPage)).toEqual([]);
    await close(unprobedPage);

    // 3. Multi-reader plain resource with duplicate reads edges (`srn:res:queue/shared-events`).
    const sharedPage = await openFixture(DESKTOP, "srn:res:queue/shared-events", true);
    const sharedInspector = sharedPage.getByRole("complementary", { name: "Inspector" });
    await sharedInspector.getByRole("heading", { level: 2, name: "queue/shared-events" }).waitFor({ state: "visible" });
    await settle(sharedPage);
    expect(await readBlastSection(sharedInspector)).toEqual({
      nodeHeading: "queue/shared-events",
      sectionHeading: "Resource blast radius",
      hasStatusChipRow: false,
      statusChips: null,
      directHeading: "Readers (reads)",
      directButtons: ["checkout-api", "webhook-ingest"],
      directBeforeForwardReach: true,
      forwardReach: "Forward reach · 4 services · 0 doors",
      frameButtonLabel: "Frame blast radius (4)",
      allButtonsInsideInspector: true,
    });
    expect(await checkPage(sharedPage, CORNERS)).toEqual([]);
    expect(await axeDefects(sharedPage)).toEqual([]);
    await close(sharedPage);

    // 4. Isolated plain resource (`srn:res:isolated-bucket`) omits the empty blast section completely.
    const isolatedPage = await openFixture(DESKTOP, "srn:res:isolated-bucket", true);
    const isolatedInspector = isolatedPage.getByRole("complementary", { name: "Inspector" });
    await isolatedInspector.getByRole("heading", { level: 2, name: "isolated-bucket" }).waitFor({ state: "visible" });
    await settle(isolatedPage);
    expect(await readBlastSection(isolatedInspector)).toBeNull();
    expect(await checkPage(isolatedPage, CORNERS)).toEqual([]);
    expect(await axeDefects(isolatedPage)).toEqual([]);
    await close(isolatedPage);

    // 5. Phone 375x812 check on probed trust-root `res` and multi-reader plain `res`.
    for (const [sel, nodeName, expectedHeading] of [
      ["srn:res:vendor/jwks", "jwks", "Root-of-trust blast radius"],
      ["srn:res:queue/shared-events", "queue/shared-events", "Resource blast radius"],
    ] as const) {
      const phone = await openFixture(PHONE, sel, true);
      const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
      await phoneInspector.getByRole("heading", { level: 2, name: nodeName }).waitFor({ state: "visible" });
      await settle(phone);
      const snap = await readBlastSection(phoneInspector);
      expect(snap?.sectionHeading).toBe(expectedHeading);
      expect(snap?.directHeading).toBe("Readers (reads)");
      expect(snap?.allButtonsInsideInspector).toBe(true);
      expect(await checkPage(phone, CORNERS)).toEqual([]);
      expect(await axeDefects(phone)).toEqual([]);
      await close(phone);
    }
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `anchorFreshness` status chips:
 * verifies both `AnchorBlastSection` (Node Inspector) and `TrustFormulaTree` (Seam Inspector)
 * render a single leading tone indicator from `GraphChip`, clean sentence-case labels, and
 * middle-dot separators (no redundant Unicode glyphs, ALL-CAPS words, or stacked parentheticals)
 * across all four freshness states, desktop/laptop/phone viewports, and all four skins with
 * `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA.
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

async function openFixture(viewport: ViewportSpec, sel?: string, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  const base = home();
  await page.route(
    (url) => url.pathname === "/__graph-lab-anchor-freshness.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-anchor-freshness",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GraphLab anchor freshness fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-anchor-freshness.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  const query = sel ? `?sel=${encodeURIComponent(sel)}` : "";
  await page.goto(`${base}__graph-lab-anchor-freshness${query}`, { waitUntil: "networkidle" });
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

async function readBlastChips(inspector: Locator) {
  return inspector.evaluate((aside) => {
    const insRect = aside.getBoundingClientRect();
    const section = [...aside.querySelectorAll("section")].find(
      (sec) => sec.querySelector("h3")?.textContent?.trim() === "Root-of-trust blast radius",
    );
    if (!section) return null;
    const chipRow = section.querySelector<HTMLElement>("div.flex.flex-wrap.items-center");
    if (!chipRow) return null;
    return [...chipRow.children].map((chip) => {
      const rect = chip.getBoundingClientRect();
      return {
        text: chip.textContent?.trim() ?? "",
        dotCount: chip.querySelectorAll('span[aria-hidden="true"]').length,
        insideInspector: rect.left >= insRect.left - 0.5 && rect.right <= insRect.right + 0.5,
      };
    });
  });
}

async function readFormulaRows(inspector: Locator) {
  return inspector.evaluate((aside) => {
    const insRect = aside.getBoundingClientRect();
    const rootGroup = aside.querySelector<HTMLElement>('[data-slot="trust-formula-group"]');
    if (!rootGroup) return null;
    return [...rootGroup.querySelectorAll<HTMLButtonElement>("button")].map((btn) => {
      const btnRect = btn.getBoundingClientRect();
      const labelEl = btn.querySelector<HTMLElement>("span.font-mono");
      const chipEl = [...btn.children].find((el) => el.tagName === "SPAN" && el !== labelEl);
      const labelRect = labelEl?.getBoundingClientRect();
      const chipRect = chipEl?.getBoundingClientRect();
      const overlapsLabel = Boolean(
        labelRect &&
          chipRect &&
          labelRect.right > chipRect.left + 0.5 &&
          labelRect.bottom > chipRect.top + 0.5 &&
          labelRect.top < chipRect.bottom - 0.5,
      );
      return {
        label: labelEl?.textContent?.trim() ?? "",
        chipText: chipEl?.textContent?.trim() ?? "",
        dotCount: chipEl ? chipEl.querySelectorAll('span[aria-hidden="true"]').length : 0,
        overlapsLabel,
        insideRow: Boolean(
          chipRect &&
            chipRect.left >= btnRect.left - 0.5 &&
            chipRect.right <= btnRect.right + 0.5 &&
            chipRect.right <= insRect.right + 0.5,
        ),
      };
    });
  });
}

function assertCleanFreshnessCopy(text: string): void {
  expect(text).not.toMatch(/[✓◷⚠]/);
  expect(text).not.toMatch(/\b(OBSERVED|STALE|FAILED|UNOBSERVED)\b/);
  expect(text).not.toContain("(");
}

describe.skipIf(browser === undefined)("GraphLab anchorFreshness status chips in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-anchor-freshness-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-anchor-freshness-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: compiled Tailwind styling, single GraphChip leading tone dot rendering, sentence-case middle-dot labels across all four AnchorBlastSection states, viewport containment, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across all four skins exist only in a real browser.
  test("AnchorBlastSection renders single-indicator sentence-case freshness chips across all four states, skins, and viewports", async () => {
    const cases = [
      {
        sel: "srn:res:vendor/jwks",
        heading: "jwks",
        expected: [
          { text: "Observed · 5m · jwks", dotCount: 1, insideInspector: true },
          { text: "prod", dotCount: 0, insideInspector: true },
        ],
        checkAllSkins: true,
      },
      {
        sel: "srn:res:vendor/oidc-certs",
        heading: "oidc-certs",
        expected: [{ text: "Stale · >1h · oidc", dotCount: 1, insideInspector: true }],
        checkAllSkins: true,
      },
      {
        sel: "srn:res:vendor/webhook-cert",
        heading: "webhook-cert",
        expected: [{ text: "Failed · tls-cert", dotCount: 1, insideInspector: true }],
        checkAllSkins: false,
      },
      {
        sel: "srn:res:vendor/partner-jwks",
        heading: "partner-jwks",
        expected: [{ text: "Unobserved · jwks", dotCount: 1, insideInspector: true }],
        checkAllSkins: false,
      },
    ] as const;

    for (const item of cases) {
      const page = await openFixture(DESKTOP, item.sel, true);
      const inspector = page.getByRole("complementary", { name: "Inspector" });
      await inspector.getByRole("heading", { level: 2, name: item.heading }).waitFor({ state: "visible" });
      await settle(page);

      const chips = await readBlastChips(inspector);
      expect(chips).toEqual([...item.expected]);
      assertCleanFreshnessCopy(chips?.[0]?.text ?? "");

      if (item.checkAllSkins) {
        for (const skin of SKIN_NAMES) {
          const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
          for (const theme of themes) {
            await wear(page, skin, theme);
            expect({ target: item.heading, skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
              target: item.heading,
              skin,
              theme,
              defects: [],
            });
            expect({ target: item.heading, skin, theme, axe: await axeDefects(page) }).toEqual({
              target: item.heading,
              skin,
              theme,
              axe: [],
            });
          }
        }
        await wear(page, "sibylline", "light");
      } else {
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);
      }
      await close(page);
    }

    // Laptop 1024x768 check on probed observed resource.
    const laptop = await openFixture(LAPTOP, "srn:res:vendor/jwks", true);
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });
    await laptopInspector.getByRole("heading", { level: 2, name: "jwks" }).waitFor({ state: "visible" });
    await settle(laptop);
    expect(await readBlastChips(laptopInspector)).toEqual([
      { text: "Observed · 5m · jwks", dotCount: 1, insideInspector: true },
      { text: "prod", dotCount: 0, insideInspector: true },
    ]);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // Phone 375x812 check on observed and stale resources.
    for (const [sel, heading, expectedChip] of [
      ["srn:res:vendor/jwks", "jwks", "Observed · 5m · jwks"],
      ["srn:res:vendor/oidc-certs", "oidc-certs", "Stale · >1h · oidc"],
    ] as const) {
      const phone = await openFixture(PHONE, sel, true);
      const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
      await phoneInspector.getByRole("heading", { level: 2, name: heading }).waitFor({ state: "visible" });
      await settle(phone);
      const chips = await readBlastChips(phoneInspector);
      expect(chips?.[0]).toEqual({ text: expectedChip, dotCount: 1, insideInspector: true });
      assertCleanFreshnessCopy(chips?.[0]?.text ?? "");
      expect(await checkPage(phone, CORNERS)).toEqual([]);
      expect(await axeDefects(phone)).toEqual([]);
      await close(phone);
    }
  }, SLOW);

  // admits: integration: compiled Tailwind styling, nested allOf/anyOf TrustFormulaTree row alignment without label/chip overlap, single leading tone dot per row, click-through navigation to Node Inspector, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across all four skins and desktop/laptop/phone viewports exist only in a real browser.
  test("TrustFormulaTree renders single-indicator sentence-case freshness chips across all four states without overflow or overlap", async () => {
    const expectedRows = [
      { label: "vendor/jwks", chipText: "Observed · 5m · prod", dotCount: 1, overlapsLabel: false, insideRow: true },
      { label: "vendor/oidc-certs", chipText: "Stale · >1h", dotCount: 1, overlapsLabel: false, insideRow: true },
      { label: "vendor/webhook-cert", chipText: "Failed", dotCount: 1, overlapsLabel: false, insideRow: true },
      { label: "vendor/partner-jwks", chipText: "Unobserved", dotCount: 1, overlapsLabel: false, insideRow: true },
    ];

    const page = await openFixture(DESKTOP, "e-gw-auth", true);
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const rows = await readFormulaRows(inspector);
    expect(rows).toEqual(expectedRows);
    for (const row of rows ?? []) assertCleanFreshnessCopy(row.chipText);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ target: "e-gw-auth", skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
          target: "e-gw-auth",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "e-gw-auth", skin, theme, axe: await axeDefects(page) }).toEqual({
          target: "e-gw-auth",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(page, "sibylline", "light");

    // Clicking the observed anchor row navigates cleanly to its Node Inspector blast-radius card.
    await inspector.getByRole("button", { name: /vendor\/jwks/ }).click();
    await inspector.getByRole("heading", { level: 2, name: "jwks" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readBlastChips(inspector)).toEqual([
      { text: "Observed · 5m · jwks", dotCount: 1, insideInspector: true },
      { text: "prod", dotCount: 0, insideInspector: true },
    ]);
    await close(page);

    // Laptop 1024x768 check on compound TrustFormulaTree seam.
    const laptop = await openFixture(LAPTOP, "e-gw-auth", true);
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });
    await laptopInspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(laptop);
    expect(await readFormulaRows(laptopInspector)).toEqual(expectedRows);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // Phone 375x812 check on compound TrustFormulaTree seam.
    const phone = await openFixture(PHONE, "e-gw-auth", true);
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
    await phoneInspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(phone);
    const phoneRows = await readFormulaRows(phoneInspector);
    expect(phoneRows).toEqual(expectedRows);
    for (const row of phoneRows ?? []) assertCleanFreshnessCopy(row.chipText);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);
  }, SLOW);
});

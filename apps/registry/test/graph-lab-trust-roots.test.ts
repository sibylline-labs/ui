/**
 * Disjoint browser regression suite for GraphLab Ask Trust lens `Trust roots` figures:
 * verifies each trust root row renders explicit singular/plural seam units (`0 seams`) rather than
 * an ambiguous `<n>s` duration suffix, stays cleanly aligned with no clipping or overlap beside
 * long secret identifiers, and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all
 * four skins on desktop and phone viewports.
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
const EXPECTED_ROOTS = ["JWT_SIGNING_PRIVATE_KEY", "LEDGER_SIGNING_KEY", "WEBHOOK_HMAC_KEY"] as const;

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

async function readTrustRootRows(ask: Locator) {
  return ask.evaluate((aside) => {
    const sections = [...aside.querySelectorAll("section")];
    const section = sections.find((sec) => sec.querySelector("h3")?.textContent?.trim().startsWith("Trust roots"));
    if (!section) return null;
    const list = aside.querySelector<HTMLElement>("[data-slot=ask-list]");
    const listRect = list?.getBoundingClientRect();
    const heading = section.querySelector("h3")?.textContent?.trim() ?? null;
    const rows = [...section.querySelectorAll("li")].map((li) => {
      const titleEl = li.querySelector<HTMLElement>("[data-slot=ask-title]");
      const figEl = li.querySelector<HTMLElement>("[data-slot=ask-figure]");
      const titleRect = titleEl?.getBoundingClientRect();
      const figRect = figEl?.getBoundingClientRect();
      const overlap = Boolean(
        titleRect &&
          figRect &&
          titleRect.right > figRect.left + 0.5 &&
          titleRect.bottom > figRect.top + 0.5 &&
          titleRect.top < figRect.bottom - 0.5,
      );
      const figInsideList = Boolean(listRect && figRect && figRect.left >= listRect.left - 0.5 && figRect.right <= listRect.right + 0.5);
      return {
        title: titleEl?.textContent?.trim() ?? null,
        figure: figEl?.textContent?.trim() ?? null,
        overlap,
        figInsideList,
      };
    });
    return { heading, rows };
  });
}

async function scrollTrustRootsIntoView(ask: Locator): Promise<void> {
  await ask.evaluate((aside) => {
    const section = [...aside.querySelectorAll("section")].find((sec) => sec.querySelector("h3")?.textContent?.trim().startsWith("Trust roots"));
    section?.scrollIntoView({ block: "center", behavior: "instant" });
  });
}

describe.skipIf(browser === undefined)("GraphLab Ask Trust lens trust roots in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM rendering of Trust roots figures beside long secret identifiers, non-overlapping flex layout, watch/checkPage geometry checks, and axe WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Trust lens displays explicit seam units on every Trust roots row across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await scrollTrustRootsIntoView(ask);
    await settle(page);

    const snapshot = await readTrustRootRows(ask);
    expect(snapshot).toEqual({
      heading: "Trust roots · 3",
      rows: EXPECTED_ROOTS.map((title) => ({
        title,
        figure: "0 seams",
        overlap: false,
        figInsideList: true,
      })),
    });
    for (const row of snapshot?.rows ?? []) {
      expect(row.figure).not.toMatch(/^\d+s$/);
    }

    // Select a trust root so its row state and blast-radius inspection are exercised and filmed cleanly.
    await ask.getByRole("button", { name: /^WEBHOOK_HMAC_KEY/ }).click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    // Verify clean layout and WCAG 2.2 AA contrast across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await scrollTrustRootsIntoView(ask);
    await settle(page);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch Ask drawer opening, scrolling to Trust roots, 375px viewport containment of explicit seam counts beside long secret names, and watch/checkPage/axe checks exist only in a mobile browser.
  test("mobile Trust lens displays explicit seam units on every Trust roots row cleanly within 375px viewport", async () => {
    const page = await open(PHONE, true);
    await page.getByRole("button", { name: /^Ask/ }).tap();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await ask.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(page);
    await scrollTrustRootsIntoView(ask);
    await settle(page);

    const snapshot = await readTrustRootRows(ask);
    expect(snapshot).toEqual({
      heading: "Trust roots · 3",
      rows: EXPECTED_ROOTS.map((title) => ({
        title,
        figure: "0 seams",
        overlap: false,
        figInsideList: true,
      })),
    });
    for (const row of snapshot?.rows ?? []) {
      expect(row.figure).not.toMatch(/^\d+s$/);
    }

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Exercise tapping a trust root on phone so both the Trust roots list and selected root state are captured.
    await ask.getByRole("button", { name: /^WEBHOOK_HMAC_KEY/ }).tap();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    await close(page);
  }, SLOW);
});

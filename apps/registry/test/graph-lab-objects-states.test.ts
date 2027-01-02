/**
 * Disjoint browser regression suite for GraphLab Ask Objects lens state-count figures:
 * verifies each object row with declared states renders explicit singular/plural state units
 * (`1 state`, `2 states`, `3 states`) instead of an abbreviated `<n> st` suffix (while omitting the
 * figure for objects without a states map), stays cleanly aligned with zero clipping or overlap
 * beside long aliased object titles, and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA
 * across all four skins on desktop and phone viewports.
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
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

const EXPECTED_ROWS = [
  { title: "audit-note", figure: null },
  { title: "session", figure: "1 state" },
  { title: "PaymentAuthorization (payment-auth)", figure: "2 states" },
  { title: "settlement", figure: "3 states" },
] as const;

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
    for (let frame = 0; frame < 8; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function openFixture(viewport: typeof DESKTOP | typeof PHONE, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.route(
    (url) => url.pathname === "/__graph-lab-objects-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-objects-fixture",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Graph Lab</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-objects-fixture.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${home()}__graph-lab-objects-fixture`, { waitUntil: "networkidle" });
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

async function chooseObjectsLens(ask: Locator, touch: boolean): Promise<void> {
  const trigger = ask.locator("button[aria-expanded]");
  if (touch) await trigger.tap();
  else await trigger.click();
  const option = ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: /Objects/ });
  if (touch) await option.tap();
  else await option.click();
}

async function readObjectRows(ask: Locator) {
  return ask.evaluate((aside) => {
    const sections = [...aside.querySelectorAll("section")];
    const section = sections.find((sec) => sec.querySelector("h3")?.textContent?.trim().startsWith("Objects & principal states"));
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
      const figInsideList =
        figEl === null
          ? true
          : Boolean(listRect && figRect && figRect.left >= listRect.left - 0.5 && figRect.right <= listRect.right + 0.5);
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

describe.skipIf(browser === undefined)("GraphLab Ask Objects lens state counts in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-objects-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-objects-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: live DOM rendering of explicit 1 state / 2 states / 3 states figures beside long aliased object titles, non-overlapping flex layout, watch/checkPage geometry checks, and axe-core WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Objects lens displays explicit singular and plural state units across all skins", async () => {
    const page = await openFixture(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await chooseObjectsLens(ask, false);
    await settle(page);

    const snapshot = await readObjectRows(ask);
    expect(snapshot).toEqual({
      heading: "Objects & principal states · 4",
      rows: EXPECTED_ROWS.map((row) => ({
        ...row,
        overlap: false,
        figInsideList: true,
      })),
    });
    for (const row of snapshot?.rows ?? []) {
      if (row.figure !== null) {
        expect(row.figure).toMatch(/^\d+ states?$/);
        expect(row.figure).not.toMatch(/^\d+\s*st$/);
      }
    }

    // Verify clean layout and WCAG 2.2 AA contrast on the Objects lens across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // Select an aliased object row so both the Objects list and selected row / Inspector view are verified and filmed cleanly.
    await ask.getByRole("button", { name: /^PaymentAuthorization/ }).click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await inspector.getByText("States · 2").isVisible()).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch Ask drawer opening, Objects lens switcher navigation, 375px viewport containment of explicit state counts beside long object names, and watch/checkPage/axe checks exist only in a mobile browser.
  test("mobile Objects lens displays explicit singular and plural state units cleanly within 375px viewport", async () => {
    const page = await openFixture(PHONE, true);
    await page.getByRole("button", { name: /^Ask/ }).tap();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await chooseObjectsLens(ask, true);
    await settle(page);

    const snapshot = await readObjectRows(ask);
    expect(snapshot).toEqual({
      heading: "Objects & principal states · 4",
      rows: EXPECTED_ROWS.map((row) => ({
        ...row,
        overlap: false,
        figInsideList: true,
      })),
    });
    for (const row of snapshot?.rows ?? []) {
      if (row.figure !== null) {
        expect(row.figure).toMatch(/^\d+ states?$/);
        expect(row.figure).not.toMatch(/^\d+\s*st$/);
      }
    }

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Exercise tapping an object row on phone so the selected state Inspector is also verified and filmed.
    await ask.getByRole("button", { name: /^PaymentAuthorization/ }).tap();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await inspector.getByText("States · 2").isVisible()).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);
});

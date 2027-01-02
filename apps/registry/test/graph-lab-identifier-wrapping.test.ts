/**
 * Disjoint browser regression suite for GraphLab underscore-delimited identifier wrapping:
 * verifies `AskPanel` Custody rows (rest, hover, selected) and `NodeView` display headings wrap
 * `JWT_SIGNING_PRIVATE_KEY`, `LEDGER_SIGNING_KEY`, `WEBHOOK_HMAC_KEY`, and longer phone-wrapping
 * secret identifiers strictly at `_` token boundaries (zero mid-word breaks, zero leading-`_`
 * continuation lines, zero 1-2 character mid-word orphans) across `1280x840`, `1024x768`, and
 * `375x812` and all four skins, while preserving short prose tokens (`trust_anchors`), exact DOM
 * text and accessible names, `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA compliance.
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
const SECRETS = ["JWT_SIGNING_PRIVATE_KEY", "LEDGER_SIGNING_KEY", "WEBHOOK_HMAC_KEY"] as const;

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

interface MeasuredLines {
  readonly text: string;
  readonly width: number;
  readonly lines: readonly string[];
}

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

async function openFixture(viewport: ViewportSpec, query = "", track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  const base = home();
  await page.route(
    (url) => url.pathname === "/__graph-lab-id-wrap.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-id-wrap",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GraphLab identifier wrapping fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-id-wrap.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${base}__graph-lab-id-wrap${query}`, { waitUntil: "networkidle" });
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

/** Measures the exact character-level visual lines painted inside `locator` using `Range.getClientRects()`. */
async function measureLines(locator: Locator): Promise<MeasuredLines> {
  return locator.evaluate((el) => {
    const lines: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let curTop: number | null = null;
    let curLine = "";
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent ?? "";
      for (let i = 0; i < text.length; i += 1) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        if (curTop === null || Math.abs(rect.top - curTop) > 2) {
          if (curLine.length > 0) lines.push(curLine);
          curTop = rect.top;
          curLine = text[i] ?? "";
        } else {
          curLine += text[i] ?? "";
        }
      }
    }
    if (curLine.length > 0) lines.push(curLine);
    return {
      text: el.textContent?.trim() ?? "",
      width: Math.round(el.getBoundingClientRect().width),
      lines,
    };
  });
}

/**
 * Asserts an underscore-delimited identifier keeps exact text content and breaks exclusively
 * after `_` token boundaries (never mid-word and never leading a continuation line with `_`).
 */
function expectTokenBoundaryLines(measured: MeasuredLines, expected: string, label: string): void {
  expect({ label, text: measured.text }).toEqual({ label, text: expected });
  expect({ label, joined: measured.lines.join("") }).toEqual({ label, joined: expected });
  for (let i = 0; i < measured.lines.length; i += 1) {
    const line = measured.lines[i] ?? "";
    if (i < measured.lines.length - 1) {
      expect({ label, line, endsWithUnderscore: line.endsWith("_") }).toEqual({
        label,
        line,
        endsWithUnderscore: true,
      });
    }
    if (i > 0) {
      expect({ label, line, startsWithUnderscore: line.startsWith("_") }).toEqual({
        label,
        line,
        startsWithUnderscore: false,
      });
    }
  }
}

describe.skipIf(browser === undefined)("GraphLab underscore identifier wrapping in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-identifier-wrapping-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-identifier-wrapping-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: rendered line breaks measured via Range.getClientRects(), Playfair Display/DM Sans/Arial glyph widths, text-balance + wbr layout, hover width shrinkage from ask-frame, accessible name preservation, watch/checkPage, and axeDefects across 1280x840, 1024x768, 375x812 and all four skins exist only in a real browser.
  test("live /graph-lab wraps underscore secret identifiers at token boundaries in AskPanel Custody rows and NodeView headings across 1280x840, 1024x768, and 375x812 and all four skins", async () => {
    // 1. Desktop (1280x840) and Laptop (1024x768): check AskPanel Custody rows (rest, hover, selected)
    // and NodeView headings across all four skins (plus dark register on desktop for non-govuk skins).
    for (const [vpName, vp] of [
      ["desktop-1280", DESKTOP],
      ["laptop-1024", LAPTOP],
    ] as const) {
      const page = await openLive(vp, true);
      const ask = page.getByRole("complementary", { name: "Ask the graph" });
      const inspector = page.getByRole("complementary", { name: "Inspector" });
      await ask.waitFor({ state: "visible" });

      // Overview Secrets detail list stays cleanly wrapped at commas (not split mid-identifier across lines).
      const overviewSecretsDetail = ask
        .locator("[data-slot=ask-row] button > div:nth-child(2)")
        .filter({ hasText: "JWT_SIGNING_PRIVATE_KEY" })
        .first();
      const detailMeasured = await measureLines(overviewSecretsDetail);
      for (const line of detailMeasured.lines) {
        expect(line).not.toMatch(/[A-Z]+_$/);
      }

      // Unstated lens keeps short prose token `trust_anchors` intact on a single line.
      await ask.locator("button[aria-expanded]").first().click();
      await ask.getByRole("button", { name: /Unstated/ }).click();
      await settle(page);
      const governMeasured = await measureLines(ask.locator("[data-slot=ask-title]").filter({ hasText: "trust_anchors" }).first());
      expect(governMeasured.lines.some((line) => line.includes("trust_anchors"))).toBe(true);

      // Switch to Custody lens and verify every secret row + NodeView heading across all skins.
      await ask.getByRole("button", { name: "Custody", exact: true }).click();
      await settle(page);

      let observedWrappedAsk = false;
      let observedWrappedHeading = false;

      for (const skin of SKIN_NAMES) {
        const themes: readonly ("light" | "dark")[] =
          vpName === "desktop-1280" && skin !== "govuk" ? ["light", "dark"] : ["light"];
        for (const theme of themes) {
          await wear(page, skin, theme);

          // Rest state (pointer parked on canvas).
          await page.mouse.move(640, 420);
          await settle(page);
          for (const name of SECRETS) {
            const title = ask.locator("[data-slot=ask-title]").filter({ hasText: name }).first();
            const rest = await measureLines(title);
            expectTokenBoundaryLines(rest, name, `${vpName}/${skin}/${theme}/ask-rest/${name}`);
            if (name === "JWT_SIGNING_PRIVATE_KEY" && rest.lines.length >= 2) observedWrappedAsk = true;
          }

          // Hover state (ask-frame opens at 28px width, shrinking ask-title to ~147px).
          for (const name of SECRETS) {
            const btn = ask.getByRole("button", { name: new RegExp(`^${name}\\b`) }).first();
            await btn.hover();
            await settle(page);
            const title = ask.locator("[data-slot=ask-title]").filter({ hasText: name }).first();
            const hovered = await measureLines(title);
            expectTokenBoundaryLines(hovered, name, `${vpName}/${skin}/${theme}/ask-hover/${name}`);
            if (hovered.lines.length >= 2) observedWrappedAsk = true;
          }

          // Select JWT_SIGNING_PRIVATE_KEY -> inspect NodeView <h2> (and verify accessible heading name).
          await ask.getByRole("button", { name: /^JWT_SIGNING_PRIVATE_KEY\b/ }).first().click();
          await inspector.waitFor({ state: "visible" });
          await settle(page);
          const jwtHeadingLoc = inspector.getByRole("heading", { level: 2, name: "JWT_SIGNING_PRIVATE_KEY" });
          await jwtHeadingLoc.waitFor({ state: "visible" });
          const jwtHeading = await measureLines(jwtHeadingLoc);
          expectTokenBoundaryLines(jwtHeading, "JWT_SIGNING_PRIVATE_KEY", `${vpName}/${skin}/${theme}/h2/JWT`);
          if (jwtHeading.lines.length >= 2) observedWrappedHeading = true;

          // Verify layout & WCAG 2.2 AA accessibility with both Custody lens and NodeView Inspector open.
          expect({ vpName, skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ vpName, skin, theme, defects: [] });
          expect({ vpName, skin, theme, axe: await axeDefects(page) }).toEqual({ vpName, skin, theme, axe: [] });

          // Close Inspector, then verify LEDGER_SIGNING_KEY heading too.
          await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
          await inspector.waitFor({ state: "hidden" });
          await settle(page);
          await ask.getByRole("button", { name: /^LEDGER_SIGNING_KEY\b/ }).first().click();
          await inspector.waitFor({ state: "visible" });
          await settle(page);
          const ledgerHeading = await measureLines(inspector.getByRole("heading", { level: 2, name: "LEDGER_SIGNING_KEY" }));
          expectTokenBoundaryLines(ledgerHeading, "LEDGER_SIGNING_KEY", `${vpName}/${skin}/${theme}/h2/LEDGER`);

          // Reset selection cleanly before next skin.
          await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
          await inspector.waitFor({ state: "hidden" });
          await page.keyboard.press("Escape");
          await settle(page);
        }
      }

      // Guard against vacuous single-line passes: both AskPanel and NodeView must genuinely wrap at token boundaries.
      expect(observedWrappedAsk).toBe(true);
      expect(observedWrappedHeading).toBe(true);

      await close(page);
    }

    // 2. Phone (375x812): verify live /graph-lab Custody overlay and NodeView Inspector across all four skins.
    const phone = await openLive(PHONE, true);
    const askPhone = phone.getByRole("complementary", { name: "Ask the graph" });
    const inspectorPhone = phone.getByRole("complementary", { name: "Inspector" });

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await askPhone.waitFor({ state: "visible" });
    await askPhone.getByRole("button", { name: "Custody", exact: true }).tap();
    await settle(phone);

    for (const skin of SKIN_NAMES) {
      await wear(phone, skin, "light");
      for (const name of SECRETS) {
        const measured = await measureLines(askPhone.locator("[data-slot=ask-title]").filter({ hasText: name }).first());
        expectTokenBoundaryLines(measured, name, `phone-375/${skin}/ask/${name}`);
      }
      expect({ skin, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, defects: [] });
      expect({ skin, axe: await axeDefects(phone) }).toEqual({ skin, axe: [] });
    }

    await wear(phone, "sibylline", "light");
    await askPhone.getByRole("button", { name: /^JWT_SIGNING_PRIVATE_KEY\b/ }).first().tap();
    await inspectorPhone.waitFor({ state: "visible" });
    await settle(phone);
    const phoneJwtHeading = await measureLines(inspectorPhone.getByRole("heading", { level: 2, name: "JWT_SIGNING_PRIVATE_KEY" }));
    expectTokenBoundaryLines(phoneJwtHeading, "JWT_SIGNING_PRIVATE_KEY", "phone-375/sibylline/h2/JWT");
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    await close(phone);
  }, SLOW);

  // admits: integration: phone-width (375x812) multi-line wrapping of extra-long underscore secret identifiers in both the AskPanel mobile overlay and full-screen NodeView heading with watch/checkPage/axeDefects requires real browser layout at 375x812.
  test("phone 375x812 fixture wraps extra-long underscore secret identifiers at token boundaries in AskPanel overlay and NodeView heading", async () => {
    const LONG_KEY = "PLATFORM_PRODUCTION_JWT_SIGNING_PRIVATE_KEY";
    const page = await openFixture(PHONE, "?ask=secrets", true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(page);

    for (const skin of SKIN_NAMES) {
      await wear(page, skin, "light");
      const askMeasured = await measureLines(ask.locator("[data-slot=ask-title]").filter({ hasText: LONG_KEY }).first());
      expect(askMeasured.lines.length).toBeGreaterThanOrEqual(2);
      expectTokenBoundaryLines(askMeasured, LONG_KEY, `phone-fixture/${skin}/ask/${LONG_KEY}`);
      expect({ skin, defects: await checkPage(page, CORNERS) }).toEqual({ skin, defects: [] });
      expect({ skin, axe: await axeDefects(page) }).toEqual({ skin, axe: [] });
    }

    // Tap the long secret row to open full-screen NodeView Inspector at 375x812 and verify multi-line heading wrapping.
    await wear(page, "sibylline", "light");
    await ask.getByRole("button", { name: new RegExp(`^${LONG_KEY}\\b`) }).first().tap();
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    for (const skin of SKIN_NAMES) {
      await wear(page, skin, "light");
      const h2Measured = await measureLines(inspector.getByRole("heading", { level: 2, name: LONG_KEY }));
      expect(h2Measured.lines.length).toBeGreaterThanOrEqual(2);
      expectTokenBoundaryLines(h2Measured, LONG_KEY, `phone-fixture/${skin}/h2/${LONG_KEY}`);
      expect({ skin, defects: await checkPage(page, CORNERS) }).toEqual({ skin, defects: [] });
      expect({ skin, axe: await axeDefects(page) }).toEqual({ skin, axe: [] });
    }

    await close(page);
  }, SLOW);
});

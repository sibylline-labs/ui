/**
 * Disjoint browser regression suite for GraphLab `<dl>` HTML5 compliance:
 * verifies `NodeFacts` (`DoorFacts` with `accepts`/`open`, `ObjectFacts` with `states`/`derivedFrom`,
 * `WireFacts` with `refusals`), `SeamInspectorView` metadata, and `ShortcutsButton` render valid
 * HTML5 `<dl>` groups with zero `axe-core` WCAG 2.2 AA (`definition-list`, `dlitem`, contrast),
 * `checkPage`, or `watch` violations across all four skins (light and dark registers) on desktop
 * and phone viewports.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof DESKTOP | typeof PHONE;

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
    (url) => url.pathname === "/__graph-lab-node-facts.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-node-facts",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GraphLab NodeFacts fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-node-facts.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  const query = sel ? `?sel=${encodeURIComponent(sel)}` : "";
  await page.goto(`${base}__graph-lab-node-facts${query}`, { waitUntil: "networkidle" });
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

/** Verifies every `<dl>` on the page strictly follows HTML5 `<dl>` content model (`div` groups containing `dt`/`dd` only, with `0px` `<dd>` margin). */
async function readDefinitionListViolations(page: Page): Promise<{ readonly dlCount: number; readonly violations: readonly string[] }> {
  return page.evaluate(() => {
    const lists = [...document.querySelectorAll("dl")];
    const violations: string[] = [];
    for (const [dlIndex, dl] of lists.entries()) {
      for (const child of dl.children) {
        const tag = child.tagName.toLowerCase();
        if (tag !== "div") {
          violations.push(`dl[${dlIndex}]: direct child <${tag}> is not <div>`);
          continue;
        }
        const innerTags = [...child.children].map((el) => el.tagName.toLowerCase());
        const hasNonDtDd = innerTags.some((t) => t !== "dt" && t !== "dd");
        const firstDd = innerTags.indexOf("dd");
        const lastDt = innerTags.lastIndexOf("dt");
        if (hasNonDtDd || lastDt === -1 || firstDd === -1 || lastDt > firstDd) {
          violations.push(`dl[${dlIndex}]: div child has invalid children [${innerTags.join(", ")}]`);
        }
        for (const dd of child.querySelectorAll(":scope > dd")) {
          const ml = getComputedStyle(dd).marginLeft;
          if (ml !== "0px") violations.push(`dl[${dlIndex}]: dd has non-zero marginLeft ${ml}`);
        }
      }
    }
    return { dlCount: lists.length, violations };
  });
}

describe.skipIf(browser === undefined)("GraphLab NodeFacts <dl> HTML5 compliance in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-node-facts-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-node-facts-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: live Worker SSR + hydration + CommandJump inspection of edge-gateway/public (open.because) and axe-core WCAG 2.2 AA definition-list checks across composed React Fragments exist only in a real browser.
  test("live /graph-lab open-by-design door passes axe definition-list, checkPage, and watch checks", async () => {
    const page = await openLive(DESKTOP, true);
    const input = page.getByRole("combobox", { name: "Jump to node or root" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await input.click();
    await input.fill("edge-gateway/public");
    await page.getByRole("listbox", { name: "Jump results" }).waitFor({ state: "visible" });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+Enter");
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("heading", { name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await inspector.locator("[data-slot=open-because-badge]").waitFor({ state: "visible" });
    await settle(page);

    const dlCheck = await readDefinitionListViolations(page);
    expect(dlCheck.dlCount).toBeGreaterThanOrEqual(1);
    expect(dlCheck.violations).toEqual([]);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: real Tailwind CSS preflight margin reset, sr-only clipping under checkPage, interactive chip navigation, watch/checkPage geometry, and axe-core WCAG 2.2 AA definition-list/dlitem/contrast across all 4 skins and viewports exist only in a real browser.
  test("Node Inspector renders valid HTML5 <dl> groups for door (accepts/open), object (states/derivedFrom), wire (refusals), seam metadata, and shortcuts across all skins on desktop and phone", async () => {
    // 1. Desktop: inspect Door (`accepts` + `open`), navigate via `Wire envelope` to Wire (`refusals`),
    // navigate via `Accepted principals` to Object (`states` + `derivedFrom`), then inspect Seam and Shortcuts.
    const page = await openFixture(DESKTOP, "srn:door:edge-gateway/checkout", true);
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Door with both `accepts` and `open.because`.
    await inspector.getByRole("heading", { name: "edge-gateway/checkout" }).waitFor({ state: "visible" });
    await inspector.locator("[data-slot=principal-chips]").waitFor({ state: "visible" });
    await inspector.locator("[data-slot=open-because-badge]").waitFor({ state: "visible" });
    await settle(page);

    expect(await readDefinitionListViolations(page)).toEqual({ dlCount: 1, violations: [] });
    expect(await inspector.locator("dl dt").allTextContents()).toEqual(
      expect.arrayContaining(["Accepted principals", "Trust posture"]),
    );

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ target: "door", skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
          target: "door",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "door", skin, theme, axe: await axeDefects(page) }).toEqual({
          target: "door",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(page, "sibylline", "light");

    // Navigate from Door's `Accepted principals` chip to Object (`states` + `derivedFrom`).
    await inspector.locator("[data-slot=principal-chips] button").first().click();
    await inspector.getByRole("heading", { name: "session" }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readDefinitionListViolations(page)).toEqual({ dlCount: 1, violations: [] });
    expect(await inspector.locator("dl dt").allTextContents()).toEqual(
      expect.arrayContaining(["States · 4", "Derived from"]),
    );

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ target: "obj", skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
          target: "obj",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "obj", skin, theme, axe: await axeDefects(page) }).toEqual({
          target: "obj",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(page, "sibylline", "light");

    // Clicking the `Derived from` button navigates cleanly to `credential`.
    await inspector.getByRole("button", { name: "credential", exact: true }).click();
    await inspector.getByRole("heading", { name: "credential" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readDefinitionListViolations(page)).toEqual({ dlCount: 1, violations: [] });
    expect(await axeDefects(page)).toEqual([]);

    // Navigate via CommandJump to Wire (`refusals`).
    const input = page.getByRole("combobox", { name: "Jump to node or root" });
    await input.click();
    await input.fill("checkout-result@1");
    await page.getByRole("listbox", { name: "Jump results" }).waitFor({ state: "visible" });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+Enter");
    await inspector.getByRole("heading", { name: "checkout-result@1" }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readDefinitionListViolations(page)).toEqual({ dlCount: 1, violations: [] });
    expect(await inspector.locator("dl dt").allTextContents()).toEqual(expect.arrayContaining(["Refusals · 2"]));

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ target: "wire", skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({
          target: "wire",
          skin,
          theme,
          defects: [],
        });
        expect({ target: "wire", skin, theme, axe: await axeDefects(page) }).toEqual({
          target: "wire",
          skin,
          theme,
          axe: [],
        });
      }
    }
    await wear(page, "sibylline", "light");

    // Also verify sibling `<dl>` surfaces: `ShortcutsButton` popover (`canvas-overlays.tsx`) and `SeamInspectorView` metadata (`seam-inspector-view.tsx`).
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await page.locator("dl dt", { hasText: "Jump to node or root" }).waitFor({ state: "visible" });
    await settle(page);
    expect(await readDefinitionListViolations(page)).toEqual({ dlCount: 1, violations: [] });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await close(page);

    // Seam Inspector `<dl>` check.
    const seamPage = await openFixture(DESKTOP, "e-checkout-call", true);
    const seamInspector = seamPage.getByRole("complementary", { name: "Inspector" });
    await seamInspector.getByRole("button", { name: "Copy seam id: e-checkout-call" }).waitFor({ state: "visible" });
    await settle(seamPage);
    expect(await readDefinitionListViolations(seamPage)).toEqual({ dlCount: 1, violations: [] });
    expect(await checkPage(seamPage, CORNERS)).toEqual([]);
    expect(await axeDefects(seamPage)).toEqual([]);
    await close(seamPage);

    // 2. Phone full-screen Inspector across door (`accepts`/`open`), object (`states`/`derivedFrom`), and wire (`refusals`).
    for (const [sel, heading] of [
      ["srn:door:edge-gateway/checkout", "edge-gateway/checkout"],
      ["srn:obj:auth-broker/session", "session"],
      ["srn:wire:edge-gateway/checkout-result@1", "checkout-result@1"],
    ] as const) {
      const phone = await openFixture(PHONE, sel, true);
      const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
      await phoneInspector.getByRole("heading", { name: heading }).waitFor({ state: "visible" });
      await settle(phone);
      expect(await readDefinitionListViolations(phone)).toEqual({ dlCount: 1, violations: [] });
      expect(await checkPage(phone, CORNERS)).toEqual([]);
      expect(await axeDefects(phone)).toEqual([]);
      await close(phone);
    }
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `AskPanel` row frame alignment:
 * verifies `[data-slot=ask-frame]` stays collapsed (`0px`) at rest to keep `[data-slot=ask-figure]`
 * flush with the panel edge, renders strictly inside the unified `[data-slot=ask-row]` hover/focus
 * fill and selected ring container without interactive nesting or focus-ring clipping, isolates
 * `row.action` (`Copy pragma fix`) from row hover disclosure, and passes `watch`, `checkPage`, and
 * `axe-core` WCAG 2.2 AA across all four skins on desktop and phone viewports.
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
const TRANSPARENT = "rgba(0, 0, 0, 0)";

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

interface RowGeometry {
  readonly row: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly bg: string;
    readonly shadow: string;
    readonly overflow: string;
  };
  readonly mainButton: {
    readonly left: number;
    readonly right: number;
    readonly width: number;
    readonly shadow: string;
  };
  readonly frameButton: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly opacity: string;
    readonly borderLeftWidth: string;
    readonly nestedInMain: boolean;
  };
  readonly figureRightGap: number | null;
}

async function measureRowByTitle(ask: Locator, titleText: string): Promise<RowGeometry> {
  const result = await ask.evaluate((panel, name) => {
    const title = [...panel.querySelectorAll("[data-slot=ask-title]")].find((el) => el.textContent?.trim() === name);
    const row = title?.closest<HTMLElement>("[data-slot=ask-row]");
    const main = title?.closest<HTMLButtonElement>("button");
    const frame = row?.querySelector<HTMLButtonElement>("[data-slot=ask-frame]");
    const figure = row?.querySelector<HTMLElement>("[data-slot=ask-figure]");
    if (!row || !main || !frame) return null;
    const panelRect = panel.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const mainRect = main.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const figRect = figure?.getBoundingClientRect();
    const rowCs = getComputedStyle(row);
    const mainCs = getComputedStyle(main);
    const frameCs = getComputedStyle(frame);
    return {
      row: {
        left: rowRect.left,
        right: rowRect.right,
        top: rowRect.top,
        bottom: rowRect.bottom,
        width: rowRect.width,
        bg: rowCs.backgroundColor,
        shadow: rowCs.boxShadow,
        overflow: rowCs.overflow,
      },
      mainButton: {
        left: mainRect.left,
        right: mainRect.right,
        width: mainRect.width,
        shadow: mainCs.boxShadow,
      },
      frameButton: {
        left: frameRect.left,
        right: frameRect.right,
        top: frameRect.top,
        bottom: frameRect.bottom,
        width: frameRect.width,
        opacity: frameCs.opacity,
        borderLeftWidth: frameCs.borderLeftWidth,
        nestedInMain: main.contains(frame),
      },
      figureRightGap: figRect ? panelRect.right - figRect.right : null,
    };
  }, titleText);
  if (!result) throw new Error(`AskPanel row not found: ${titleText}`);
  return result;
}

function expectFrameInsideRow(geo: RowGeometry, expectedRowWidth: number): void {
  expect(geo.frameButton.nestedInMain).toBe(false);
  expect(geo.row.overflow).toBe("visible");
  expect(Math.abs(geo.row.width - expectedRowWidth)).toBeLessThanOrEqual(1);
  expect(geo.frameButton.width).toBeGreaterThanOrEqual(26);
  expect(geo.frameButton.opacity).toBe("1");
  expect(geo.frameButton.borderLeftWidth).toBe("1px");
  expect(geo.frameButton.left).toBeGreaterThanOrEqual(geo.row.left - 0.5);
  expect(geo.frameButton.right).toBeLessThanOrEqual(geo.row.right + 0.5);
  expect(geo.frameButton.top).toBeGreaterThanOrEqual(geo.row.top - 0.5);
  expect(geo.frameButton.bottom).toBeLessThanOrEqual(geo.row.bottom + 0.5);
  expect(Math.abs(geo.frameButton.left - geo.mainButton.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(geo.frameButton.right - geo.row.right)).toBeLessThanOrEqual(1);
  expect(geo.mainButton.shadow).toBe("none");
}

describe.skipIf(browser === undefined)("GraphLab AskPanel row frame alignment in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: computed CSS ring containment, getBoundingClientRect bounds of ask-frame inside ask-row across rest/hover/focus/selection, Trust action-button isolation, watch/checkPage, and axeDefects across all four skins exist only in a real browser.
  test("desktop AskPanel keeps ask-frame strictly inside unified row bounds across hover, focus, selection, Trust actions, and all four skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await ask.waitFor({ state: "visible" });

    // 1. Rest state: ask-frame collapses to 0px so ask-figure stays flush with the panel edge.
    const rest = await measureRowByTitle(ask, "audit-sink/ingest");
    const restWidth = rest.row.width;
    expect(rest.frameButton.width).toBe(0);
    expect(rest.frameButton.opacity).toBe("0");
    expect(rest.frameButton.borderLeftWidth).toBe("0px");
    expect(rest.frameButton.nestedInMain).toBe(false);
    expect(rest.row.bg).toBe(TRANSPARENT);
    expect(rest.row.shadow).toBe("none");
    expect(rest.figureRightGap).not.toBeNull();
    expect(rest.figureRightGap!).toBeLessThanOrEqual(26);

    // 2. Unselected hover: hover fill lives on ask-row and spans both buttons cleanly.
    const rowButton = ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first();
    const frameButton = ask.locator("[data-slot=ask-frame][aria-label='Frame audit-sink/ingest on canvas']").first();
    await rowButton.hover();
    await settle(page);
    const hoveredMain = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(hoveredMain, restWidth);
    expect(hoveredMain.row.bg).not.toBe(TRANSPARENT);
    expect(hoveredMain.row.shadow).toBe("none");

    // Moving the pointer onto ask-frame keeps the unified row background intact.
    await frameButton.hover();
    await settle(page);
    const hoveredFrame = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(hoveredFrame, restWidth);
    expect(hoveredFrame.row.bg).toBe(hoveredMain.row.bg);

    // 3. Selected state (clicked): ring and fill wrap both main button and ask-frame at full row width.
    await rowButton.click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const selectedFocused = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(selectedFocused, restWidth);
    expect(selectedFocused.row.bg).not.toBe(TRANSPARENT);
    expect(selectedFocused.row.shadow).not.toBe("none");

    // Moving focus to Inspector (closing it via its close button keeps the row pinned) and moving pointer away keeps ask-frame docked inside the selected ring with zero width jump.
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.mouse.move(640, 420);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await settle(page);
    const selectedUnfocused = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(selectedUnfocused, restWidth);
    expect(selectedUnfocused.row.shadow).toBe(selectedFocused.row.shadow);
    expect(selectedUnfocused.row.bg).toBe(selectedFocused.row.bg);

    // Clicking ask-frame on an already-selected row keeps it selected and frames on canvas.
    await frameButton.click();
    await settle(page);
    await page.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    const afterFrameClick = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(afterFrameClick, restWidth);
    expect(afterFrameClick.row.shadow).not.toBe("none");

    // 4. Keyboard Tab from primary row button to ask-frame focuses ask-frame cleanly inside ask-row on an unselected row too.
    const nextRowButton = ask.getByRole("button", { name: /^auth-broker/ }).first();
    await nextRowButton.focus();
    await page.keyboard.press("Tab");
    await settle(page);
    const focusedSlot = await page.evaluate(() => ({
      slot: document.activeElement?.getAttribute("data-slot"),
      label: document.activeElement?.getAttribute("aria-label"),
    }));
    expect(focusedSlot).toEqual({ slot: "ask-frame", label: "Frame auth-broker on canvas" });
    const keyboardFocused = await measureRowByTitle(ask, "auth-broker");
    expectFrameInsideRow(keyboardFocused, restWidth);
    expect(keyboardFocused.row.bg).not.toBe(TRANSPARENT);

    // 5. All four skins across light and dark registers pass layout and WCAG 2.2 AA contrast with the selected row visible (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const themed = await measureRowByTitle(ask, "audit-sink/ingest");
        expectFrameInsideRow(themed, restWidth);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // Pressing Escape clears pinned focus and collapses ask-frame back to 0px at rest.
    await page.mouse.move(640, 420);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await settle(page);
    const cleared = await measureRowByTitle(ask, "audit-sink/ingest");
    expect(cleared.frameButton.width).toBe(0);
    expect(cleared.row.shadow).toBe("none");

    // 6. Trust lens rows with `row.action` ("Copy pragma fix") isolate the action button from row hover disclosure.
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    const copyButton = ask.getByRole("button", { name: "Copy pragma fix" }).first();
    await copyButton.waitFor({ state: "visible" });
    const trustTitle = await copyButton.evaluate((btn) => btn.closest("li")?.querySelector("[data-slot=ask-title]")?.textContent?.trim() ?? "");
    expect(trustTitle.length).toBeGreaterThan(0);

    await copyButton.hover();
    await settle(page);
    const trustActionHover = await measureRowByTitle(ask, trustTitle);
    expect(trustActionHover.frameButton.width).toBe(0);
    expect(trustActionHover.frameButton.opacity).toBe("0");

    // Selecting that Trust row encloses ask-frame inside the selected ask-row while keeping Copy pragma fix below it.
    await copyButton.locator("xpath=..").locator("[data-slot=ask-row] button").first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const trustSelected = await measureRowByTitle(ask, trustTitle);
    expectFrameInsideRow(trustSelected, trustActionHover.row.width);
    expect(trustSelected.row.shadow).not.toBe("none");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch overlay AskPanel selected row containment within a 375px viewport and watch/checkPage/axeDefects exist only in a mobile browser.
  test("phone touch AskPanel keeps selected row and ask-frame aligned inside row bounds within 375px viewport", async () => {
    const page = await open(PHONE, true);
    await page.getByRole("button", { name: /^Ask/ }).tap();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    const rest = await measureRowByTitle(ask, "audit-sink/ingest");
    expect(rest.frameButton.width).toBe(0);

    // Tap a Most called row: selects node and opens Inspector; close Inspector and reopen Ask to inspect the selected row.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().tap();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    await page.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(page);

    const selected = await measureRowByTitle(ask, "audit-sink/ingest");
    expectFrameInsideRow(selected, rest.row.width);
    expect(selected.row.shadow).not.toBe("none");
    expect(selected.row.right).toBeLessThanOrEqual(PHONE.viewport.width);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Tapping the docked ask-frame dismisses the mobile Ask overlay and frames the row on canvas.
    await ask.locator("[data-slot=ask-frame][aria-label='Frame audit-sink/ingest on canvas']").first().tap();
    await settle(page);
    expect(await ask.isVisible()).toBe(false);
    await page.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });

    await close(page);
  }, SLOW);
});

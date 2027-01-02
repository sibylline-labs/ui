/**
 * Disjoint browser regression suite for GraphLab `AskPanel` action row card enclosure:
 * verifies `row.action` (`Copy pragma fix`) on both Trust lens (`trustLens`) and Fix first lens
 * (`triageLens`) sits strictly inside the unified `[data-slot=ask-row]` selection and hover card
 * alongside the primary row trigger and full-height `[data-slot=ask-frame]` without
 * interactive-inside-interactive DOM nesting, keeps `ask-frame` isolated on direct `Copy pragma fix`
 * hover/focus (zero vertical shift under the pointer), preserves selection and Inspector state when
 * copying a pragma fix, supports keyboard `Tab` focus and scroll preview retention, and passes
 * `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across desktop (`1280x840`), laptop (`1024x768`),
 * phone touch (`375x812`), and all four skins.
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
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const MIN_BOTTOM_PADDING_PX = 4;

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

interface ActionCardGeometry {
  readonly row: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly height: number;
    readonly bg: string;
    readonly shadow: string;
    readonly overflow: string;
  };
  readonly mainButton: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly shadow: string;
  };
  readonly detailLeft: number | null;
  readonly frameButton: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly opacity: string;
    readonly borderLeftWidth: string;
  };
  readonly actionButton: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
    readonly label: string;
  };
  readonly dom: {
    readonly actionInsideRow: boolean;
    readonly frameInsideRow: boolean;
    readonly mainContainsAction: boolean;
    readonly mainContainsFrame: boolean;
    readonly actionContainsFrame: boolean;
    readonly frameContainsAction: boolean;
  };
}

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

async function open(viewport: ViewportSpec, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({
    ...viewport,
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
  });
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

async function measureActionCard(ask: Locator, titleText: string): Promise<ActionCardGeometry> {
  const result = await ask.evaluate((panel, name) => {
    const title = [...panel.querySelectorAll("[data-slot=ask-title]")].find((el) => el.textContent?.trim() === name);
    const row = title?.closest<HTMLElement>("[data-slot=ask-row]");
    const main = title?.closest<HTMLButtonElement>("button");
    const frame = row?.querySelector<HTMLButtonElement>("[data-slot=ask-frame]");
    const action = row?.querySelector<HTMLButtonElement>("[data-slot=ask-action]");
    if (!row || !main || !frame || !action) return null;
    const detail = main.querySelector<HTMLElement>(":scope > div:nth-child(2)");
    const rowRect = row.getBoundingClientRect();
    const mainRect = main.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const actionRect = action.getBoundingClientRect();
    const detailRect = detail?.getBoundingClientRect();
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
        height: rowRect.height,
        bg: rowCs.backgroundColor,
        shadow: rowCs.boxShadow,
        overflow: rowCs.overflow,
      },
      mainButton: {
        left: mainRect.left,
        right: mainRect.right,
        top: mainRect.top,
        bottom: mainRect.bottom,
        shadow: mainCs.boxShadow,
      },
      detailLeft: detailRect ? detailRect.left : null,
      frameButton: {
        left: frameRect.left,
        right: frameRect.right,
        top: frameRect.top,
        bottom: frameRect.bottom,
        width: frameRect.width,
        opacity: frameCs.opacity,
        borderLeftWidth: frameCs.borderLeftWidth,
      },
      actionButton: {
        left: actionRect.left,
        right: actionRect.right,
        top: actionRect.top,
        bottom: actionRect.bottom,
        width: actionRect.width,
        label: action.textContent?.replace(/\s+/g, " ").trim() ?? "",
      },
      dom: {
        actionInsideRow: row.contains(action),
        frameInsideRow: row.contains(frame),
        mainContainsAction: main.contains(action),
        mainContainsFrame: main.contains(frame),
        actionContainsFrame: action.contains(frame),
        frameContainsAction: frame.contains(action),
      },
    };
  }, titleText);
  if (!result) throw new Error(`Action row card not found: ${titleText}`);
  return result;
}

function expectActionEnclosed(geo: ActionCardGeometry, expectedRowWidth: number): void {
  expect(geo.dom).toEqual({
    actionInsideRow: true,
    frameInsideRow: true,
    mainContainsAction: false,
    mainContainsFrame: false,
    actionContainsFrame: false,
    frameContainsAction: false,
  });
  expect(geo.row.overflow).toBe("visible");
  expect(Math.abs(geo.row.width - expectedRowWidth)).toBeLessThanOrEqual(1);
  expect(geo.mainButton.shadow).toBe("none");
  expect(geo.actionButton.left).toBeGreaterThanOrEqual(geo.row.left - 0.5);
  expect(geo.actionButton.right).toBeLessThanOrEqual(geo.row.right + 0.5);
  expect(geo.actionButton.top).toBeGreaterThanOrEqual(geo.mainButton.bottom - 0.5);
  expect(geo.actionButton.bottom).toBeLessThanOrEqual(geo.row.bottom - MIN_BOTTOM_PADDING_PX);
  if (geo.detailLeft !== null) {
    expect(Math.abs(geo.actionButton.left - geo.detailLeft)).toBeLessThanOrEqual(1.5);
  }
}

function expectFullHeightFrame(geo: ActionCardGeometry): void {
  expect(geo.frameButton.width).toBeGreaterThanOrEqual(26);
  expect(geo.frameButton.opacity).toBe("1");
  expect(geo.frameButton.borderLeftWidth).toBe("1px");
  expect(Math.abs(geo.frameButton.top - geo.row.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(geo.frameButton.bottom - geo.row.bottom)).toBeLessThanOrEqual(1);
  expect(Math.abs(geo.frameButton.left - geo.mainButton.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(geo.frameButton.right - geo.row.right)).toBeLessThanOrEqual(1);
  expect(geo.actionButton.right).toBeLessThanOrEqual(geo.frameButton.left + 0.5);
}

describe.skipIf(browser === undefined)("GraphLab AskPanel action row card enclosure in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: computed CSS Grid bounding-box enclosure of [data-slot=ask-action] and full-height [data-slot=ask-frame] inside [data-slot=ask-row], :hover/:focus-within/peer-hover reflow stability, zero interactive nesting, clipboard action isolation, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop and laptop enclose Copy pragma fix inside selection/hover cards across Trust and Fix first lenses with clean focus, hover isolation, and 4-skin accessibility", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await ask.waitFor({ state: "visible" });

    // 1. Switch to Trust lens and verify rest-state containment and zero interactive nesting.
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);

    const firstTitle = "billing-hook → webhook-ingest";
    const secondTitle = "webhook-events → webhook-ingest";
    const thirdTitle = "jwks → auth-broker";

    const firstRest = await measureActionCard(ask, firstTitle);
    const rowWidth = firstRest.row.width;
    expectActionEnclosed(firstRest, rowWidth);
    expect(firstRest.row.bg).toBe(TRANSPARENT);
    expect(firstRest.row.shadow).toBe("none");
    expect(firstRest.frameButton.width).toBe(0);
    expect(firstRest.frameButton.opacity).toBe("0");

    // 2. Hovering primary trigger tints the unified card enclosing Copy pragma fix and discloses full-height ask-frame.
    const firstRow = ask.locator("[data-slot=ask-row]").filter({ has: page.locator("[data-slot=ask-title]", { hasText: firstTitle }) }).first();
    const firstTrigger = firstRow.locator("button").first();
    await firstTrigger.hover();
    await settle(page);

    const firstHovered = await measureActionCard(ask, firstTitle);
    expectActionEnclosed(firstHovered, rowWidth);
    expectFullHeightFrame(firstHovered);
    expect(firstHovered.row.bg).not.toBe(TRANSPARENT);
    expect(firstHovered.row.shadow).toBe("none");

    // 3. Hovering Copy pragma fix directly on an unselected row tints the unified card while keeping ask-frame collapsed (0px shift).
    const secondRow = ask.locator("[data-slot=ask-row]").filter({ has: page.locator("[data-slot=ask-title]", { hasText: secondTitle }) }).first();
    const secondAction = secondRow.locator("[data-slot=ask-action]");
    const secondBeforeHover = await measureActionCard(ask, secondTitle);
    await secondAction.hover();
    await settle(page);

    const secondActionHover = await measureActionCard(ask, secondTitle);
    expectActionEnclosed(secondActionHover, rowWidth);
    expect(secondActionHover.row.bg).not.toBe(TRANSPARENT);
    expect(secondActionHover.row.shadow).toBe("none");
    expect(secondActionHover.frameButton.width).toBe(0);
    expect(secondActionHover.frameButton.opacity).toBe("0");
    expect(Math.abs(secondActionHover.actionButton.top - secondBeforeHover.actionButton.top)).toBeLessThanOrEqual(0.5);

    // 4. Selecting the first Trust alarm encloses Copy pragma fix and full-height ask-frame inside the rounded ring-1 card.
    await firstTrigger.click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    const firstSelected = await measureActionCard(ask, firstTitle);
    expectActionEnclosed(firstSelected, rowWidth);
    expectFullHeightFrame(firstSelected);
    expect(firstSelected.row.bg).not.toBe(TRANSPARENT);
    expect(firstSelected.row.shadow).not.toBe("none");

    // Clicking Copy pragma fix inside the selected card copies the prompt and keeps selection and Seam Inspector intact.
    const firstAction = firstRow.locator("[data-slot=ask-action]");
    await firstAction.click();
    await settle(page);

    const firstAfterCopy = await measureActionCard(ask, firstTitle);
    expectActionEnclosed(firstAfterCopy, rowWidth);
    expectFullHeightFrame(firstAfterCopy);
    expect(firstAfterCopy.row.shadow).toBe(firstSelected.row.shadow);
    expect(firstAfterCopy.actionButton.label).toBe("Copied");
    expect(await inspector.isVisible()).toBe(true);
    const copiedText = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedText).toContain("billing-hook");

    // 5. All four skins (light + dark; govuk light-only) stay enclosed and pass checkPage + axe WCAG 2.2 AA with selected card visible.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const themed = await measureActionCard(ask, firstTitle);
        expectActionEnclosed(themed, rowWidth);
        expectFullHeightFrame(themed);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 6. Selecting a second Trust alarm moves the selection card cleanly and keeps its Copy pragma fix enclosed.
    await secondRow.locator("button").first().click();
    await settle(page);
    const secondSelected = await measureActionCard(ask, secondTitle);
    expectActionEnclosed(secondSelected, rowWidth);
    expectFullHeightFrame(secondSelected);
    expect(secondSelected.row.shadow).not.toBe("none");
    expect((await measureActionCard(ask, firstTitle)).row.shadow).toBe("none");

    // 7. Close Inspector and verify keyboard Tab order (primary -> ask-frame -> ask-action) + focus-within tint + scroll preview retention.
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.mouse.move(640, 420);
    await settle(page);

    const thirdRow = ask.locator("[data-slot=ask-row]").filter({ has: page.locator("[data-slot=ask-title]", { hasText: thirdTitle }) }).first();
    await thirdRow.locator("button").first().focus();
    await settle(page);

    const thirdTriggerFocus = await measureActionCard(ask, thirdTitle);
    expectActionEnclosed(thirdTriggerFocus, rowWidth);
    expectFullHeightFrame(thirdTriggerFocus);
    expect(thirdTriggerFocus.row.bg).not.toBe(TRANSPARENT);
    expect(await page.locator("[data-slot=focus-banner]").getAttribute("data-state")).toBe("preview");

    await page.keyboard.press("Tab");
    await settle(page);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-slot"))).toBe("ask-frame");
    const thirdFrameFocus = await measureActionCard(ask, thirdTitle);
    expectFullHeightFrame(thirdFrameFocus);
    expect(thirdFrameFocus.row.bg).not.toBe(TRANSPARENT);

    await page.keyboard.press("Tab");
    await settle(page);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-slot"))).toBe("ask-action");
    const thirdActionFocus = await measureActionCard(ask, thirdTitle);
    expectActionEnclosed(thirdActionFocus, rowWidth);
    expect(thirdActionFocus.row.bg).not.toBe(TRANSPARENT);
    expect(thirdActionFocus.frameButton.width).toBe(0);
    expect(await page.locator("[data-slot=focus-banner]").getAttribute("data-state")).toBe("preview");

    // Scrolling the Ask list while Copy pragma fix stays visible preserves its keyboard preview on FocusBanner.
    await ask.locator("[data-slot=ask-list]").evaluate((el) => {
      el.scrollTop = 12;
    });
    await settle(page);
    expect(await page.locator("[data-slot=focus-banner]").getAttribute("data-state")).toBe("preview");

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await settle(page);
    expect(await page.locator("[data-slot=focus-banner]").getAttribute("data-state")).toBe("pinned");
    expect((await measureActionCard(ask, thirdTitle)).row.bg).toBe(TRANSPARENT);

    // 8. Fix first (triageLens): hovering Copy pragma fix on a wrapping row produces 0px vertical shift; selecting encloses it cleanly.
    await ask.getByRole("button", { name: "Fix first", exact: true }).click();
    await settle(page);

    const triageTitle = "auth-broker → audit-sink";
    const triageRow = ask.locator("[data-slot=ask-row]").filter({ has: page.locator("[data-slot=ask-title]", { hasText: triageTitle }) }).first();
    const triageRest = await measureActionCard(ask, triageTitle);
    const triageWidth = triageRest.row.width;
    expectActionEnclosed(triageRest, triageWidth);

    await triageRow.locator("[data-slot=ask-action]").hover();
    await settle(page);
    const triageActionHover = await measureActionCard(ask, triageTitle);
    expectActionEnclosed(triageActionHover, triageWidth);
    expect(triageActionHover.row.bg).not.toBe(TRANSPARENT);
    expect(triageActionHover.frameButton.width).toBe(0);
    expect(Math.abs(triageActionHover.actionButton.top - triageRest.actionButton.top)).toBeLessThanOrEqual(0.5);

    await triageRow.locator("button").first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const triageSelected = await measureActionCard(ask, triageTitle);
    expectActionEnclosed(triageSelected, triageWidth);
    expectFullHeightFrame(triageSelected);
    expect(triageSelected.row.shadow).not.toBe("none");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);

    // 9. Laptop 1024x768: Trust alarm selection encloses Copy pragma fix cleanly after closing Inspector.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });

    await laptopAsk.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(laptop);
    const laptopRest = await measureActionCard(laptopAsk, firstTitle);
    await laptopAsk
      .locator("[data-slot=ask-row]")
      .filter({ has: laptop.locator("[data-slot=ask-title]", { hasText: firstTitle }) })
      .first()
      .locator("button")
      .first()
      .click();
    await laptopInspector.waitFor({ state: "visible" });
    await laptopInspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await laptopAsk.waitFor({ state: "visible" });
    await settle(laptop);

    const laptopSelected = await measureActionCard(laptopAsk, firstTitle);
    expectActionEnclosed(laptopSelected, laptopRest.row.width);
    expectFullHeightFrame(laptopSelected);
    expect(laptopSelected.row.shadow).not.toBe("none");
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);
  }, SLOW);

  // admits: integration: mobile touch Ask overlay card containment within 375px viewport, selected card enclosure of Copy pragma fix and ask-frame, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a mobile browser.
  test("phone 375x812 touch Ask overlay encloses Copy pragma fix inside selected Trust and Fix first cards across all four skins", async () => {
    const phone = await open(PHONE, true);
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    const inspector = phone.getByRole("complementary", { name: "Inspector" });

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await ask.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(phone);

    const firstTitle = "billing-hook → webhook-ingest";
    const rest = await measureActionCard(ask, firstTitle);
    expectActionEnclosed(rest, rest.row.width);
    expect(rest.row.right).toBeLessThanOrEqual(PHONE.viewport.width);

    // Tap Trust alarm -> closes Ask and opens Seam Inspector; close Inspector and reopen Ask to inspect the selected card.
    await ask
      .locator("[data-slot=ask-row]")
      .filter({ has: phone.locator("[data-slot=ask-title]", { hasText: firstTitle }) })
      .first()
      .locator("button")
      .first()
      .tap();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(phone);

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(phone);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        const selected = await measureActionCard(ask, firstTitle);
        expectActionEnclosed(selected, rest.row.width);
        expectFullHeightFrame(selected);
        expect(selected.row.shadow).not.toBe("none");
        expect(selected.row.right).toBeLessThanOrEqual(PHONE.viewport.width);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    // Tapping Copy pragma fix inside the selected mobile card keeps Ask open, row selected, and label swapped to Copied.
    const selectedRow = ask.locator("[data-slot=ask-row]").filter({ has: phone.locator("[data-slot=ask-title]", { hasText: firstTitle }) }).first();
    await selectedRow.locator("[data-slot=ask-action]").tap();
    await settle(phone);
    const afterTapCopy = await measureActionCard(ask, firstTitle);
    expectActionEnclosed(afterTapCopy, rest.row.width);
    expectFullHeightFrame(afterTapCopy);
    expect(afterTapCopy.actionButton.label).toBe("Copied");
    expect(afterTapCopy.row.shadow).not.toBe("none");
    expect(await ask.isVisible()).toBe(true);

    // Switch to Fix first on phone and confirm enclosed action card geometry fits within 375px.
    await ask.getByRole("button", { name: "Fix first", exact: true }).tap();
    await settle(phone);
    const triage = await measureActionCard(ask, "auth-broker → audit-sink");
    expectActionEnclosed(triage, triage.row.width);
    expect(triage.row.right).toBeLessThanOrEqual(PHONE.viewport.width);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    await close(phone);
  }, SLOW);
});

/**
 * Browser regression suite for `Popover` and `Tooltip`: top-layer `:popover-open`, non-modal interaction,
 * inner controls, Escape focus restoration, outside-press dismissal, custom `anchor` + `createPopoverController`,
 * hover & keyboard focus tooltips, Escape keeping trigger focus, instant grouping, touch `toggleable` mode,
 * closed-state hiding under Tailwind v4 + `@ui-sdk/core/layer.css`, and zero `checkPage`/`watch`/axe WCAG 2.2 AA
 * violations across all four skins at phone and desktop widths.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let anchorFixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function open(viewport: typeof PHONE | typeof DESKTOP, path = "", track = false): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(home() + path, { waitUntil: "networkidle" });
  await waitForHydration(page);
  return page;
}

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

/* oxlint-disable unicorn/consistent-function-scoping */
const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const places = () =>
      JSON.stringify([...document.querySelectorAll("[role=dialog], [role=tooltip]")].map((el) => el.getBoundingClientRect()));
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let [last, still] = ["", 0];
    for (let frames = 0; frames < 240 && still < 5; frames += 1) {
      await frame();
      const now = places();
      still =
        now === last &&
        document
          .getAnimations()
          .every(
            ({ playState, effect, timeline }) =>
              playState !== "running" || timeline !== document.timeline || effect?.getTiming().iterations === Number.POSITIVE_INFINITY,
          )
          ? still + 1
          : 0;
      last = now;
    }
  });
/* oxlint-enable unicorn/consistent-function-scoping */

async function wear(page: Page, skin: SkinName): Promise<void> {
  await page.evaluate((name) => {
    document.documentElement.dataset["skin"] = name;
  }, skin);
  await settle(page);
}

async function axeDefects(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  return page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: typeof axe }).axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, any }) => `axe ${id}: ${target.join(" ")} ${any[0]?.message ?? ""}`),
    );
  });
}

type Found = Partial<Record<SkinName, string[]>>;

async function auditAllSkins(page: Page): Promise<Found> {
  const found: Found = {};
  const worn = (await page.evaluate(() => document.documentElement.dataset["skin"] as SkinName | undefined)) ?? SKIN_NAMES[0];
  for (const skin of SKIN_NAMES) {
    await wear(page, skin);
    const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
    if (defects.length > 0) found[skin] = defects;
  }
  await wear(page, worn);
  return found;
}

const ANCHOR_FIXTURE_SOURCE = `
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Input, Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, createPopoverController } from "@sibylline-labs/ui";

function AnchorHarness() {
  const [controller] = useState(() => createPopoverController<{ readonly from: string; readonly to: string }>());
  const anchorRef = useRef<HTMLDivElement>(null);
  return (
    <main style={{ padding: "48px", display: "grid", gap: "32px" }}>
      <h1 className="type-h2">Anchored Popover Harness</h1>
      <div className="flex items-center gap-4">
        <Input aria-label="Canvas filter" placeholder="Filter services" className="max-w-xs" />
        <Button onClick={() => controller.open({ payload: { from: "edge-api", to: "ledger-do" }, anchor: anchorRef.current })}>
          Inspect seam
        </Button>
        <Button variant="ghost" onClick={() => controller.close()}>
          Dismiss seam
        </Button>
      </div>
      <div style={{ paddingTop: "140px", paddingLeft: "280px" }}>
        <div ref={anchorRef} data-testid="custom-anchor" className="inline-block rounded-xs border border-control-line bg-panel px-3 py-1 type-code">
          seam:edge-api-&gt;ledger-do
        </div>
      </div>
      <Popover controller={controller}>
        <PopoverContent<{ readonly from: string; readonly to: string }> side="top" align="center" initialFocus="none" finalFocus="none">
          {(state) => (
            <PopoverHeader>
              <PopoverTitle>{state.payload ? \`\${state.payload.from} to \${state.payload.to}\` : "Seam"}</PopoverTitle>
              <PopoverDescription>Positioned against a custom anchor without moving keyboard focus.</PopoverDescription>
            </PopoverHeader>
          )}
        </PopoverContent>
      </Popover>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<AnchorHarness />);
`;

describe.skipIf(browser === undefined)("Popover and Tooltip in Chrome", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__popover-anchor-fixture__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: ANCHOR_FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle popover anchor fixture: ${built.logs.map((log) => log.message).join("; ")}`);
    }
    anchorFixtureJs = await built.outputs[0].text();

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

  // admits: integration: top-layer :popover-open, arrow positioning, focus restoration, outside-press dismissal, non-modal page interaction, and painted WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("Popover opens non-modally, supports inner controls, closes via close button, outside click, and Escape with focus restoration, and passes checkPage + axe across all 4 skins", async () => {
    const page = await open(DESKTOP);
    const specimen = page.locator("[data-specimen=popover]");
    const seatTrigger = specimen.getByRole("button", { name: "Seat options", exact: true });
    await seatTrigger.scrollIntoViewIfNeeded();
    await seatTrigger.click();

    const seatDialog = page.getByRole("dialog", { name: "Seat preferences" });
    await seatDialog.waitFor({ state: "visible" });
    await settle(page);

    const state = await page.evaluate(() => {
      const panel = document.querySelector("[data-slot=popover-content]") as HTMLElement | null;
      const arrow = document.querySelector("[data-slot=popover-arrow]") as HTMLElement | null;
      const trigger = document.querySelector('[data-specimen="popover"] button') as HTMLElement | null;
      return {
        popoverAttr: panel?.getAttribute("popover"),
        popoverOpen: Boolean(panel?.matches(":popover-open")),
        ariaModal: panel?.getAttribute("aria-modal"),
        inertCount: document.querySelectorAll("[inert]").length,
        docOverflow: getComputedStyle(document.documentElement).overflow,
        panelOverflowY: panel ? getComputedStyle(panel).overflowY : null,
        arrowSide: arrow?.getAttribute("data-side") ?? null,
        triggerExpanded: trigger?.getAttribute("aria-expanded"),
        nestedButtons: document.querySelectorAll("[data-specimen=popover] button button").length,
      };
    });
    expect(state).toEqual({
      popoverAttr: "manual",
      popoverOpen: true,
      ariaModal: null,
      inertCount: 0,
      docOverflow: "visible",
      panelOverflowY: "visible",
      arrowSide: expect.stringMatching(/^(top|bottom|left|right)$/),
      triggerExpanded: "true",
      nestedButtons: 0,
    });

    // Inner interactive controls work without closing the popover.
    const windowSeat = seatDialog.getByRole("checkbox", { name: "Window seat" });
    expect(await windowSeat.isChecked()).toBe(false);
    await windowSeat.click();
    expect(await windowSeat.isChecked()).toBe(true);
    expect(await seatDialog.isVisible()).toBe(true);

    // Zero checkPage + axe violations in all four skins while open.
    expect(await auditAllSkins(page)).toEqual({});

    // PopoverClose dismisses and restores focus to the trigger.
    await seatDialog.getByRole("button", { name: "Save", exact: true }).click();
    await seatDialog.waitFor({ state: "hidden" });
    expect(await seatTrigger.evaluate((el) => el === document.activeElement)).toBe(true);

    // Escape dismisses and restores focus to the trigger.
    await seatTrigger.click();
    await seatDialog.waitFor({ state: "visible" });
    await settle(page);
    await page.keyboard.press("Escape");
    await seatDialog.waitFor({ state: "hidden" });
    expect(await seatTrigger.evaluate((el) => el === document.activeElement)).toBe(true);

    // Pressing outside dismisses a non-modal popover.
    await seatTrigger.click();
    await seatDialog.waitFor({ state: "visible" });
    await settle(page);
    await specimen.locator("h3").click();
    await seatDialog.waitFor({ state: "hidden" });

    // Second popover specimen (plain, top placement) opens cleanly across all 4 skins.
    const fareTrigger = specimen.getByRole("button", { name: "Fare rules", exact: true });
    await fareTrigger.click();
    const fareDialog = page.getByRole("dialog", { name: "Off-Peak Return" });
    await fareDialog.waitFor({ state: "visible" });
    await settle(page);
    expect(await auditAllSkins(page)).toEqual({});
    await fareDialog.getByRole("button", { name: "Done", exact: true }).click();
    await fareDialog.waitFor({ state: "hidden" });
    expect(await fareTrigger.evaluate((el) => el === document.activeElement)).toBe(true);

    await close(page);
  }, SLOW);

  // admits: integration: @ui-sdk/core/layer.css hidden cascade vs Tailwind utility classes, hover/focus/Escape timing, tooltip grouping, touch toggleable mode, and painted WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("Tooltip opens on hover and keyboard focus, dismisses on Escape keeping trigger focus, groups adjacent tooltips, supports toggleable touch mode, stays hidden when closed, and passes checkPage + axe across all 4 skins", async () => {
    const page = await open(DESKTOP);
    const specimen = page.locator("[data-specimen=tooltip]");
    await specimen.scrollIntoViewIfNeeded();
    await settle(page);

    // Closed tooltips remain hidden even with Tailwind utility classes on TooltipContent.
    const initial = await specimen.evaluate((root) => {
      const contents = [...root.querySelectorAll<HTMLElement>("[data-slot=tooltip-content]")];
      const triggers = [...root.querySelectorAll<HTMLElement>("button")];
      const saveTrigger = triggers.find((el) => el.getAttribute("aria-label") === "Save journey");
      return {
        contentCount: contents.length,
        triggerCount: triggers.length,
        allHidden: contents.every((el) => el.hidden && getComputedStyle(el).display === "none" && !el.checkVisibility()),
        allDescribed: triggers.every((el) => Boolean(el.getAttribute("aria-describedby"))),
        hasShortcutAttr: Boolean(saveTrigger?.getAttribute("aria-keyshortcuts")),
        nestedButtons: root.querySelectorAll("button button").length,
      };
    });
    expect(initial).toEqual({
      contentCount: 3,
      triggerCount: 3,
      allHidden: true,
      allDescribed: true,
      hasShortcutAttr: true,
      nestedButtons: 0,
    });

    // Keyboard focus opens the tooltip immediately; Escape closes it while keeping focus on the trigger.
    const exportBtn = specimen.getByRole("button", { name: "Export receipt", exact: true });
    const saveBtn = specimen.getByRole("button", { name: "Save journey", exact: true });
    await exportBtn.focus();
    await page.keyboard.press("Tab");
    expect(await saveBtn.evaluate((el) => el === document.activeElement)).toBe(true);

    const saveTip = page.getByRole("tooltip").filter({ hasText: "Save journey" });
    await saveTip.waitFor({ state: "visible" });
    await settle(page);
    expect(await saveTip.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    expect(await saveTip.locator("[data-slot=tooltip-arrow]").getAttribute("data-side")).toMatch(/^(top|bottom|left|right)$/);
    expect(await auditAllSkins(page)).toEqual({});

    await page.keyboard.press("Escape");
    await saveTip.waitFor({ state: "hidden" });
    expect(await saveBtn.evaluate((el) => el === document.activeElement)).toBe(true);

    // Move focus away before testing pointer hover + instant grouping between adjacent tooltips.
    await saveBtn.blur();
    await saveBtn.hover();
    await saveTip.waitFor({ state: "visible" });
    await settle(page);

    const exportTip = page.getByRole("tooltip").filter({ hasText: "Downloads a PDF copy of this ticket" });
    await exportBtn.hover();
    await exportTip.waitFor({ state: "visible" });
    await settle(page);
    expect(await saveTip.isVisible()).toBe(false);
    expect(await exportTip.evaluate((el) => el.hasAttribute("data-instant"))).toBe(true);
    expect(await auditAllSkins(page)).toEqual({});

    // Pointer leaving closes the hover tooltip.
    await page.mouse.move(10, 10);
    await exportTip.waitFor({ state: "hidden" });

    // Toggleable tooltip opens on press (touch/click friendly), stays open on pointer away, and closes on outside click.
    const infoBtn = specimen.getByRole("button", { name: "About hold time", exact: true });
    const infoTip = page.getByRole("tooltip").filter({ hasText: "Fares are held for 15 minutes while you pay." });
    await infoBtn.click();
    await infoTip.waitFor({ state: "visible" });
    await settle(page);
    await page.mouse.move(10, 10);
    expect(await infoTip.isVisible()).toBe(true);
    expect(await auditAllSkins(page)).toEqual({});
    await specimen.locator("h3").click();
    await infoTip.waitFor({ state: "hidden" });

    await close(page);
  }, SLOW);

  // admits: integration: controller-driven custom anchor geometry and non-focus-stealing initialFocus="none" over real layout coordinates exist only in a browser.
  test("Popover positions against a custom anchor via createPopoverController without stealing focus", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.route(
      (url) => url.pathname === "/__popover-anchor-fixture.js",
      (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: anchorFixtureJs }),
    );
    await page.route(
      (url) => url.pathname === "/__popover-anchor-fixture",
      (route) =>
        route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Anchored Popover</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__popover-anchor-fixture.js"></script></body></html>`,
        }),
    );

    await page.goto(`${home()}__popover-anchor-fixture`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);

    const filterInput = page.getByLabel("Canvas filter");
    await filterInput.focus();
    await page.getByRole("button", { name: "Inspect seam", exact: true }).evaluate((btn) => (btn as HTMLButtonElement).click());

    const dialog = page.getByRole("dialog", { name: "edge-api to ledger-do" });
    await dialog.waitFor({ state: "visible" });
    await settle(page);

    // Focus stays on the filter input because initialFocus="none".
    expect(await filterInput.evaluate((el) => el === document.activeElement)).toBe(true);

    // Popover sits directly above the custom anchor rather than near the trigger button.
    const anchorBox = await page.getByTestId("custom-anchor").boundingBox();
    const dialogBox = await dialog.boundingBox();
    if (!anchorBox || !dialogBox) throw new Error("missing bounding boxes for custom anchor test");
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(anchorBox.y + 1);
    expect(Math.abs(dialogBox.x + dialogBox.width / 2 - (anchorBox.x + anchorBox.width / 2))).toBeLessThan(4);
    expect(await auditAllSkins(page)).toEqual({});

    await page.getByRole("button", { name: "Dismiss seam", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await context.close();
  }, SLOW);

  // admits: integration: showcase Popover and Tooltip visual layout, collision flipping, corner radius bounds, and watch frame capture across all 4 skins at phone and desktop viewports exist only in a real browser.
  test("Popover and Tooltip stand clean under watch across all 4 skins at phone and desktop viewports", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const isPhone = "hasTouch" in viewport;
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);

      for (const [index, skin] of SKIN_NAMES.entries()) {
        if (index > 0) {
          await wear(page, skin);
        }

        const popoverSpecimen = page.locator("[data-specimen=popover]");
        await popoverSpecimen.scrollIntoViewIfNeeded();
        await settle(page);

        const seatTrigger = popoverSpecimen.getByRole("button", { name: "Seat options", exact: true });
        if (isPhone) await seatTrigger.tap();
        else await seatTrigger.click();
        const seatDialog = page.getByRole("dialog", { name: "Seat preferences" });
        await seatDialog.waitFor({ state: "visible" });
        await settle(page);
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);

        const tooltipSpecimen = page.locator("[data-specimen=tooltip]");
        if (isPhone) {
          await page.keyboard.press("Escape");
          await seatDialog.waitFor({ state: "hidden" });
          await tooltipSpecimen.scrollIntoViewIfNeeded();
          await settle(page);
        }

        const infoTrigger = tooltipSpecimen.getByRole("button", { name: "About hold time", exact: true });
        if (isPhone) await infoTrigger.tap();
        else await infoTrigger.click();
        const infoTip = page.getByRole("tooltip").filter({ hasText: "Fares are held for 15 minutes while you pay." });
        await infoTip.waitFor({ state: "visible" });
        await settle(page);
        expect(await seatDialog.isVisible()).toBe(false);
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);

        await page.keyboard.press("Escape");
        await infoTip.waitFor({ state: "hidden" });
        await settle(page);

        if (!isPhone && index === 0) {
          const exportTrigger = tooltipSpecimen.getByRole("button", { name: "Export receipt", exact: true });
          await exportTrigger.focus();
          await page.keyboard.press("Tab");
          const saveTip = page.getByRole("tooltip").filter({ hasText: "Save journey" });
          await saveTip.waitFor({ state: "visible" });
          await settle(page);
          expect(await checkPage(page, CORNERS)).toEqual([]);
          await page.keyboard.press("Escape");
          await saveTip.waitFor({ state: "hidden" });
          await page.mouse.move(10, 10);
          await settle(page);
        }
      }

      await close(page);
    }
  }, SLOW);
});

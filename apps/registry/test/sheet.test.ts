/**
 * Browser regression suite for `Sheet`: modal (default) and non-modal (`modal={false}`) behavior,
 * backdrop presence/omission, inertness, scroll lock, pointer & keyboard interaction with the page behind
 * a non-modal sheet, focus trap vs Tab flow, Escape dismissal, and zero checkPage/axe violations across all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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
    const places = () => JSON.stringify([...document.querySelectorAll("[role=dialog]")].map((el) => el.getBoundingClientRect()));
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
  const worn = await page.evaluate(() => document.documentElement.dataset["skin"] as SkinName);
  for (const skin of SKIN_NAMES) {
    await wear(page, skin);
    const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
    if (defects.length > 0) found[skin] = defects;
  }
  await wear(page, worn);
  return found;
}

describe.skipIf(browser === undefined)("Sheet in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: top-layer :popover-open, inertness, scroll lock, pointer hit-testing, Tab focus flow, Escape dismissal, and painted WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("non-modal Sheet omits backdrop, leaves page scrollable, clickable and Tab-reachable, closes on Escape, and passes axe across all skins", async () => {
    const page = await open(DESKTOP);
    const specimen = page.locator("[data-specimen=sheet]");
    const trigger = specimen.getByRole("button", { name: "Inspect train", exact: true });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();

    const dialog = page.getByRole("dialog", { name: "LNER 1E05" });
    await dialog.waitFor({ state: "visible" });
    await settle(page);

    // No backdrop, no aria-modal, page is not inert, document scroll is not locked.
    const state = await page.evaluate(() => {
      const panel = document.querySelector("[role=dialog]") as HTMLElement | null;
      const bgControl = document.querySelector('[data-specimen="checkbox"] input');
      return {
        backdropCount: document.querySelectorAll('[data-slot="drawer-backdrop"]').length,
        ariaModal: panel?.getAttribute("aria-modal") ?? null,
        bgControlInert: Boolean(bgControl?.closest("[inert]")),
        inertCount: document.querySelectorAll("[inert]").length,
        docOverflow: getComputedStyle(document.documentElement).overflow,
        bodyOverflow: getComputedStyle(document.body).overflow,
        focusedInDialog: Boolean(panel?.contains(document.activeElement)),
      };
    });
    expect(state).toEqual({
      backdropCount: 0,
      ariaModal: null,
      bgControlInert: false,
      inertCount: 0,
      docOverflow: "visible",
      bodyOverflow: "visible",
      focusedInDialog: true,
    });

    // Zero checkPage + axe violations in all four skins while open.
    expect(await auditAllSkins(page)).toEqual({});

    // Scrolling the page behind the non-modal sheet works freely.
    const beforeScroll = await page.evaluate(() => window.scrollY);
    const delta = beforeScroll > 300 ? -240 : 240;
    await page.evaluate((by) => window.scrollBy(0, by), delta);
    const afterScroll = await page.evaluate(() => window.scrollY);
    expect(Math.abs(afterScroll - beforeScroll)).toBeGreaterThan(100);
    expect(await dialog.isVisible()).toBe(true);

    // Pointer interaction with a page control beside the sheet works and leaves the sheet open.
    const receipt = page.getByRole("checkbox", { name: "Keep my receipt" });
    await receipt.scrollIntoViewIfNeeded();
    expect(await receipt.isChecked()).toBe(false);
    await receipt.click();
    expect(await receipt.isChecked()).toBe(true);
    expect(await dialog.isVisible()).toBe(true);

    // No focus trap: Tab from the sheet's close button flows out onto the page behind it.
    await dialog.getByRole("button", { name: "Close", exact: true }).focus();
    await page.keyboard.press("Tab");
    const stayedTrapped = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(stayedTrapped).toBe(false);
    expect(await dialog.isVisible()).toBe(true);

    // Keyboard interaction on a page input behind the sheet works while the sheet stays open.
    const nameInput = page.getByLabel("Name on ticket");
    await nameInput.scrollIntoViewIfNeeded();
    await nameInput.focus();
    await page.keyboard.type("Ada Lovelace");
    expect(await nameInput.inputValue()).toBe("Ada Lovelace");
    expect(await dialog.isVisible()).toBe(true);

    // Escape closes the non-modal sheet when focus is inside it.
    await dialog.getByRole("button", { name: "Close", exact: true }).focus();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    // Re-opening and pressing Escape right away closes immediately (initial focus enters the sheet).
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await dialog.waitFor({ state: "visible" });
    await settle(page);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);

    await close(page);
  }, SLOW);

  // admits: integration: modal scrim hit-blocking, inertness, scroll lock, focus trapping, and painted WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("modal Sheet keeps backdrop, aria-modal, inert page, scroll lock, focus trap, Escape focus restoration, and passes axe across all skins", async () => {
    const page = await open(DESKTOP);
    const specimen = page.locator("[data-specimen=sheet]");
    const walletTrigger = specimen.getByRole("button", { name: "Open wallet", exact: true });
    await walletTrigger.scrollIntoViewIfNeeded();
    await walletTrigger.click();

    const wallet = page.getByRole("dialog", { name: "Wallet" });
    await wallet.waitFor({ state: "visible" });
    await settle(page);

    const state = await page.evaluate(() => {
      const panel = document.querySelector("[role=dialog]") as HTMLElement | null;
      const backdrop = document.querySelector('[data-slot="drawer-backdrop"]') as HTMLElement | null;
      const bgControl = document.querySelector('[data-specimen="checkbox"] input');
      return {
        backdropVisible: Boolean(backdrop?.checkVisibility()),
        ariaModal: panel?.getAttribute("aria-modal") ?? null,
        bgControlInert: Boolean(bgControl?.closest("[inert]")),
        scrollLocked:
          getComputedStyle(document.documentElement).overflow === "hidden" ||
          getComputedStyle(document.body).overflow === "hidden",
      };
    });
    expect(state).toEqual({
      backdropVisible: true,
      ariaModal: "true",
      bgControlInert: true,
      scrollLocked: true,
    });

    // Focus stays trapped inside the modal sheet across repeated Tab presses.
    for (let step = 0; step < 5; step += 1) {
      await page.keyboard.press("Tab");
      expect(await wallet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }

    expect(await auditAllSkins(page)).toEqual({});

    await page.keyboard.press("Escape");
    await wallet.waitFor({ state: "hidden" });
    expect(await walletTrigger.evaluate((el) => el === document.activeElement)).toBe(true);

    // Bottom modal sheet remains intact across all skins.
    const shareTrigger = specimen.getByRole("button", { name: "Share", exact: true });
    await shareTrigger.click();
    const share = page.getByRole("dialog", { name: "Share this journey" });
    await share.waitFor({ state: "visible" });
    await settle(page);
    expect(await page.locator('[data-slot="drawer-backdrop"]').count()).toBe(1);
    expect(await share.getAttribute("aria-modal")).toBe("true");
    expect(await auditAllSkins(page)).toEqual({});
    await page.keyboard.press("Escape");
    await share.waitFor({ state: "hidden" });
    expect(await shareTrigger.evaluate((el) => el === document.activeElement)).toBe(true);

    await close(page);
  }, SLOW);

  // admits: integration: showcase Sheet visual layout, skin transitions, and watch frame capture at phone and desktop viewports exist only in a real browser.
  test("modal and non-modal Sheet stand clean under watch at phone and desktop widths in every skin", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);
      const specimen = page.locator("[data-specimen=sheet]");
      await specimen.scrollIntoViewIfNeeded();
      await settle(page);

      // Walk modal right, modal bottom, and non-modal right sheets so watch captures every state on film.
      for (const [buttonName, dialogName, expectBackdrop] of [
        ["Open wallet", "Wallet", 1],
        ["Share", "Share this journey", 1],
        ["Inspect train", "LNER 1E05", 0],
      ] as const) {
        const trigger = specimen.getByRole("button", { name: buttonName, exact: true });
        if ("hasTouch" in viewport) await trigger.tap();
        else await trigger.click();
        const dialog = page.getByRole("dialog", { name: dialogName });
        await dialog.waitFor({ state: "visible" });
        await settle(page);
        expect(await page.locator('[data-slot="drawer-backdrop"]').count()).toBe(expectBackdrop);
        expect(await auditAllSkins(page)).toEqual({});
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await settle(page);
      }

      await close(page);
    }
  }, SLOW);
});

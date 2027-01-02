/**
 * Disjoint browser regression suite for Seam Inspector `TrustPostureBadge`:
 * verifies the trust posture status appears once (no duplicate side-by-side status text) while its
 * glossary explainer opens on pointer hover, keyboard focus, and touch tap, dismisses cleanly on
 * Escape without closing Seam Inspector, and stands clean under `watch`, `checkPage`, and `axe-core`
 * WCAG 2.2 AA across all four skins (light and dark registers) on desktop and phone viewports.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

/* oxlint-disable unicorn/consistent-function-scoping */
const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const places = () => JSON.stringify([...document.querySelectorAll("[role=tooltip]")].map((el) => el.getBoundingClientRect()));
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let [last, still] = ["", 0];
    for (let frames = 0; frames < 120 && still < 5; frames += 1) {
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

async function open(viewport: typeof DESKTOP | typeof PHONE, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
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

describe.skipIf(browser === undefined)("GraphLab Seam Inspector TrustPostureBadge in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live top-layer :popover-open tooltip positioning, hover/focus/Escape event layering with useLabKeyboard, watch/checkPage layout checks, and axe WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop Seam Inspector displays posture status once with hover, keyboard focus, and Escape-layered glossary tooltip across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Open an alarm-unanchored seam (catalog-api -> audit-sink/ingest).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const badge = inspector.locator("[data-slot=trust-posture-badge]");
    const trigger = badge.getByRole("button", { name: "Unanchored", exact: true });
    await trigger.waitFor({ state: "visible" });

    // Visible badge text displays "Unanchored" once with zero duplicate adjacent status word or native title span.
    const initial = await badge.evaluate((root) => {
      const btn = root.querySelector<HTMLButtonElement>("[data-slot=tooltip-trigger]");
      const tip = root.querySelector<HTMLElement>("[role=tooltip]");
      return {
        visibleText: (root as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
        triggerCount: root.querySelectorAll("button").length,
        titleSpanCount: root.querySelectorAll("span[title]").length,
        describedBy: btn?.getAttribute("aria-describedby") ?? null,
        tooltipId: tip?.id ?? null,
        tooltipHidden: Boolean(tip?.hidden && !tip.checkVisibility()),
      };
    });
    expect(initial).toEqual({
      visibleText: "Unanchored",
      triggerCount: 1,
      titleSpanCount: 0,
      describedBy: expect.any(String),
      tooltipId: initial.describedBy,
      tooltipHidden: true,
    });

    // Pointer hover opens the glossary tooltip cleanly in the top layer.
    await trigger.hover();
    const unanchoredTip = page.getByRole("tooltip").filter({ hasText: "Carries neither trust_anchors" });
    await unanchoredTip.waitFor({ state: "visible" });
    await settle(page);
    expect(await unanchoredTip.evaluate((el) => el.matches(":popover-open"))).toBe(true);
    expect(await unanchoredTip.innerText()).not.toContain("`");
    expect(await unanchoredTip.locator("[data-slot=tooltip-arrow]").getAttribute("data-side")).toMatch(/^(top|bottom|left|right)$/);

    // Verify zero layout or WCAG 2.2 AA contrast violations while tooltip is open across all 4 skins (govuk is light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // Moving the pointer away dismisses the hover tooltip.
    await page.mouse.move(10, 10);
    await unanchoredTip.waitFor({ state: "hidden" });
    await settle(page);

    // Keyboard focus (Tab) opens the glossary tooltip immediately.
    await inspector.getByRole("button", { name: "Copy pragma fix", exact: true }).focus();
    await page.keyboard.press("Tab");
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
    await unanchoredTip.waitFor({ state: "visible" });
    await settle(page);

    // First Escape closes ONLY the tooltip while keeping keyboard focus on the trigger and Seam Inspector open.
    await page.keyboard.press("Escape");
    await unanchoredTip.waitFor({ state: "hidden" });
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await inspector.isVisible()).toBe(true);
    expect(await inspector.getByRole("button", { name: /^Copy seam id: / }).isVisible()).toBe(true);

    // Second Escape closes Seam Inspector as usual.
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    // Also verify an open-justified seam (edge-gateway/public -> edge-gateway) shows "Open" once (never "Open open-justified").
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^edge-gateway\/public → edge-gateway/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: "Focus seam", exact: true }).click();
    await settle(page);

    const openTrigger = badge.getByRole("button", { name: "Open", exact: true });
    await openTrigger.waitFor({ state: "visible" });
    expect(await badge.evaluate((root) => (root as HTMLElement).innerText.replace(/\s+/g, " ").trim())).toBe("Open");

    // Toggleable click opens and closes the open-justified glossary explainer.
    await openTrigger.click();
    const openTip = page.getByRole("tooltip").filter({ hasText: "Explicitly declared open: { because }" });
    await openTip.waitFor({ state: "visible" });
    await settle(page);
    expect(await openTip.innerText()).not.toContain("`");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await openTrigger.click();
    await openTip.waitFor({ state: "hidden" });
    await settle(page);

    await close(page);
  }, SLOW);

  // admits: integration: mobile touch toggleable tooltip open/close inside full-screen Seam Inspector sheet, viewport containment at 375px width, and watch/axe checks exist only in a mobile browser.
  test("mobile Seam Inspector displays posture status once and toggles glossary tooltip cleanly within 375px viewport", async () => {
    const page = await open(PHONE, true);
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask/ }).click();
    await settle(page);
    await page.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const badge = inspector.locator("[data-slot=trust-posture-badge]");
    const trigger = badge.getByRole("button", { name: "Unanchored", exact: true });
    await trigger.waitFor({ state: "visible" });
    expect(await badge.evaluate((root) => (root as HTMLElement).innerText.replace(/\s+/g, " ").trim())).toBe("Unanchored");

    // Touch tap toggles the glossary tooltip open inside the 375px viewport.
    await trigger.tap();
    const tip = page.getByRole("tooltip").filter({ hasText: "Carries neither trust_anchors" });
    await tip.waitFor({ state: "visible" });
    await settle(page);
    const tipBox = await tip.boundingBox();
    expect(tipBox).not.toBeNull();
    expect(tipBox!.x).toBeGreaterThanOrEqual(0);
    expect(tipBox!.x + tipBox!.width).toBeLessThanOrEqual(375);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Second tap closes the tooltip while Seam Inspector remains open.
    await trigger.tap();
    await tip.waitFor({ state: "hidden" });
    expect(await inspector.isVisible()).toBe(true);
    await settle(page);

    await close(page);
  }, SLOW);
});

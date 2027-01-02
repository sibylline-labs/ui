/**
 * Disjoint browser regression suite for GraphLab `AskPanel` lens dropdown scroll affordance:
 * verifies opening `<nav aria-label="All graph questions">` renders a bottom scroll fade and
 * pinned footer indicator showing remaining lenses and visible slice when lenses overflow,
 * updates fades and footer live across mid-scroll and scroll-end with zero outer height jump,
 * keeps keyboard-focused items clear of fades, and passes `watch`, `checkPage`, and `axe-core`
 * WCAG 2.2 AA across desktop, laptop, phone, and all four skins.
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

async function open(viewport: typeof DESKTOP | typeof LAPTOP | typeof PHONE, track = true): Promise<Page> {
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

async function scrollMenuTo(list: Locator, top: number): Promise<{ readonly scrollTop: number; readonly maxScroll: number }> {
  return list.evaluate((el, target) => {
    el.scrollTop = target;
    return { scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight };
  }, top);
}

async function captureSameFrameOnScroll(nav: Locator) {
  return nav.evaluate(async (el) => {
    const list = el.querySelector<HTMLElement>("[data-slot='ask-menu-list']")!;
    return new Promise<{
      readonly scrollTop: number;
      readonly hasFadeTop: boolean;
      readonly hasFadeBottom: boolean;
      readonly hintText: string | null;
    }>((resolve) => {
      list.addEventListener(
        "scroll",
        () => {
          requestAnimationFrame(() => {
            const fadeTop = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-top']");
            const fadeBottom = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-bottom']");
            const hint = el.querySelector<HTMLElement>("[data-slot='ask-menu-scroll-hint']");
            resolve({
              scrollTop: Math.round(list.scrollTop),
              hasFadeTop: fadeTop !== null && fadeTop.getBoundingClientRect().height > 0,
              hasFadeBottom: fadeBottom !== null && fadeBottom.getBoundingClientRect().height > 0,
              hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
            });
          });
        },
        { once: true },
      );
    });
  });
}

async function readDropdownAffordance(nav: Locator) {
  return nav.evaluate((el) => {
    const list = el.querySelector<HTMLElement>("[data-slot='ask-menu-list']");
    const fadeTop = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-top']");
    const fadeBottom = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-bottom']");
    const hint = el.querySelector<HTMLElement>("[data-slot='ask-menu-scroll-hint']");
    const navRect = el.getBoundingClientRect();
    const hintRect = hint?.getBoundingClientRect();
    const hintSpans = hint ? [...hint.querySelectorAll<HTMLElement>(":scope > span")] : [];
    const hintSingleLine =
      hintRect !== undefined &&
      hintRect.height <= 36 &&
      hintSpans.every((span) => {
        const r = span.getBoundingClientRect();
        return r.left >= hintRect.left - 0.5 && r.right <= hintRect.right + 0.5 && r.height <= 24;
      });
    return {
      navHeight: Math.round(navRect.height),
      clientHeight: list?.clientHeight ?? 0,
      scrollHeight: list?.scrollHeight ?? 0,
      scrollTop: list?.scrollTop ?? 0,
      buttonCount: el.querySelectorAll("button").length,
      hasFadeTop: fadeTop !== null && fadeTop.getBoundingClientRect().height > 0,
      hasFadeBottom: fadeBottom !== null && fadeBottom.getBoundingClientRect().height > 0,
      hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
      hintSingleLine,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab AskPanel lens dropdown scroll affordance in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM scroll overflow, ResizeObserver sync, gradient fade paint, focus scroll-padding clearance, single-line footer fit, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop and laptop AskPanel lens dropdown renders bottom scroll fade and remaining-lens footer cue, updates across scroll and keyboard focus without height jump, and passes watch/checkPage/axe across all four skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const trigger = ask.locator("button[aria-expanded]");
    await trigger.waitFor({ state: "visible" });

    // Switch to Trust first (matching the 12-lens Trust dropdown state), then open the dropdown.
    await ask.getByRole("button", { name: "Trust", exact: true }).click();
    await settle(page);
    await trigger.click();
    await settle(page);

    const nav = ask.getByRole("navigation", { name: "All graph questions" });
    const list = nav.locator("[data-slot='ask-menu-list']");
    await nav.waitFor({ state: "visible" });

    // 1. At top: bottom fade visible, top fade absent, pinned footer clearly reports remaining lenses & visible slice.
    const atTop = await readDropdownAffordance(nav);
    expect(atTop.buttonCount).toBe(12);
    expect(atTop.scrollHeight).toBeGreaterThan(atTop.clientHeight + 100);
    expect(atTop.scrollTop).toBe(0);
    expect(atTop.hasFadeTop).toBe(false);
    expect(atTop.hasFadeBottom).toBe(true);
    expect(atTop.hintText).toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(atTop.hintSingleLine).toBe(true);

    // 2. Verify clean layout, single-line footer, and WCAG 2.2 AA contrast across all 4 skins while open.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const state = await readDropdownAffordance(nav);
        expect({ skin, theme, singleLine: state.hintSingleLine, hasBottom: state.hasFadeBottom }).toEqual({
          skin,
          theme,
          singleLine: true,
          hasBottom: true,
        });
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 3. Scroll mid-list: both top and bottom fades render, footer updates, and outer dropdown height does not jump.
    const midPos = await scrollMenuTo(list, 150);
    expect(midPos.scrollTop).toBeGreaterThan(100);
    await settle(page);
    const atMid = await readDropdownAffordance(nav);
    expect(atMid.hasFadeTop).toBe(true);
    expect(atMid.hasFadeBottom).toBe(true);
    expect(atMid.hintText).toMatch(/^Scroll · \d+ more lens(es)? \d+\u2013\d+ of 12$/);
    expect(atMid.hintSingleLine).toBe(true);
    expect(Math.abs(atMid.navHeight - atTop.navHeight)).toBeLessThanOrEqual(1);

    // 4. Scroll to bottom: bottom fade clears, top fade remains, footer switches to Scroll up without height jump.
    const bottomPos = await scrollMenuTo(list, 10_000);
    expect(bottomPos.scrollTop).toBeGreaterThan(200);
    await settle(page);
    const atBottom = await readDropdownAffordance(nav);
    expect(atBottom.hasFadeTop).toBe(true);
    expect(atBottom.hasFadeBottom).toBe(false);
    expect(atBottom.hintText).toMatch(/^Scroll up · \d+ lens(es)? \d+\u201312 of 12$/);
    expect(atBottom.hintSingleLine).toBe(true);
    expect(Math.abs(atBottom.navHeight - atTop.navHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 5. Return to top and verify keyboard Tab scrolls down through below-the-fold lenses while keeping
    //    the focus ring inside the scroll viewport and updating fades/footer synchronously all the way to Drift.
    await scrollMenuTo(list, 0);
    await settle(page);
    await nav.getByRole("button").first().focus();
    for (let step = 0; step < 11; step += 1) {
      await page.keyboard.press("Tab");
      await settle(page);
    }
    const focusedClearance = await list.evaluate((el) => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement) || !el.contains(active)) return null;
      const listRect = el.getBoundingClientRect();
      const btnRect = active.getBoundingClientRect();
      return {
        label: active.innerText.replace(/\s+/g, " ").trim(),
        scrollTop: el.scrollTop,
        insideTop: btnRect.top >= listRect.top - 1,
        insideBottom: btnRect.bottom <= listRect.bottom + 1,
      };
    });
    expect(focusedClearance).not.toBeNull();
    expect(focusedClearance!.label).toContain("Drift");
    expect(focusedClearance!.scrollTop).toBeGreaterThan(200);
    expect(focusedClearance!.insideTop).toBe(true);
    expect(focusedClearance!.insideBottom).toBe(true);
    const afterTab = await readDropdownAffordance(nav);
    expect(afterTab.hasFadeTop).toBe(true);
    expect(afterTab.hasFadeBottom).toBe(false);
    expect(afterTab.hintText).toMatch(/^Scroll up · \d+ lens(es)? \d+\u201312 of 12$/);

    // 6. Select the keyboard-focused below-the-fold lens (Drift) via Enter and verify the dropdown closes.
    await page.keyboard.press("Enter");
    await settle(page);
    await nav.waitFor({ state: "hidden" });
    expect(await trigger.innerText()).toContain("Ask · Drift (12 lenses)");
    await close(page);

    // 7. Laptop 1024x768 also shows the open dropdown affordance cleanly with zero defects.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    await laptopAsk.locator("button[aria-expanded]").click();
    await settle(laptop);
    const laptopNav = laptopAsk.getByRole("navigation", { name: "All graph questions" });
    const laptopState = await readDropdownAffordance(laptopNav);
    expect(laptopState.hasFadeBottom).toBe(true);
    expect(laptopState.hintText).toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(laptopState.hintSingleLine).toBe(true);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);
  }, SLOW);

  // admits: integration: mobile touch overlay AskPanel dropdown overflow geometry, fade/footer transitions, zero height jump, and watch/checkPage/axeDefects at 375x812 exist only in a mobile browser.
  test("phone touch AskPanel lens dropdown communicates remaining lenses below the fold via scroll fade and pinned footer within 375px viewport and updates cleanly across scroll and lens selection", async () => {
    const page = await open(PHONE, true);
    await page.getByRole("button", { name: /^Ask/ }).tap();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const trigger = ask.locator("button[aria-expanded]");
    await ask.getByRole("button", { name: "Trust", exact: true }).tap();
    await settle(page);
    await trigger.tap();
    await settle(page);

    const nav = ask.getByRole("navigation", { name: "All graph questions" });
    const list = nav.locator("[data-slot='ask-menu-list']");
    await nav.waitFor({ state: "visible" });

    // 1. At top on 375x812 phone: bottom fade visible, top fade absent, footer communicates 7 remaining lenses.
    const atTop = await readDropdownAffordance(nav);
    expect(atTop.buttonCount).toBe(12);
    expect(atTop.scrollHeight).toBeGreaterThan(atTop.clientHeight + 100);
    expect(atTop.hasFadeTop).toBe(false);
    expect(atTop.hasFadeBottom).toBe(true);
    expect(atTop.hintText).toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(atTop.hintSingleLine).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // Close and reopen once so the open-at-top state is captured on film before scrolling down.
    await trigger.tap();
    await settle(page);
    await nav.waitFor({ state: "hidden" });
    await trigger.tap();
    await settle(page);
    await nav.waitFor({ state: "visible" });

    // 2. Scroll to mid-list and bottom on mobile: fades toggle cleanly, counter updates, and height stays stable.
    await scrollMenuTo(list, 150);
    await settle(page);
    const atMid = await readDropdownAffordance(nav);
    expect(atMid.hasFadeTop).toBe(true);
    expect(atMid.hasFadeBottom).toBe(true);
    expect(atMid.hintText).toMatch(/^Scroll · \d+ more lens(es)? \d+\u2013\d+ of 12$/);
    expect(atMid.hintText).not.toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(atMid.hintSingleLine).toBe(true);
    expect(Math.abs(atMid.navHeight - atTop.navHeight)).toBeLessThanOrEqual(1);

    await scrollMenuTo(list, 10_000);
    await settle(page);
    const atBottom = await readDropdownAffordance(nav);
    expect(atBottom.hasFadeTop).toBe(true);
    expect(atBottom.hasFadeBottom).toBe(false);
    expect(atBottom.hintText).toMatch(/^Scroll up · \d+ lens(es)? \d+\u201312 of 12$/);
    expect(atBottom.hintSingleLine).toBe(true);
    expect(Math.abs(atBottom.navHeight - atTop.navHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 3. Tap a below-the-fold lens (Drift) on mobile and confirm menu closes cleanly.
    await nav.getByRole("button", { name: /Drift/ }).tap();
    await settle(page);
    await nav.waitFor({ state: "hidden" });
    expect(await trigger.innerText()).toContain("Ask · Drift (12 lenses)");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: React flushSync ordering relative to Blink scroll-event-to-rAF paint, CDP touch drag, and zero-warning console lifecycle exist only in a real browser.
  test("phone and desktop AskPanel lens dropdown synchronize footer counter and edge fades in the same animation frame as scrollIntoView, programmatic scroll, and touch drag", async () => {
    // 1. Phone 375x812: scrollIntoView to Reach (lenses 4-8/4-9 Custody..Path) updates footer and fades in the same animation frame.
    const phone = await open(PHONE, true);
    const phoneErrors: string[] = [];
    phone.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") phoneErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    phone.on("pageerror", (err) => phoneErrors.push(`pageerror: ${err.message}`));

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await settle(phone);
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    const trigger = ask.locator("button[aria-expanded]");
    await trigger.tap();
    await settle(phone);

    const nav = ask.getByRole("navigation", { name: "All graph questions" });
    const list = nav.locator("[data-slot='ask-menu-list']");
    await nav.waitFor({ state: "visible" });
    expect((await readDropdownAffordance(nav)).hintText).toBe("Scroll · 7 more lenses 1\u20135 of 12");

    const sameFramePhone = await nav.evaluate(async (el) => {
      const scroller = el.querySelector<HTMLElement>("[data-slot='ask-menu-list']")!;
      const reachBtn = [...el.querySelectorAll<HTMLButtonElement>("[data-slot='ask-menu-item']")].find((b) =>
        b.textContent?.includes("Reach"),
      )!;
      return new Promise<{
        readonly scrollTop: number;
        readonly hasFadeTop: boolean;
        readonly hasFadeBottom: boolean;
        readonly hintText: string | null;
      }>((resolve) => {
        scroller.addEventListener(
          "scroll",
          () => {
            requestAnimationFrame(() => {
              const fadeTop = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-top']");
              const fadeBottom = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-bottom']");
              const hint = el.querySelector<HTMLElement>("[data-slot='ask-menu-scroll-hint']");
              resolve({
                scrollTop: Math.round(scroller.scrollTop),
                hasFadeTop: fadeTop !== null && fadeTop.getBoundingClientRect().height > 0,
                hasFadeBottom: fadeBottom !== null && fadeBottom.getBoundingClientRect().height > 0,
                hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
              });
            });
          },
          { once: true },
        );
        reachBtn.scrollIntoView({ block: "center" });
      });
    });
    expect(sameFramePhone.scrollTop).toBeGreaterThan(100);
    expect(sameFramePhone.hasFadeTop).toBe(true);
    expect(sameFramePhone.hasFadeBottom).toBe(true);
    expect(sameFramePhone.hintText).toMatch(/^Scroll · [34] more lenses 4\u2013[89] of 12$/);
    expect(sameFramePhone.hintText).not.toBe("Scroll · 7 more lenses 1\u20135 of 12");

    // 2. Real touch drag on phone synchronizes footer counter and top fade immediately.
    await scrollMenuTo(list, 0);
    await settle(phone);
    const listBox = await list.boundingBox();
    expect(listBox).not.toBeNull();
    const cdp = await phone.context().newCDPSession(phone);
    const cx = Math.round(listBox!.x + listBox!.width / 2);
    const startY = Math.round(listBox!.y + listBox!.height - 30);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: startY, id: 1 }] });
    for (let step = 1; step <= 8; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: cx, y: startY - step * 18, id: 1 }],
      });
      await phone.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const afterTouch = await readDropdownAffordance(nav);
    expect(afterTouch.scrollTop).toBeGreaterThan(80);
    expect(afterTouch.hasFadeTop).toBe(true);
    expect(afterTouch.hintText).toMatch(/^Scroll · \d+ more lens(es)? \d+\u2013\d+ of 12$/);
    expect(afterTouch.hintText).not.toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(afterTouch.hintSingleLine).toBe(true);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    // 3. Reopen and tap below-the-fold Reach immediately (matching automated/fast touch flow): same-frame scroll never paints 1-5 of 12.
    await trigger.tap();
    await nav.waitFor({ state: "hidden" });
    await trigger.tap();
    await nav.waitFor({ state: "visible" });
    const tapScrollPromise = captureSameFrameOnScroll(nav);
    await nav.getByRole("button", { name: /Reach/ }).tap();
    const tapScrollState = await tapScrollPromise;
    expect(tapScrollState.scrollTop).toBeGreaterThan(100);
    expect(tapScrollState.hasFadeTop).toBe(true);
    expect(tapScrollState.hintText).toMatch(/^Scroll · [34] more lenses 4\u2013[89] of 12$/);
    await nav.waitFor({ state: "hidden" });
    expect(await trigger.innerText()).toContain("Ask · Reach (12 lenses)");
    expect(phoneErrors).toEqual([]);
    await close(phone);

    // 4. Desktop 1280x840: programmatic scroll updates footer counter and top fade in the same animation frame.
    const desktop = await open(DESKTOP, true);
    const desktopErrors: string[] = [];
    desktop.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") desktopErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    desktop.on("pageerror", (err) => desktopErrors.push(`pageerror: ${err.message}`));

    const dAsk = desktop.getByRole("complementary", { name: "Ask the graph" });
    await dAsk.locator("button[aria-expanded]").click();
    await settle(desktop);
    const dNav = dAsk.getByRole("navigation", { name: "All graph questions" });
    await dNav.waitFor({ state: "visible" });

    const sameFrameDesktop = await dNav.evaluate(async (el) => {
      const scroller = el.querySelector<HTMLElement>("[data-slot='ask-menu-list']")!;
      return new Promise<{
        readonly scrollTop: number;
        readonly hasFadeTop: boolean;
        readonly hasFadeBottom: boolean;
        readonly hintText: string | null;
      }>((resolve) => {
        scroller.addEventListener(
          "scroll",
          () => {
            requestAnimationFrame(() => {
              const fadeTop = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-top']");
              const fadeBottom = el.querySelector<HTMLElement>("[data-slot='ask-menu-fade-bottom']");
              const hint = el.querySelector<HTMLElement>("[data-slot='ask-menu-scroll-hint']");
              resolve({
                scrollTop: Math.round(scroller.scrollTop),
                hasFadeTop: fadeTop !== null && fadeTop.getBoundingClientRect().height > 0,
                hasFadeBottom: fadeBottom !== null && fadeBottom.getBoundingClientRect().height > 0,
                hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
              });
            });
          },
          { once: true },
        );
        scroller.scrollTop = 150;
      });
    });
    expect(sameFrameDesktop.scrollTop).toBeGreaterThan(100);
    expect(sameFrameDesktop.hasFadeTop).toBe(true);
    expect(sameFrameDesktop.hasFadeBottom).toBe(true);
    expect(sameFrameDesktop.hintText).toMatch(/^Scroll · \d+ more lens(es)? \d+\u2013\d+ of 12$/);
    expect(sameFrameDesktop.hintText).not.toBe("Scroll · 7 more lenses 1\u20135 of 12");
    expect(desktopErrors).toEqual([]);
    await close(desktop);
  }, SLOW);
});

/**
 * Disjoint browser regression suite for GraphLab `CommandJump` `JumpResultsMenu` scroll affordance:
 * verifies opening `<ComboboxList aria-label="Jump results">` renders a bottom token scroll fade and
 * pinned overflow status bar showing remaining results and visible slice above the keybind footer,
 * updates fades and status live across mid-scroll, scroll-end, ArrowDown/ArrowUp navigation, query
 * filtering, and close/reopen with zero outer height jump, and passes `watch`, `checkPage`, and
 * `axe-core` WCAG 2.2 AA across desktop, laptop, phone, and all four skins.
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

async function scrollListTo(list: Locator, top: number): Promise<{ readonly scrollTop: number; readonly maxScroll: number }> {
  return list.evaluate((el, target) => {
    el.scrollTop = target;
    return { scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight };
  }, top);
}

async function readJumpAffordance(content: Locator) {
  return content.evaluate((el) => {
    const list = el.querySelector<HTMLElement>("[role='listbox']");
    const fadeTop = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-top']");
    const fadeBottom = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-bottom']");
    const hint = el.querySelector<HTMLElement>("[data-slot='jump-menu-scroll-hint']");
    const footer = el.querySelector<HTMLElement>("[data-slot='jump-menu-footer']");
    const contentRect = el.getBoundingClientRect();

    const [hintSingleLine, footerSingleLine] = [hint, footer].map((bar) => {
      if (bar === null) return false;
      const barRect = bar.getBoundingClientRect();
      const spans = [...bar.querySelectorAll<HTMLElement>(":scope > span")];
      return (
        barRect.height <= 36 &&
        spans.every((span) => {
          const r = span.getBoundingClientRect();
          return r.left >= barRect.left - 0.5 && r.right <= barRect.right + 0.5 && r.height <= 24;
        })
      );
    });

    return {
      contentHeight: Math.round(contentRect.height),
      contentLeft: Math.round(contentRect.left),
      contentRight: Math.round(contentRect.right),
      clientHeight: list?.clientHeight ?? 0,
      scrollHeight: list?.scrollHeight ?? 0,
      scrollTop: list?.scrollTop ?? 0,
      optionCount: list?.querySelectorAll("[role='option']").length ?? 0,
      hasFadeTop: fadeTop !== null && fadeTop.getBoundingClientRect().height > 0,
      hasFadeBottom: fadeBottom !== null && fadeBottom.getBoundingClientRect().height > 0,
      hintText: hint?.innerText.replace(/\s+/g, " ").trim() ?? null,
      hintSingleLine: hintSingleLine ?? false,
      footerVisible: footer !== null && footer.getBoundingClientRect().height > 0,
      footerText: footer && footer.getBoundingClientRect().height > 0 ? footer.innerText.replace(/\s+/g, " ").trim() : null,
      footerSingleLine: footerSingleLine ?? false,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab CommandJump JumpResultsMenu scroll affordance in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live top-layer :popover-open geometry, ResizeObserver and filter-mutation sync, token gradient fade paint, ArrowDown/ArrowUp scroll-padding clearance, single-line footer fit, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop and laptop CommandJump renders bottom scroll fade and remaining-result footer cue, syncs across scroll, ArrowDown/ArrowUp, filtering, and reopen without height jump, and passes watch/checkPage/axe across all four skins", async () => {
    const page = await open(DESKTOP, true);
    const input = page.getByRole("combobox", { name: "Jump to node or root" });
    const listbox = page.getByRole("listbox", { name: "Jump results" });
    const content = page.locator("[data-slot='combobox-content']");

    await input.click();
    await listbox.waitFor({ state: "visible" });
    await settle(page);

    // 1. At top: bottom fade visible, top fade absent, pinned scroll hint reports remaining results above keybind footer.
    const atTop = await readJumpAffordance(content);
    expect(atTop.optionCount).toBe(15);
    expect(atTop.scrollHeight).toBeGreaterThan(atTop.clientHeight + 80);
    expect(atTop.scrollTop).toBe(0);
    expect(atTop.hasFadeTop).toBe(false);
    expect(atTop.hasFadeBottom).toBe(true);
    expect(atTop.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(atTop.hintSingleLine).toBe(true);
    expect(atTop.footerText).toBe("↵ walk ⇧↵ inspect");
    expect(atTop.footerSingleLine).toBe(true);

    // 2. Verify clean layout, single-line bars, and WCAG 2.2 AA contrast across all 4 skins while open.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const state = await readJumpAffordance(content);
        expect({
          skin,
          theme,
          hintSingleLine: state.hintSingleLine,
          footerSingleLine: state.footerSingleLine,
          hasBottom: state.hasFadeBottom,
        }).toEqual({
          skin,
          theme,
          hintSingleLine: true,
          footerSingleLine: true,
          hasBottom: true,
        });
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 3. Scroll mid-list: both top and bottom fades render, hint updates, and outer popup height stays stable.
    const midPos = await scrollListTo(listbox, 60);
    expect(midPos.scrollTop).toBeGreaterThan(40);
    await settle(page);
    const atMid = await readJumpAffordance(content);
    expect(atMid.hasFadeTop).toBe(true);
    expect(atMid.hasFadeBottom).toBe(true);
    expect(atMid.hintText).toMatch(/^Scroll · \d+ more results? \d+\u2013\d+ of 15$/);
    expect(atMid.hintSingleLine).toBe(true);
    expect(Math.abs(atMid.contentHeight - atTop.contentHeight)).toBeLessThanOrEqual(1);

    // 4. Scroll to bottom: bottom fade clears, top fade stays, hint switches to Scroll up without height jump.
    const bottomPos = await scrollListTo(listbox, 10_000);
    expect(bottomPos.scrollTop).toBeGreaterThan(80);
    await settle(page);
    const atBottom = await readJumpAffordance(content);
    expect(atBottom.hasFadeTop).toBe(true);
    expect(atBottom.hasFadeBottom).toBe(false);
    expect(atBottom.hintText).toMatch(/^Scroll up · \d+ results? \d+\u201315 of 15$/);
    expect(atBottom.hintSingleLine).toBe(true);
    expect(Math.abs(atBottom.contentHeight - atTop.contentHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 5. Return to top and walk all the way down via ArrowDown, then back up via ArrowUp: highlighted option stays
    //    inside the scroll viewport, top fade never dims Whole estate while 1–11 of 15 is shown, and fades/hint
    //    stay synchronized at both ends.
    await scrollListTo(listbox, 0);
    await settle(page);
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press("ArrowDown");
      await settle(page);
      if (step === 8) {
        const atTenth = await readJumpAffordance(content);
        expect(atTenth.scrollTop).toBe(0);
        expect(atTenth.hasFadeTop).toBe(false);
        expect(atTenth.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
      }
    }
    const afterDown = await listbox.evaluate((el) => {
      const hi = el.querySelector<HTMLElement>("[data-highlighted]");
      if (hi === null) return null;
      const listRect = el.getBoundingClientRect();
      const hiRect = hi.getBoundingClientRect();
      return {
        label: hi.innerText.replace(/\s+/g, " ").trim(),
        scrollTop: el.scrollTop,
        insideTop: hiRect.top >= listRect.top - 1,
        insideBottom: hiRect.bottom <= listRect.bottom + 1,
      };
    });
    expect(afterDown).not.toBeNull();
    expect(afterDown!.label).toContain("JWT_SIGNING_PRIVATE_KEY");
    expect(afterDown!.scrollTop).toBeGreaterThan(80);
    expect(afterDown!.insideTop).toBe(true);
    expect(afterDown!.insideBottom).toBe(true);
    const downAffordance = await readJumpAffordance(content);
    expect(downAffordance.hasFadeTop).toBe(true);
    expect(downAffordance.hasFadeBottom).toBe(false);
    expect(downAffordance.hintText).toMatch(/^Scroll up · \d+ results? \d+\u201315 of 15$/);

    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press("ArrowUp");
      await settle(page);
      if (step === 12) {
        const atSecond = await readJumpAffordance(content);
        expect(atSecond.scrollTop).toBe(0);
        expect(atSecond.hasFadeTop).toBe(false);
        expect(atSecond.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
      }
    }
    const upAffordance = await readJumpAffordance(content);
    expect(upAffordance.scrollTop).toBe(0);
    expect(upAffordance.hasFadeTop).toBe(false);
    expect(upAffordance.hasFadeBottom).toBe(true);
    expect(upAffordance.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");

    // 6. Filtering down to a short list hides fades and scroll hint; clearing restores overflow affordances.
    await input.fill("auth");
    await settle(page);
    const filtered = await readJumpAffordance(content);
    expect(filtered.optionCount).toBe(3);
    expect(filtered.hasFadeTop).toBe(false);
    expect(filtered.hasFadeBottom).toBe(false);
    expect(filtered.hintText).toBeNull();
    expect(filtered.footerText).toBe("↵ walk ⇧↵ inspect");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await input.fill("");
    await settle(page);
    const restored = await readJumpAffordance(content);
    expect(restored.optionCount).toBe(15);
    expect(restored.hasFadeTop).toBe(false);
    expect(restored.hasFadeBottom).toBe(true);
    expect(restored.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");

    // 7. Close while scrolled to bottom and reopen: scroll affordance resets cleanly to top state.
    await scrollListTo(listbox, 10_000);
    await settle(page);
    await page.keyboard.press("Escape");
    await listbox.waitFor({ state: "hidden" });
    await settle(page);
    await input.click();
    await listbox.waitFor({ state: "visible" });
    await settle(page);
    const reopened = await readJumpAffordance(content);
    expect(reopened.scrollTop).toBe(0);
    expect(reopened.hasFadeTop).toBe(false);
    expect(reopened.hasFadeBottom).toBe(true);
    expect(reopened.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
    await page.keyboard.press("Escape");
    await listbox.waitFor({ state: "hidden" });
    await close(page);

    // 8. Laptop 1024x768 also shows the open CommandJump scroll affordance cleanly with zero defects.
    const laptop = await open(LAPTOP, true);
    const laptopInput = laptop.getByRole("combobox", { name: "Jump to node or root" });
    const laptopList = laptop.getByRole("listbox", { name: "Jump results" });
    const laptopContent = laptop.locator("[data-slot='combobox-content']");
    await laptopInput.click();
    await laptopList.waitFor({ state: "visible" });
    await settle(laptop);
    const laptopState = await readJumpAffordance(laptopContent);
    expect(laptopState.hasFadeTop).toBe(false);
    expect(laptopState.hasFadeBottom).toBe(true);
    expect(laptopState.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(laptopState.hintSingleLine).toBe(true);
    expect(laptopState.footerSingleLine).toBe(true);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await laptop.keyboard.press("Escape");
    await laptopList.waitFor({ state: "hidden" });
    await close(laptop);
  }, SLOW);

  // admits: integration: mobile 375x812 touch CommandJump popover overflow geometry, fade/footer transitions across scroll and filter, zero height jump, and watch/checkPage/axeDefects exist only in a mobile browser.
  test("phone touch CommandJump communicates remaining results below the fold via scroll fade and pinned footer within 375px viewport and updates cleanly across scroll, filtering, and selection", async () => {
    const page = await open(PHONE, true);
    const input = page.getByRole("combobox", { name: "Jump to node or root" });
    const listbox = page.getByRole("listbox", { name: "Jump results" });
    const content = page.locator("[data-slot='combobox-content']");

    await input.tap();
    await listbox.waitFor({ state: "visible" });
    await settle(page);

    // 1. At top on 375x812 phone: fits strictly within 375px, bottom fade visible, single-line hint, desktop shortcuts hidden.
    const atTop = await readJumpAffordance(content);
    expect(atTop.contentLeft).toBeGreaterThanOrEqual(0);
    expect(atTop.contentRight).toBeLessThanOrEqual(375);
    expect(atTop.optionCount).toBe(15);
    expect(atTop.scrollHeight).toBeGreaterThan(atTop.clientHeight + 80);
    expect(atTop.hasFadeTop).toBe(false);
    expect(atTop.hasFadeBottom).toBe(true);
    expect(atTop.hintText).toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(atTop.hintSingleLine).toBe(true);
    expect(atTop.footerVisible).toBe(false);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 2. Mid-scroll and scroll-end on mobile: fades toggle cleanly, counter updates, and popup height stays stable.
    await scrollListTo(listbox, 60);
    await settle(page);
    const atMid = await readJumpAffordance(content);
    expect(atMid.hasFadeTop).toBe(true);
    expect(atMid.hasFadeBottom).toBe(true);
    expect(atMid.hintText).toMatch(/^Scroll · \d+ more results? \d+\u2013\d+ of 15$/);
    expect(atMid.hintText).not.toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(atMid.hintSingleLine).toBe(true);
    expect(Math.abs(atMid.contentHeight - atTop.contentHeight)).toBeLessThanOrEqual(1);

    await scrollListTo(listbox, 10_000);
    await settle(page);
    const atBottom = await readJumpAffordance(content);
    expect(atBottom.hasFadeTop).toBe(true);
    expect(atBottom.hasFadeBottom).toBe(false);
    expect(atBottom.hintText).toMatch(/^Scroll up · \d+ results? \d+\u201315 of 15$/);
    expect(atBottom.hintSingleLine).toBe(true);
    expect(Math.abs(atBottom.contentHeight - atTop.contentHeight)).toBeLessThanOrEqual(1);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 3. Filtering down on mobile hides fades/hint; clearing restores overflow affordance before selecting a bottom candidate.
    await input.fill("auth");
    await settle(page);
    const filtered = await readJumpAffordance(content);
    expect(filtered.optionCount).toBe(3);
    expect(filtered.hasFadeTop).toBe(false);
    expect(filtered.hasFadeBottom).toBe(false);
    expect(filtered.hintText).toBeNull();

    await input.fill("");
    await settle(page);
    await scrollListTo(listbox, 10_000);
    await settle(page);
    await listbox.getByRole("option", { name: /JWT_SIGNING_PRIVATE_KEY/ }).tap();
    await listbox.waitFor({ state: "hidden" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await inspector.locator("h2").first().innerText()).toBe("JWT_SIGNING_PRIVATE_KEY");
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    expect(await input.getAttribute("placeholder")).toBe("JWT_SIGNING_PRIVATE_KEY");
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: live top-layer :popover-open ComboboxList same-frame scroll-to-rAF counter and fade sync on phone and desktop exists only in a real browser.
  test("phone and desktop CommandJump JumpResultsMenu synchronize footer counter and edge fades in the same animation frame as scrollIntoView and programmatic scroll", async () => {
    const phone = await open(PHONE, true);
    const phoneErrors: string[] = [];
    phone.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") phoneErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    phone.on("pageerror", (err) => phoneErrors.push(`pageerror: ${err.message}`));

    await phone.getByRole("combobox", { name: "Jump to node or root" }).tap();
    const listbox = phone.getByRole("listbox", { name: "Jump results" });
    const content = phone.locator("[data-slot='combobox-content']");
    await listbox.waitFor({ state: "visible" });
    await settle(phone);

    const sameFrameBottom = await content.evaluate(async (el) => {
      const list = el.querySelector<HTMLElement>("[role='listbox']")!;
      const jwtOption = [...list.querySelectorAll<HTMLElement>("[role='option']")].find((opt) =>
        opt.textContent?.includes("JWT_SIGNING_PRIVATE_KEY"),
      )!;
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
              const fadeTop = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-top']");
              const fadeBottom = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-bottom']");
              const hint = el.querySelector<HTMLElement>("[data-slot='jump-menu-scroll-hint']");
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
        jwtOption.scrollIntoView({ block: "center" });
      });
    });
    expect(sameFrameBottom.scrollTop).toBeGreaterThan(80);
    expect(sameFrameBottom.hasFadeTop).toBe(true);
    expect(sameFrameBottom.hasFadeBottom).toBe(false);
    expect(sameFrameBottom.hintText).toMatch(/^Scroll up · \d+ results? \d+\u201315 of 15$/);

    await scrollListTo(listbox, 0);
    await settle(phone);
    const sameFrameMid = await content.evaluate(async (el) => {
      const list = el.querySelector<HTMLElement>("[role='listbox']")!;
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
              const fadeTop = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-top']");
              const fadeBottom = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-bottom']");
              const hint = el.querySelector<HTMLElement>("[data-slot='jump-menu-scroll-hint']");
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
        list.scrollTop = 60;
      });
    });
    expect(sameFrameMid.scrollTop).toBeGreaterThan(40);
    expect(sameFrameMid.hasFadeTop).toBe(true);
    expect(sameFrameMid.hasFadeBottom).toBe(true);
    expect(sameFrameMid.hintText).toMatch(/^Scroll · \d+ more results? \d+\u2013\d+ of 15$/);
    expect(sameFrameMid.hintText).not.toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(phoneErrors).toEqual([]);
    await close(phone);

    const desktop = await open(DESKTOP, true);
    const desktopErrors: string[] = [];
    desktop.on("console", (msg) => {
      if (msg.type() === "error" || msg.type() === "warning") desktopErrors.push(`${msg.type()}: ${msg.text()}`);
    });
    desktop.on("pageerror", (err) => desktopErrors.push(`pageerror: ${err.message}`));

    await desktop.getByRole("combobox", { name: "Jump to node or root" }).click();
    const dList = desktop.getByRole("listbox", { name: "Jump results" });
    const dContent = desktop.locator("[data-slot='combobox-content']");
    await dList.waitFor({ state: "visible" });
    await settle(desktop);

    const sameFrameDesktop = await dContent.evaluate(async (el) => {
      const list = el.querySelector<HTMLElement>("[role='listbox']")!;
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
              const fadeTop = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-top']");
              const fadeBottom = el.querySelector<HTMLElement>("[data-slot='jump-menu-fade-bottom']");
              const hint = el.querySelector<HTMLElement>("[data-slot='jump-menu-scroll-hint']");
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
        list.scrollTop = 60;
      });
    });
    expect(sameFrameDesktop.scrollTop).toBeGreaterThan(40);
    expect(sameFrameDesktop.hasFadeTop).toBe(true);
    expect(sameFrameDesktop.hasFadeBottom).toBe(true);
    expect(sameFrameDesktop.hintText).toMatch(/^Scroll · \d+ more results? \d+\u2013\d+ of 15$/);
    expect(sameFrameDesktop.hintText).not.toBe("Scroll · 4 more results 1\u201311 of 15");
    expect(desktopErrors).toEqual([]);
    await close(desktop);
  }, SLOW);
});

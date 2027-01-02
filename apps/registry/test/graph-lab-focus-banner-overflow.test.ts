/**
 * Disjoint browser regression suite for GraphLab `FocusBanner` horizontal containment:
 * verifies that pinning an Ask row with a long label (such as `govern`'s
 * `Calls without trust_anchors or open.because`) keeps `FocusBanner` strictly inside
 * `[12, 363]` on a `375x812` phone viewport (and `[12, 308]` on `320x568`), clips the label
 * cleanly with ellipsis while keeping `Frame` and `Clear` controls unclipped, keeps short
 * labels compact and centered, preserves the `28rem` (`448px`) desktop cap with its `detail`
 * figure, and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all four skins.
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
const NARROW_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const LONG_GOVERN_LABEL = "Calls without trust_anchors or open.because";

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE | typeof NARROW_PHONE;

type BoxMetrics = {
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
};

type BannerGeometry = {
  readonly viewportWidth: number;
  readonly wrapper: BoxMetrics;
  readonly banner: BoxMetrics;
  readonly label: BoxMetrics & {
    readonly text: string;
    readonly scrollWidth: number;
    readonly clientWidth: number;
    readonly textOverflow: string;
    readonly overflowX: string;
  };
  readonly detailVisible: boolean;
  readonly detailText: string | null;
  readonly frame: BoxMetrics & { readonly scrollWidth: number; readonly clientWidth: number };
  readonly clear: BoxMetrics;
};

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

async function open(viewport: ViewportSpec, track = true): Promise<Page> {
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

async function chooseLens(ask: Locator, label: RegExp, touch: boolean): Promise<void> {
  const trigger = ask.locator("button[aria-expanded]");
  if (touch) await trigger.tap();
  else await trigger.click();
  const item = ask.getByRole("navigation", { name: "All graph questions" }).getByRole("button", { name: label });
  if (touch) await item.tap();
  else await item.click();
}

async function readBannerGeometry(page: Page): Promise<BannerGeometry> {
  return page.evaluate((): BannerGeometry => {
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    if (!clearBtn) throw new Error("missing Clear focus button");
    const banner = clearBtn.closest<HTMLElement>("div.pointer-events-auto");
    if (!banner || !banner.parentElement) throw new Error("missing FocusBanner container");
    const wrapper = banner.parentElement;
    const labelEl = banner.querySelector<HTMLElement>("span.truncate");
    const frameBtn = banner.querySelector<HTMLButtonElement>("button[title='Frame highlighted nodes']");
    if (!labelEl || !frameBtn) throw new Error("missing FocusBanner label or Frame button");
    const detailEl = [...banner.querySelectorAll<HTMLElement>("span")].find(
      (el) => el !== labelEl && el.getAttribute("aria-hidden") !== "true",
    );
    const labelStyle = getComputedStyle(labelEl);
    const wr = wrapper.getBoundingClientRect();
    const br = banner.getBoundingClientRect();
    const lr = labelEl.getBoundingClientRect();
    const fr = frameBtn.getBoundingClientRect();
    const cr = clearBtn.getBoundingClientRect();
    const detailRect = detailEl ? detailEl.getBoundingClientRect() : null;
    return {
      viewportWidth: document.documentElement.clientWidth,
      wrapper: { left: wr.left, right: wr.right, width: wr.width, height: wr.height },
      banner: { left: br.left, right: br.right, width: br.width, height: br.height },
      label: {
        left: lr.left,
        right: lr.right,
        width: lr.width,
        height: lr.height,
        text: labelEl.textContent?.trim() ?? "",
        scrollWidth: labelEl.scrollWidth,
        clientWidth: labelEl.clientWidth,
        textOverflow: labelStyle.textOverflow,
        overflowX: labelStyle.overflowX,
      },
      detailVisible: Boolean(detailRect && detailRect.width > 0 && detailRect.height > 0),
      detailText: detailEl?.textContent?.trim() ?? null,
      frame: {
        left: fr.left,
        right: fr.right,
        width: fr.width,
        height: fr.height,
        scrollWidth: frameBtn.scrollWidth,
        clientWidth: frameBtn.clientWidth,
      },
      clear: { left: cr.left, right: cr.right, width: cr.width, height: cr.height },
    };
  });
}

function expectContainedControls(g: BannerGeometry): void {
  expect(g.banner.left).toBeGreaterThanOrEqual(g.wrapper.left - 0.5);
  expect(g.banner.right).toBeLessThanOrEqual(g.wrapper.right + 0.5);
  expect(g.frame.left).toBeGreaterThanOrEqual(g.label.right - 0.5);
  expect(g.frame.right).toBeLessThanOrEqual(g.banner.right + 0.5);
  expect(g.frame.scrollWidth).toBeLessThanOrEqual(g.frame.clientWidth + 1);
  expect(g.clear.left).toBeGreaterThanOrEqual(g.frame.right - 0.5);
  expect(g.clear.right).toBeLessThanOrEqual(g.banner.right + 0.5);
}

describe.skipIf(browser === undefined)("GraphLab FocusBanner horizontal containment in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: real Chromium flexbox shrinking, skin font metrics, text-overflow ellipsis clipping, touch tap flow on /graph-lab, watch/checkPage viewport bounds, and axe-core WCAG 2.2 AA contrast exist only in a real browser.
  test("phone 375x812 and 320x568 viewports keep FocusBanner strictly inside horizontal inset bounds with ellipsis clipping across all skins and Rings layout", async () => {
    const phone = await open(PHONE, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Unstated/, true);
    await ask.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);

    // Verify exact [12, 363] containment, ellipsis truncation, and unclipped controls across every skin and register.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(phone, skin, theme);
        const geo = await readBannerGeometry(phone);
        expect(geo.label.text).toBe(LONG_GOVERN_LABEL);
        expect(geo.banner.left).toBeGreaterThanOrEqual(12);
        expect(geo.banner.right).toBeLessThanOrEqual(363);
        expect(geo.label.textOverflow).toBe("ellipsis");
        expect(geo.label.overflowX).toBe("hidden");
        expect(geo.label.scrollWidth).toBeGreaterThan(geo.label.clientWidth);
        expect(geo.detailVisible).toBe(false);
        expectContainedControls(geo);
        expect({ skin, theme, defects: await checkPage(phone, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(phone) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(phone, "sibylline", "light");

    // Frame button remains tappable and switching to Rings layout preserves FocusBanner bounds.
    await phone.getByRole("button", { name: "Frame", exact: true }).tap();
    await settle(phone);
    const framed = await readBannerGeometry(phone);
    expect(framed.banner.left).toBeGreaterThanOrEqual(12);
    expect(framed.banner.right).toBeLessThanOrEqual(363);
    expectContainedControls(framed);

    await phone.getByRole("button", { name: "Controls", exact: true }).tap();
    await phone.getByRole("radio", { name: "Rings" }).tap();
    await phone.getByRole("button", { name: "Hide", exact: true }).tap();
    await settle(phone);
    const rings = await readBannerGeometry(phone);
    expect(rings.banner.left).toBeGreaterThanOrEqual(12);
    expect(rings.banner.right).toBeLessThanOrEqual(363);
    expectContainedControls(rings);
    expect(await checkPage(phone, CORNERS)).toEqual([]);

    // Short Ask row labels stay compact and centered rather than stretching to full width.
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "hidden" });
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Overview/, true);
    await ask.getByRole("button", { name: /^Services/ }).first().tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);
    const shortGeo = await readBannerGeometry(phone);
    expect(shortGeo.banner.left).toBeGreaterThan(24);
    expect(shortGeo.banner.right).toBeLessThan(351);
    expect(shortGeo.banner.width).toBeLessThan(320);
    expect(Math.abs(shortGeo.banner.left - (375 - shortGeo.banner.right))).toBeLessThanOrEqual(2);
    expectContainedControls(shortGeo);
    await close(phone);

    // Narrower 320x568 phone viewport stays strictly inside [12, 308].
    const narrow = await open(NARROW_PHONE, true);
    await narrow.getByRole("button", { name: /^Ask/ }).tap();
    const narrowAsk = narrow.getByRole("complementary", { name: "Ask the graph" });
    await narrowAsk.waitFor({ state: "visible" });
    await chooseLens(narrowAsk, /Unstated/, true);
    await narrowAsk.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).tap();
    await narrow.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(narrow);
    const narrowGeo = await readBannerGeometry(narrow);
    expect(narrowGeo.banner.left).toBeGreaterThanOrEqual(12);
    expect(narrowGeo.banner.right).toBeLessThanOrEqual(308);
    expect(narrowGeo.label.scrollWidth).toBeGreaterThan(narrowGeo.label.clientWidth);
    expectContainedControls(narrowGeo);
    expect(await checkPage(narrow, CORNERS)).toEqual([]);
    expect(await axeDefects(narrow)).toEqual([]);
    await close(narrow);
  }, SLOW);

  // admits: integration: real Chromium responsive sm:inline detail display, 28rem desktop max-width ceiling enforcement, and checkPage/watch/axeDefects across all four skins exist only in a real browser.
  test("desktop and laptop viewports preserve the 28rem max-width ceiling and detail count cleanly across skins", async () => {
    const desktop = await open(DESKTOP, true);
    const ask = desktop.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    await chooseLens(ask, /Unstated/, false);
    await ask.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).click();
    await desktop.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(desktop);

    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(desktop, skin, theme);
        const geo = await readBannerGeometry(desktop);
        expect(geo.label.text).toBe(LONG_GOVERN_LABEL);
        expect(geo.banner.width).toBeLessThanOrEqual(448.5);
        expect(geo.detailVisible).toBe(true);
        expect(geo.detailText).toMatch(/^\d+ lit$/);
        expectContainedControls(geo);
        expect({ skin, theme, defects: await checkPage(desktop, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(desktop) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(desktop, "sibylline", "light");
    await desktop.getByRole("button", { name: "Frame", exact: true }).click();
    await settle(desktop);
    expect(await checkPage(desktop, CORNERS)).toEqual([]);
    await close(desktop);

    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    await laptopAsk.waitFor({ state: "visible" });
    await chooseLens(laptopAsk, /Unstated/, false);
    await laptopAsk.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).click();
    await laptop.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(laptop);
    const laptopGeo = await readBannerGeometry(laptop);
    expect(laptopGeo.banner.width).toBeLessThanOrEqual(448.5);
    expect(laptopGeo.detailVisible).toBe(true);
    expectContainedControls(laptopGeo);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);
  }, SLOW);
});

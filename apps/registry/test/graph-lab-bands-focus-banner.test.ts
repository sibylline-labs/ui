/**
 * Disjoint browser regression suite for GraphLab Bands `FocusBanner` top clearance:
 * verifies that when an Ask focus selection is pinned in Bands layout (e.g. Custody
 * `LEDGER_SIGNING_KEY` after closing Inspector, `FocusBanner` `Frame`, Surface/Trust inline
 * `Frame on canvas`, and Dual HUD with `ContextTray`), every painted `LAYER N` column heading
 * sits cleanly below the floating `FocusBanner` (and stacked `LayerCue` on laptop/phone) with
 * zero overlap across desktop (`1280x840`), short desktop (`1280x720`), laptop (`1024x768`),
 * wide (`1600x900`), and phone (`375x812`) viewports, and passes `watch`, `checkPage`, and
 * `axe-core` WCAG 2.2 AA across all four skins and light/dark registers.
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
const SHORT_DESKTOP = { viewport: { width: 1280, height: 720 } } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const WIDE = { viewport: { width: 1600, height: 900 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof DESKTOP | typeof SHORT_DESKTOP | typeof LAPTOP | typeof WIDE | typeof PHONE;

type Rect = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type PaintedTextBox = Rect & { readonly text: string };

type BandsBannerProbeHost = {
  resetBandsBannerProbe?: () => void;
  readBandsBannerProbe?: () => readonly PaintedTextBox[];
};

type BandsBannerMetrics = {
  readonly canvas: { readonly width: number; readonly height: number };
  readonly zoom: number;
  readonly banner: Rect | null;
  readonly cue: Rect | null;
  readonly tray: Rect | null;
  readonly headings: readonly PaintedTextBox[];
  readonly overlappingHudHeadings: readonly string[];
  readonly overlappingBannerTexts: readonly string[];
  readonly minHeadingTop: number | null;
  readonly maxTextBottom: number | null;
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installTextProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let calls: PaintedTextBox[] = [];
    const host = window as unknown as BandsBannerProbeHost;
    host.resetBandsBannerProbe = () => {
      calls = [];
    };
    host.readBandsBannerProbe = () => [...calls];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const sx = (m.a * x + m.c * y + m.e) / dpr;
        const sy = (m.b * x + m.d * y + m.f) / dpr;
        const tm = this.measureText(String(text));
        const fontMatch = /(\d+(?:\.\d+)?)px/.exec(this.font);
        const fontPx = fontMatch ? Number(fontMatch[1]) : 10;
        const scaleX = Math.hypot(m.a, m.c) / dpr;
        const scaleY = Math.hypot(m.b, m.d) / dpr;
        const w = tm.width * scaleX;
        const h = fontPx * scaleY;
        const top = this.textBaseline === "bottom" ? sy - h : this.textBaseline === "top" ? sy : sy - h / 2;
        const left =
          this.textAlign === "left" || this.textAlign === "start"
            ? sx
            : this.textAlign === "right" || this.textAlign === "end"
              ? sx - w
              : sx - w / 2;
        calls.push({ text: String(text), left, right: left + w, top, bottom: top + h });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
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
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  await installTextProbe(page);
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
  await settle(ask.page());
}

async function measureBandsBanner(page: Page): Promise<BandsBannerMetrics> {
  await page.evaluate(() => {
    (window as unknown as BandsBannerProbeHost).resetBandsBannerProbe?.();
    document.documentElement.classList.toggle("bands-banner-probe-tick");
  });
  await settle(page);
  return page.evaluate((): BandsBannerMetrics => {
    const canvasEl = document.querySelector<HTMLElement>(".graph-lab-canvas");
    if (!canvasEl) throw new Error("missing .graph-lab-canvas");
    const cr = canvasEl.getBoundingClientRect();
    const toRel = (r: DOMRect): Rect => ({
      left: r.left - cr.left,
      right: r.right - cr.left,
      top: r.top - cr.top,
      bottom: r.bottom - cr.top,
    });
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    const bannerEl = clearBtn ? clearBtn.closest<HTMLElement>("div.pointer-events-auto") : null;
    const br = bannerEl ? bannerEl.getBoundingClientRect() : null;
    const banner = br && br.width > 0 && br.height > 0 ? toRel(br) : null;
    const cueEl = document.querySelector<HTMLElement>("[role=group][aria-label='Graph layers']");
    const lr = cueEl ? cueEl.getBoundingClientRect() : null;
    const cue = lr && lr.width > 0 && lr.height > 0 ? toRel(lr) : null;
    const trayEl = document.querySelector<HTMLElement>("[role=region][aria-label='Withheld graph layers']");
    const tr = trayEl ? trayEl.getBoundingClientRect() : null;
    const tray = tr && tr.width > 0 && tr.height > 0 ? toRel(tr) : null;
    const zoomRaw = document.querySelector("button[aria-label='Zoom out'] + span")?.textContent?.trim() ?? "0";
    const texts = (window as unknown as BandsBannerProbeHost).readBandsBannerProbe?.() ?? [];
    const headings = texts.filter((t) => /^(LAYER|ROOT|DEPENDS|DEPENDED|L\d)\b/i.test(t.text) && t.right > 0 && t.left < cr.width);
    const overlappingHudHeadings = headings
      .filter(
        (h) =>
          Boolean(banner && h.left < banner.right && h.right > banner.left && h.top < banner.bottom && h.bottom > banner.top) ||
          Boolean(cue && h.left < cue.right && h.right > cue.left && h.top < cue.bottom && h.bottom > cue.top),
      )
      .map((h) => h.text);
    const overlappingBannerTexts = banner
      ? texts
          .filter((t) => t.left < banner.right && t.right > banner.left && t.top < banner.bottom && t.bottom > banner.top)
          .map((t) => t.text)
      : [];
    const minHeadingTop = headings.length > 0 ? Math.min(...headings.map((h) => h.top)) : null;
    const maxTextBottom = texts.reduce((m, t) => Math.max(m, t.bottom), Number.NEGATIVE_INFINITY);
    return {
      canvas: { width: cr.width, height: cr.height },
      zoom: Number.parseInt(zoomRaw, 10),
      banner,
      cue,
      tray,
      headings,
      overlappingHudHeadings,
      overlappingBannerTexts,
      minHeadingTop,
      maxTextBottom: Number.isFinite(maxTextBottom) ? maxTextBottom : null,
    };
  });
}

function expectHeadingsClearOfTopHud(m: BandsBannerMetrics, minGapPx = 12): void {
  expect(m.banner).not.toBeNull();
  expect(m.headings.length).toBeGreaterThan(0);
  expect(m.overlappingHudHeadings).toEqual([]);
  expect(m.overlappingBannerTexts).toEqual([]);
  const hudBottom = Math.max(m.banner!.bottom, m.cue?.bottom ?? 0);
  expect(m.minHeadingTop).not.toBeNull();
  expect(m.minHeadingTop! - hudBottom).toBeGreaterThanOrEqual(minGapPx);
}

describe.skipIf(browser === undefined)("GraphLab Bands FocusBanner top clearance in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium Canvas 2D fillText screen transforms, real FocusBanner/LayerCue/ContextTray DOM bounding rects across CSS container queries and all four skins, React Inspector-close refit lifecycle, watch/checkPage, and axeDefects exist only in a real browser.
  test("desktop Bands Custody LEDGER_SIGNING_KEY Inspector close, FocusBanner Frame, Surface/Trust inline Frame, Dual HUD, and all four skins keep LAYER headings strictly clear of FocusBanner", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Exact reported reproduction: Custody -> LEDGER_SIGNING_KEY -> close Inspector at 1280x840.
    await chooseLens(ask, /Who holds each secret/, false);
    await ask.getByRole("button", { name: /^LEDGER_SIGNING_KEY/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const whileOpen = await measureBandsBanner(page);
    expectHeadingsClearOfTopHud(whileOpen, 12);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    const afterClose = await measureBandsBanner(page);
    expectHeadingsClearOfTopHud(afterClose, 14);
    expect(afterClose.headings.map((h) => h.text)).toContain("LAYER 3 · 6");
    expect(afterClose.headings.map((h) => h.text)).toContain("LAYER 4 · 5");
    expect(afterClose.zoom).toBeGreaterThanOrEqual(100);

    // 2. Clicking FocusBanner's Frame button preserves clean heading clearance.
    await page.getByRole("button", { name: "Frame", exact: true }).click();
    await settle(page);
    const afterFrame = await measureBandsBanner(page);
    expectHeadingsClearOfTopHud(afterFrame, 14);

    // 3. All four skins across light and dark registers keep LAYER 3 and LAYER 4 headings unobstructed.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const themed = await measureBandsBanner(page);
        expect({ skin, theme, hits: themed.overlappingHudHeadings }).toEqual({ skin, theme, hits: [] });
        expect(themed.minHeadingTop! - Math.max(themed.banner!.bottom, themed.cue?.bottom ?? 0)).toBeGreaterThanOrEqual(14);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 4. Surface and Trust inline Frame-on-canvas buttons keep LAYER 0 and LAYER 1 headings clear of FocusBanner.
    for (const lens of [/What is exposed/, /How is every call anchored/] as const) {
      await chooseLens(ask, lens, false);
      const firstRow = ask.getByRole("list").first().getByRole("listitem").first();
      await firstRow.hover();
      const frameBtn = firstRow.getByRole("button", { name: /Frame .* on canvas/ });
      await frameBtn.click();
      await settle(page);
      const inlineFramed = await measureBandsBanner(page);
      expectHeadingsClearOfTopHud(inlineFramed, 14);
    }

    // 5. Dual HUD (ContextTray + FocusBanner): withholding Config keeps both top headings clear of FocusBanner and text above ContextTray.
    await page.getByRole("button", { name: /^Filter/ }).click();
    await settle(page);
    await page.locator('button[aria-pressed="true"]').filter({ hasText: "Config" }).click();
    await settle(page);
    await chooseLens(ask, /Who holds each secret/, false);
    await ask.getByRole("button", { name: /^LEDGER_SIGNING_KEY/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    const dualHud = await measureBandsBanner(page);
    expectHeadingsClearOfTopHud(dualHud, 14);
    expect(dualHud.tray).not.toBeNull();
    expect(dualHud.tray!.top - dualHud.maxTextBottom!).toBeGreaterThanOrEqual(12);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: responsive breakpoint transitions (1280x720, 1024x768, 1600x900, 375x812), stacked LayerCue DOM heights, touch flows, Canvas 2D heading projection, watch/checkPage, and axeDefects exist only in a real browser.
  test("short desktop, laptop stacked HUD, wide desktop, and phone viewports keep Bands column headings strictly clear of FocusBanner and stacked LayerCue", async () => {
    for (const vp of [SHORT_DESKTOP, LAPTOP, WIDE] as const) {
      const page = await open(vp, true);
      const ask = page.getByRole("complementary", { name: "Ask the graph" });
      const inspector = page.getByRole("complementary", { name: "Inspector" });

      await chooseLens(ask, /Who holds each secret/, false);
      await ask.getByRole("button", { name: /^LEDGER_SIGNING_KEY/ }).first().click();
      await inspector.waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
      await inspector.waitFor({ state: "hidden" });
      await settle(page);

      const closed = await measureBandsBanner(page);
      expectHeadingsClearOfTopHud(closed, 12);
      expect(closed.headings.map((h) => h.text)).toContain("LAYER 3 · 6");
      expect(closed.headings.map((h) => h.text)).toContain("LAYER 4 · 5");

      await page.getByRole("button", { name: "Frame", exact: true }).click();
      await settle(page);
      const framed = await measureBandsBanner(page);
      expectHeadingsClearOfTopHud(framed, 12);

      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);
      await close(page);
    }

    // Mobile 375x812 phone: Custody -> LEDGER_SIGNING_KEY -> close fullscreen Inspector keeps headings clear below stacked FocusBanner + LayerCue.
    const phone = await open(PHONE, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    const phoneAsk = phone.getByRole("complementary", { name: "Ask the graph" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
    await phoneAsk.waitFor({ state: "visible" });
    await chooseLens(phoneAsk, /Who holds each secret/, true);
    await phoneAsk.getByRole("button", { name: /^LEDGER_SIGNING_KEY/ }).first().tap();
    await phoneInspector.waitFor({ state: "visible" });
    await phone.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await phoneInspector.waitFor({ state: "hidden" });
    await settle(phone);

    const mobile = await measureBandsBanner(phone);
    expectHeadingsClearOfTopHud(mobile, 12);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);
    await close(phone);
  }, SLOW);
});

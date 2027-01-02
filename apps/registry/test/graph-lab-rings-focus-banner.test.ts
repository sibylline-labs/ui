/**
 * Disjoint browser regression suite for GraphLab Rings `FocusBanner` top clearance:
 * verifies that when an Ask focus row is pinned in Rings layout, the floating top-center
 * `FocusBanner` sits cleanly above the outermost `LAYER` / `HOP` ring heading and every radial
 * node label with zero overlap across desktop, short desktop, laptop, wide, and mobile viewports,
 * with or without Inspector or `ContextTray`, across all four skins and light/dark registers.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Page } from "playwright-core";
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
const SHORT_PHONE = { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;

type ViewportSpec = typeof DESKTOP | typeof SHORT_DESKTOP | typeof LAPTOP | typeof WIDE | typeof PHONE | typeof SHORT_PHONE;

type PaintedTextBox = {
  readonly text: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

type BannerProbeHost = {
  resetRingsBannerProbe?: () => void;
  readRingsBannerProbe?: () => readonly PaintedTextBox[];
};

type RingsBannerMetrics = {
  readonly zoom: number;
  readonly banner: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } | null;
  readonly tray: { readonly top: number; readonly bottom: number } | null;
  readonly topHeading: PaintedTextBox | null;
  readonly gapBannerToTopHeading: number | null;
  readonly overlappingBannerTexts: readonly string[];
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
    const host = window as unknown as BannerProbeHost;
    host.resetRingsBannerProbe = () => {
      calls = [];
    };
    host.readRingsBannerProbe = () => [...calls];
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
        let top = sy - h / 2;
        let bottom = sy + h / 2;
        if (this.textBaseline === "bottom") {
          top = sy - h;
          bottom = sy;
        } else if (this.textBaseline === "top") {
          top = sy;
          bottom = sy + h;
        }
        let left = sx - w / 2;
        let right = sx + w / 2;
        if (this.textAlign === "left" || this.textAlign === "start") {
          left = sx;
          right = sx + w;
        } else if (this.textAlign === "right" || this.textAlign === "end") {
          left = sx - w;
          right = sx;
        }
        calls.push({ text: String(text), left, right, top, bottom });
      }
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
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

async function measureRingsBanner(page: Page): Promise<RingsBannerMetrics> {
  await page.evaluate(() => {
    (window as unknown as BannerProbeHost).resetRingsBannerProbe?.();
    document.documentElement.classList.toggle("rings-banner-probe-tick");
  });
  await settle(page);
  return page.evaluate((): RingsBannerMetrics => {
    const canvas = document.querySelector("canvas");
    if (!canvas) throw new Error("missing canvas element");
    const cr = canvas.getBoundingClientRect();
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    const bannerEl = clearBtn ? clearBtn.closest<HTMLElement>("div.pointer-events-auto") : null;
    const br = bannerEl ? bannerEl.getBoundingClientRect() : null;
    const banner =
      br && br.width > 0 && br.height > 0
        ? {
            left: br.left - cr.left,
            right: br.right - cr.left,
            top: br.top - cr.top,
            bottom: br.bottom - cr.top,
          }
        : null;
    const trayEl = document.querySelector<HTMLElement>("[role=region][aria-label='Withheld graph layers']");
    const tr = trayEl ? trayEl.getBoundingClientRect() : null;
    const tray =
      tr && tr.width > 0 && tr.height > 0
        ? { top: tr.top - cr.top, bottom: tr.bottom - cr.top }
        : null;
    const zoomRaw = document.querySelector("button[aria-label='Zoom out'] + span")?.textContent?.trim() ?? "0";
    const texts = (window as unknown as BannerProbeHost).readRingsBannerProbe?.() ?? [];
    const headings = texts.filter((t) => /^(LAYER|HOP|L\d|H\d)\b/i.test(t.text));
    const topHeading = headings.toSorted((a, b) => a.top - b.top)[0] ?? null;
    const overlappingBannerTexts = banner
      ? texts
          .filter((t) => t.left < banner.right && t.right > banner.left && t.top < banner.bottom && t.bottom > banner.top)
          .map((t) => t.text)
      : [];
    const maxTextBottom = texts.reduce((m, t) => Math.max(m, t.bottom), Number.NEGATIVE_INFINITY);
    return {
      zoom: Number.parseInt(zoomRaw, 10),
      banner,
      tray,
      topHeading,
      gapBannerToTopHeading: banner && topHeading ? topHeading.top - banner.bottom : null,
      overlappingBannerTexts,
      maxTextBottom: Number.isFinite(maxTextBottom) ? maxTextBottom : null,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab Rings FocusBanner top clearance in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM FocusBanner bounding box, Canvas 2D fillText screen transforms, React effect/resize ordering across layout switches, watch/checkPage, and axeDefects exist only in a real browser.
  test("desktop Rings layout keeps FocusBanner cleanly above outermost LAYER and HOP headings across Bands->Rings, Fit, Frame, Ask-row pin, Inspector open/close, ContextTray, and skins/registers", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Bands -> pin audit-sink/ingest -> close Inspector -> switch to Rings (exact reported reproduction).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await page.getByRole("radio", { name: "Rings" }).click();
    await settle(page);

    const switched = await measureRingsBanner(page);
    expect(switched.banner).not.toBeNull();
    expect(switched.topHeading?.text).toBe("LAYER 4 · 5");
    expect(switched.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(switched.overlappingBannerTexts).toEqual([]);

    // 2. Explicit Fit (F) and FocusBanner Frame button both preserve clean clearance.
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const fitted = await measureRingsBanner(page);
    expect(fitted.topHeading?.text).toBe("LAYER 4 · 5");
    expect(fitted.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(fitted.overlappingBannerTexts).toEqual([]);

    await page.getByRole("button", { name: "Frame", exact: true }).click();
    await settle(page);
    const framed = await measureRingsBanner(page);
    expect(framed.topHeading?.text).toBe("LAYER 4 · 5");
    expect(framed.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(framed.overlappingBannerTexts).toEqual([]);

    // 3. Pinning Services (no Inspector), Secrets (off-axis zoom preserved), and auth-broker (Inspector open + close).
    await ask.getByRole("button", { name: /^Services/ }).first().click();
    await settle(page);
    const services = await measureRingsBanner(page);
    expect(services.topHeading?.text).toBe("LAYER 4 · 5");
    expect(services.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(services.overlappingBannerTexts).toEqual([]);

    await ask.getByRole("button", { name: /^Secrets/ }).first().click();
    await settle(page);
    const secrets = await measureRingsBanner(page);
    expect(secrets.zoom).toBeGreaterThanOrEqual(80);
    expect(secrets.overlappingBannerTexts).toEqual([]);

    await ask.getByRole("button", { name: /^auth-broker/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const inspectorOpen = await measureRingsBanner(page);
    expect(inspectorOpen.topHeading?.text).toBe("LAYER 4 · 5");
    expect(inspectorOpen.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(inspectorOpen.overlappingBannerTexts).toEqual([]);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    const inspectorClosed = await measureRingsBanner(page);
    expect(inspectorClosed.topHeading?.text).toBe("LAYER 4 · 5");
    expect(inspectorClosed.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(inspectorClosed.overlappingBannerTexts).toEqual([]);

    // 4. All four skins across light and dark registers maintain clean FocusBanner clearance.
    for (const skin of SKIN_NAMES) {
      for (const theme of ["light", "dark"] as const) {
        await wear(page, skin, theme);
        const themed = await measureRingsBanner(page);
        expect({ skin, theme, overlap: themed.overlappingBannerTexts }).toEqual({ skin, theme, overlap: [] });
        expect(themed.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
      }
    }
    await wear(page, "sibylline", "light");

    // 5. Dual HUD: FocusBanner + ContextTray (withhold Secrets via FilterBar) keep both top heading and bottom tray unobstructed.
    await page.getByRole("button", { name: /^Filter/ }).click();
    await settle(page);
    await page.locator('button[aria-pressed="true"]').filter({ hasText: "Secrets" }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    const dualHud = await measureRingsBanner(page);
    expect(dualHud.banner).not.toBeNull();
    expect(dualHud.tray).not.toBeNull();
    expect(dualHud.topHeading?.text).toBe("LAYER 4 · 4");
    expect(dualHud.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(dualHud.overlappingBannerTexts).toEqual([]);
    expect(dualHud.tray!.top - dualHud.maxTextBottom!).toBeGreaterThanOrEqual(16);

    // 6. Restore all kinds, clear focus (restores centered 43% unpinned Rings), and verify rooted HOP walk with FocusBanner.
    await page.getByRole("button", { name: "Show all" }).click();
    await page.getByRole("button", { name: /^Filter/ }).click();
    await settle(page);
    const unpinned = await measureRingsBanner(page);
    expect(unpinned.banner).toBeNull();
    expect(unpinned.zoom).toBe(43);

    await ask.getByRole("button", { name: /^auth-broker/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: "Walk from here" }).click();
    await settle(page);
    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    await ask.getByRole("list").first().getByRole("button").first().click();
    await settle(page);
    const closeBtn = page.getByRole("button", { name: "Close the inspector (Esc)" });
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
      await inspector.waitFor({ state: "hidden" });
      await settle(page);
    }
    await page.getByRole("button", { name: "Fit the graph (F)" }).click();
    await settle(page);
    const rooted = await measureRingsBanner(page);
    expect(rooted.banner).not.toBeNull();
    expect(rooted.topHeading?.text).toMatch(/^HOP /);
    expect(rooted.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
    expect(rooted.overlappingBannerTexts).toEqual([]);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: responsive breakpoint transitions (375px/1024px/1280px/1600px), Controls toggle reflow, ContextTray dual-HUD geometry, and real Chromium Canvas 2D rendering exist only in a real browser.
  test("short desktop, laptop, wide, and mobile Rings viewports keep FocusBanner clear of ring headings and radial labels with zero stale focusRequest overwrite", async () => {
    for (const vp of [SHORT_DESKTOP, LAPTOP, WIDE] as const) {
      const page = await open(vp, true);
      const ask = page.getByRole("complementary", { name: "Ask the graph" });
      const inspector = page.getByRole("complementary", { name: "Inspector" });

      await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
      await inspector.waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
      await inspector.waitFor({ state: "hidden" });
      await page.getByRole("radio", { name: "Rings" }).click();
      await settle(page);

      const pinned = await measureRingsBanner(page);
      expect(pinned.banner).not.toBeNull();
      expect(pinned.topHeading).not.toBeNull();
      expect(pinned.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
      expect(pinned.overlappingBannerTexts).toEqual([]);

      if (vp !== WIDE) {
        await page.getByRole("button", { name: /^Filter/ }).click();
        await settle(page);
        await page.locator('button[aria-pressed="true"]').filter({ hasText: "Secrets" }).click();
        await settle(page);
        await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
        await inspector.waitFor({ state: "visible" });
        await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
        await inspector.waitFor({ state: "hidden" });
        await settle(page);
        const dual = await measureRingsBanner(page);
        expect(dual.banner).not.toBeNull();
        expect(dual.tray).not.toBeNull();
        expect(dual.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
        expect(dual.overlappingBannerTexts).toEqual([]);
        expect(dual.tray!.top - dual.maxTextBottom!).toBeGreaterThanOrEqual(16);
      }

      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);
      await close(page);
    }

    // Mobile viewports (375x812 and 375x667): immediate Bands -> Rings switch after pinning must keep FocusBanner unobstructed.
    for (const vp of [PHONE, SHORT_PHONE] as const) {
      const page = await open(vp, true);
      await page.getByRole("button", { name: /^Ask/ }).click();
      await settle(page);
      await page.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
      const inspector = page.getByRole("complementary", { name: "Inspector" });
      await inspector.waitFor({ state: "visible" });
      await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
      await inspector.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Controls", exact: true }).click();
      await settle(page);
      await page.getByRole("radio", { name: "Rings" }).click();
      await settle(page);
      await page.getByRole("button", { name: "Hide", exact: true }).click();
      await settle(page);

      const mobile = await measureRingsBanner(page);
      expect(mobile.banner).not.toBeNull();
      expect(mobile.topHeading).not.toBeNull();
      expect(mobile.gapBannerToTopHeading).toBeGreaterThanOrEqual(20);
      expect(mobile.overlappingBannerTexts).toEqual([]);

      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);
      await close(page);
    }
  }, SLOW);
});

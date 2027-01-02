/**
 * Disjoint browser regression suite for `@media (prefers-reduced-motion: reduce)` in `base.css`:
 * verifies zero 1-frame stale HUD offsets when toggling the desktop GraphLab Inspector (`FocusBanner`,
 * minimap/zoom controls, `LayerCue`), synchronous `<Button>` + child `<svg>` `currentColor` hover sync
 * across all four variants and four skins, and clean `@ui-sdk/react` popup enter/exit + registry
 * stylesheet propagation without running CSS transitions.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { AA, contrast, SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Locator, Page } from "playwright-core";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const SHORT_DESKTOP = { viewport: { width: 1280, height: 720 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const CORNERS = { maxRadius: 10 } as const;
const THEMES = ["light", "dark"] as const;
type ThemeMode = (typeof THEMES)[number];

interface HudMutationSample {
  readonly who: "FocusBannerWrapper" | "MinimapZoomHud";
  readonly hasRight94: boolean;
  readonly computedRight: string;
  readonly transitionProperty: string;
  readonly animCount: number;
}

interface HoverFrameSample {
  readonly tag: "t0" | "raf1" | "raf2" | "raf3";
  readonly btnBg: string;
  readonly btnColor: string;
  readonly svgColor: string;
  readonly pathColor: string | null;
  readonly btnProp: string;
  readonly svgProp: string;
  readonly btnAnims: number;
  readonly svgAnims: number;
}

interface HudHost {
  hudSamples?: HudMutationSample[];
  hoverFrames?: HoverFrameSample[];
}

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let buttonFixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function settle(page: Page, frames = 4): Promise<void> {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, frames);
}

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

/** Converts a browser `rgb(r, g, b)` / `rgba(r, g, b, a)` string into the `rgb(r g b / a)` format `contrast()` parses. */
function toTokenRgb(cssColor: string): string {
  const comma = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(cssColor.trim());
  if (comma) {
    const [, r, g, b, a] = comma;
    return a === undefined || Number(a) === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
  }
  const space = /^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(cssColor.trim());
  if (space) {
    const [, r, g, b, a] = space;
    return a === undefined || Number(a) === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
  }
  throw new Error(`unexpected computed CSS color: ${cssColor}`);
}

const BUTTON_FIXTURE_SOURCE = `
import { createRoot } from "react-dom/client";
import { ArrowRight, RotateCcw, SkipForward, Trash2 } from "lucide-react";
import { Button, Card } from "@sibylline-labs/ui";

function ReducedMotionButtons() {
  return (
    <main className="mx-auto grid max-w-site gap-6 px-4 py-6 sm:px-6">
      <header className="grid gap-1">
        <h1 className="type-h2">Manage saved tickets</h1>
        <p className="type-lead text-ink-2">Review your rail pass actions before confirming changes.</p>
      </header>
      <Card className="grid gap-4">
        <div className="grid gap-1">
          <h2 className="type-h3">Available actions</h2>
          <p className="type-ui text-ink-2">Select an action for the two advance singles on your account.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="primary" data-probe="primary">
            Send receipt <ArrowRight aria-hidden="true" />
          </Button>
          <Button type="button" variant="secondary" data-probe="secondary">
            <RotateCcw aria-hidden="true" /> Reset filters
          </Button>
          <Button type="button" variant="ghost" data-probe="ghost">
            Skip step <SkipForward aria-hidden="true" />
          </Button>
          <Button type="button" variant="danger" data-probe="danger">
            <Trash2 aria-hidden="true" /> Remove all tickets
          </Button>
        </div>
      </Card>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<ReducedMotionButtons />);
`;

async function mountButtonFixture(
  viewport: typeof DESKTOP | typeof PHONE,
  { skin = SKIN_NAMES[0], theme = "light", track = false }: { readonly skin?: SkinName; readonly theme?: ThemeMode; readonly track?: boolean } = {},
): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.route(
    (url) => url.pathname === "/__reduced-motion-buttons.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: buttonFixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__reduced-motion-buttons",
    (route) => {
      const parsed = new URL(route.request().url());
      const reqSkin = parsed.searchParams.get("skin") ?? SKIN_NAMES[0];
      const reqTheme = parsed.searchParams.get("theme");
      const themeAttr = reqTheme === "dark" ? ' data-theme="dark"' : "";
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${reqSkin}"${themeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Manage saved tickets</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__reduced-motion-buttons.js"></script></body></html>`,
      });
    },
  );
  await page.goto(`${home()}__reduced-motion-buttons?skin=${skin}&theme=${theme}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return page;
}

async function sampleButtonHoverFrames(page: Page, locator: Locator): Promise<readonly HoverFrameSample[]> {
  await locator.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await settle(page, 2);

  await locator.evaluate((el) => {
    const host = window as unknown as HudHost;
    host.hoverFrames = [];
    el.addEventListener(
      "pointerenter",
      () => {
        const svg = el.querySelector("svg");
        if (!svg) return;
        const path = svg.querySelector("path, line, polyline, circle, rect");
        const snap = (tag: HoverFrameSample["tag"]) => {
          const csBtn = getComputedStyle(el);
          const csSvg = getComputedStyle(svg);
          host.hoverFrames?.push({
            tag,
            btnBg: csBtn.backgroundColor,
            btnColor: csBtn.color,
            svgColor: csSvg.color,
            pathColor: path ? getComputedStyle(path).color : null,
            btnProp: csBtn.transitionProperty,
            svgProp: csSvg.transitionProperty,
            btnAnims: el.getAnimations().length,
            svgAnims: svg.getAnimations().length,
          });
        };
        snap("t0");
        requestAnimationFrame(() => {
          snap("raf1");
          requestAnimationFrame(() => {
            snap("raf2");
            requestAnimationFrame(() => {
              snap("raf3");
            });
          });
        });
      },
      { once: true },
    );
  });

  await locator.hover();
  await page.waitForFunction(() => ((window as unknown as HudHost).hoverFrames?.length ?? 0) === 4, undefined, { timeout: 5_000 });
  return page.evaluate(() => (window as unknown as HudHost).hoverFrames ?? []);
}

describe.skipIf(browser === undefined)("Reduced-motion instant transitions in Chrome", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__reduced-motion-buttons__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: BUTTON_FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle reduced-motion button fixture: ${built.logs.map((log) => log.message).join("; ")}`);
    }
    buttonFixtureJs = await built.outputs[0].text();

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

  // admits: integration: CSS Cascade Level 5 @layer base !important vs Tailwind utilities, MutationObserver same-frame getComputedStyle(el).right, Web Animations getAnimations(), watch, checkPage, and axeDefects exist only in a real Chromium browser.
  test("GraphLab HUD overlays snap immediately to 12px/376px with zero CSSTransition lag when opening and closing Inspector under reducedMotion: reduce", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...SHORT_DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    journeys.set(page, await watch(page, CORNERS));
    await page.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
    await waitForHydration(page);
    await page.locator("canvas").first().waitFor({ state: "visible" });
    await settle(page);

    await page.evaluate(() => {
      const host = window as unknown as HudHost;
      host.hudSamples = [];
      const observer = new MutationObserver((records) => {
        for (const rec of records) {
          if (rec.type !== "attributes" || rec.attributeName !== "class") continue;
          const el = rec.target as HTMLElement;
          const isFocusWrapper = Boolean(el.querySelector('[data-slot="focus-banner"]'));
          const isMinimapHud = Boolean(el.querySelector('button[aria-label="Zoom in"]'));
          if (!isFocusWrapper && !isMinimapHud) continue;
          const cs = getComputedStyle(el);
          host.hudSamples?.push({
            who: isFocusWrapper ? "FocusBannerWrapper" : "MinimapZoomHud",
            hasRight94: el.className.includes("lg:right-94"),
            computedRight: cs.right,
            transitionProperty: cs.transitionProperty,
            animCount: el.getAnimations().length,
          });
        }
      });
      const root = document.querySelector(".graph-lab-canvas");
      if (root) observer.observe(root, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // Open Inspector (mounts FocusBanner with lg:right-94), close (removes lg:right-94 -> 12px),
    // then open a second Ask row while FocusBanner stays mounted (adds lg:right-94 -> 376px), and close again (-> 12px).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page, 2);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page, 2);

    await ask.getByRole("button", { name: /^auth-broker/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page, 2);

    await page.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page, 2);

    const samples = await page.evaluate(() => (window as unknown as HudHost).hudSamples ?? []);
    const focusSamples = samples.filter((s) => s.who === "FocusBannerWrapper");
    const minimapSamples = samples.filter((s) => s.who === "MinimapZoomHud");

    expect(focusSamples.some((s) => s.hasRight94)).toBe(true);
    expect(focusSamples.some((s) => !s.hasRight94)).toBe(true);
    expect(minimapSamples.some((s) => s.hasRight94)).toBe(true);
    expect(minimapSamples.some((s) => !s.hasRight94)).toBe(true);

    for (const sample of samples) {
      const expectedRight = sample.hasRight94 ? "376px" : "12px";
      expect(sample.computedRight, `${sample.who} (hasRight94=${String(sample.hasRight94)})`).toBe(expectedRight);
      expect(sample.transitionProperty, `${sample.who} transitionProperty`).toBe("none");
      expect(sample.animCount, `${sample.who} running animations`).toBe(0);
    }

    // Also verify LayerCue (when rendered) disables transitions cleanly.
    const layerCueStyle = await page.evaluate(() => {
      const cue = document.querySelector<HTMLElement>('[role="group"][aria-label="Graph layers"]');
      if (!cue) return null;
      return {
        transitionProperty: getComputedStyle(cue).transitionProperty,
        animCount: cue.getAnimations().length,
      };
    });
    if (layerCueStyle) {
      expect(layerCueStyle.transitionProperty).toBe("none");
      expect(layerCueStyle.animCount).toBe(0);
    }

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);

    // Phone viewport check on /graph-lab under reducedMotion: reduce for visual parity across breakpoints.
    const phoneCtx = await browser.newContext({ ...PHONE, reducedMotion: "reduce" });
    const phonePage = await phoneCtx.newPage();
    journeys.set(phonePage, await watch(phonePage, CORNERS));
    await phonePage.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
    await waitForHydration(phonePage);
    await phonePage.locator("canvas").first().waitFor({ state: "visible" });
    await settle(phonePage);
    await phonePage.getByRole("button", { name: /^Ask/ }).click();
    await settle(phonePage, 2);
    await phonePage.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await phonePage.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "visible" });
    await phonePage.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await phonePage.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "hidden" });
    expect(await checkPage(phonePage, CORNERS)).toEqual([]);
    expect(await axeDefects(phonePage)).toEqual([]);
    await close(phonePage);
  }, SLOW);

  // admits: integration: Chromium Blink inherited currentColor cascading CSSTransition across t0..raf3 on child SVG/path elements across all 4 skins and light/dark themes, checkPage, watch, and axeDefects exist only in a real Chromium browser.
  test("hovered Button variants and child SVG icons synchronize color on frame 0 with zero animations across all four skins and light/dark themes", async () => {
    const variants = ["primary", "secondary", "ghost", "danger"] as const;
    const page = await mountButtonFixture(DESKTOP, { skin: SKIN_NAMES[0], theme: "light", track: true });

    for (const [skinIndex, skin] of SKIN_NAMES.entries()) {
      for (const [themeIndex, theme] of THEMES.entries()) {
        if (skinIndex > 0 || themeIndex > 0) {
          await page.goto(`${home()}__reduced-motion-buttons?skin=${skin}&theme=${theme}`, { waitUntil: "networkidle" });
          await page.evaluate(() => document.fonts.ready);
          await settle(page, 2);
        }

        for (const variant of variants) {
          const btn = page.locator(`[data-probe="${variant}"]`);
          const frames = await sampleButtonHoverFrames(page, btn);
          expect(frames).toHaveLength(4);
          const steady = frames[3]!;

          for (const frame of frames) {
            const label = `${skin}/${theme}/${variant}/${frame.tag}`;
            expect(frame.btnProp, `${label} button transitionProperty`).toBe("none");
            expect(frame.svgProp, `${label} svg transitionProperty`).toBe("none");
            expect(frame.btnAnims, `${label} button running animations`).toBe(0);
            expect(frame.svgAnims, `${label} svg running animations`).toBe(0);
            expect(frame.svgColor, `${label} svg color matches button color`).toBe(frame.btnColor);
            if (frame.pathColor !== null) {
              expect(frame.pathColor, `${label} svg path color matches button color`).toBe(frame.btnColor);
            }
            expect(frame.btnColor, `${label} button color reaches steady state immediately`).toBe(steady.btnColor);
            expect(frame.btnBg, `${label} button background reaches steady state immediately`).toBe(steady.btnBg);
          }

          if (variant === "primary" || variant === "secondary" || variant === "danger") {
            const iconContrast = contrast(toTokenRgb(steady.svgColor), toTokenRgb(steady.btnBg));
            expect(
              iconContrast,
              `${skin}/${theme}/${variant} hovered icon contrast (${iconContrast.toFixed(2)}:1) >= ${AA.text}:1`,
            ).toBeGreaterThanOrEqual(AA.text);
          }
        }

        await page.mouse.move(2, 2);
        await settle(page, 2);
        expect(await checkPage(page, CORNERS), `${skin}/${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `${skin}/${theme} axe`).toEqual([]);
      }
    }

    await close(page);

    // Phone layout verification for the button fixture.
    const phonePage = await mountButtonFixture(PHONE, { skin: "gbr", theme: "light", track: true });
    expect(await checkPage(phonePage, CORNERS)).toEqual([]);
    expect(await axeDefects(phonePage)).toEqual([]);
    await close(phonePage);
  }, SLOW);

  // admits: integration: @ui-sdk/core presence.js Web Animations exit lifecycle, anchoring.js positioning parity, and live Worker /r/tokens.json stylesheet delivery exist only against the built Worker in a real Chromium browser.
  test("live showcase overlays settle immediately with zero stuck data-ending-style and registry sheets serve transition-property: none !important", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    journeys.set(page, await watch(page, CORNERS));
    await page.goto(`${home()}?skin=sibylline`, { waitUntil: "networkidle" });
    await waitForHydration(page);
    await settle(page);

    // Live showcase primary button with ArrowRight SVG icon syncs on frame 0.
    const continueBtn = page.locator('[data-specimen="button"]').getByRole("button", { name: "Continue", exact: true }).first();
    const continueFrames = await sampleButtonHoverFrames(page, continueBtn);
    for (const frame of continueFrames) {
      expect(frame.svgColor).toBe(frame.btnColor);
      expect(frame.btnAnims).toBe(0);
      expect(frame.svgAnims).toBe(0);
    }
    await page.mouse.move(2, 2);

    // Dialog open & close leaves zero [data-ending-style] and zero running transition animations.
    const dialogSpec = page.locator('[data-specimen="dialog"]');
    await dialogSpec.scrollIntoViewIfNeeded();
    await dialogSpec.getByRole("button").first().click();
    const dlg = page.getByRole("dialog");
    await dlg.waitFor({ state: "visible", timeout: 5_000 });
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden", timeout: 5_000 });
    expect(await page.locator("[data-ending-style]").count()).toBe(0);

    // Popover opens immediately at full unscaled dimensions, keeps JS positioning parity (no CSS anchor flip), and closes cleanly.
    const popSpec = page.locator('[data-specimen="popover"]');
    await popSpec.scrollIntoViewIfNeeded();
    await popSpec.getByRole("button").first().click();
    await settle(page, 2);
    const popState = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('[data-slot="popover-content"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        visible: el.checkVisibility(),
        scale: cs.scale,
        opacity: cs.opacity,
        transitionProperty: cs.transitionProperty,
        positionAnchorInline: el.style.getPropertyValue("position-anchor"),
        animCount: el.getAnimations().length,
      };
    });
    expect(popState).not.toBeNull();
    expect(popState?.visible).toBe(true);
    expect(popState?.scale).toBe("none");
    expect(popState?.opacity).toBe("1");
    expect(popState?.transitionProperty).toBe("none");
    expect(popState?.positionAnchorInline).toBe("");
    expect(popState?.animCount).toBe(0);

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[data-slot="popover-content"]'), undefined, { timeout: 5_000 });
    expect(await page.locator("[data-ending-style]").count()).toBe(0);

    // Tooltip opens and closes cleanly on keyboard focus/blur without running CSS transitions or stuck ending styles.
    const tooltipSpec = page.locator('[data-specimen="tooltip"]');
    await tooltipSpec.scrollIntoViewIfNeeded();
    const tooltipTrigger = tooltipSpec.getByRole("button").first();
    await tooltipTrigger.focus();
    const tip = page.getByRole("tooltip").first();
    await tip.waitFor({ state: "visible", timeout: 5_000 });
    const tipStyle = await tip.evaluate((el) => ({
      transitionProperty: getComputedStyle(el).transitionProperty,
      animCount: el.getAnimations().length,
    }));
    expect(tipStyle.transitionProperty).toBe("none");
    expect(tipStyle.animCount).toBe(0);
    await page.keyboard.press("Escape");
    await tip.waitFor({ state: "hidden", timeout: 5_000 });
    expect(await page.locator("[data-ending-style]").count()).toBe(0);

    // Toast opens and dismisses cleanly with zero stuck ending styles.
    const toasterSpec = page.locator('[data-specimen="toaster"]');
    await toasterSpec.scrollIntoViewIfNeeded();
    await toasterSpec.getByRole("button", { name: "Save ticket", exact: true }).click();
    const toastEl = page.locator('[data-slot="toast"]').first();
    await toastEl.waitFor({ state: "visible", timeout: 5_000 });
    const toastStyle = await toastEl.evaluate((el) => ({
      transitionProperty: getComputedStyle(el).transitionProperty,
      animCount: el.getAnimations().length,
    }));
    expect(toastStyle.transitionProperty).toBe("none");
    expect(toastStyle.animCount).toBe(0);
    await toastEl.getByRole("button").first().click();
    await toastEl.waitFor({ state: "hidden", timeout: 5_000 });
    expect(await page.locator("[data-ending-style]").count()).toBe(0);

    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);

    // Verify built registry stylesheet endpoints propagate the updated reduced-motion base rule.
    for (const item of ["tokens", ...SKIN_NAMES.map((skin) => `skin-${skin}`)]) {
      const reply = await fetch(`${home()}r/${item}.json`);
      expect(reply.status, `/r/${item}.json status`).toBe(200);
      const json = (await reply.json()) as { files: readonly [{ readonly content: string }] };
      const css = json.files[0].content;
      expect(css, `/r/${item}.json carries transition-property: none !important`).toContain("transition-property: none !important");
      expect(css, `/r/${item}.json drops transition-duration: 0.01ms`).not.toContain("transition-duration: 0.01ms");
    }
  }, SLOW);
});

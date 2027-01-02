/**
 * Disjoint browser regression suite for GraphLab `FocusBanner` hover/focus preview synchronization:
 * verifies that hovering or keyboard-focusing a different `AskPanel` row while another row is
 * pinned updates `FocusBanner` to reflect the previewed row and lit count with a distinct preview
 * indicator (`data-state="preview"`, `Preview` label, dashed border, hollow dot) matching the lit
 * canvas subgraph without moving the camera, restores the pinned banner on pointer leave or blur,
 * keeps `FocusBanner` absent on unpinned hover, preserves `28rem` truncation bounds on long labels,
 * and passes `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all four skins and desktop,
 * laptop, and phone viewports.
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
const LONG_GOVERN_LABEL = "Calls without trust_anchors or open.because";

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

type PaintedLabel = { readonly text: string; readonly alpha: number };
type CanvasProbeHost = {
  resetBannerPreviewProbe?: () => void;
  readBannerPreviewProbe?: () => readonly PaintedLabel[];
};

type BannerSnapshot = {
  readonly state: string | null;
  readonly label: string;
  readonly modeText: string | null;
  readonly detailText: string | null;
  readonly borderStyle: string;
  readonly dotBg: string;
  readonly dotBorderWidth: string;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
  readonly labelScrollWidth: number;
  readonly labelClientWidth: number;
  readonly wrapperLeft: number;
  readonly wrapperRight: number;
  readonly frameRight: number;
  readonly clearRight: number;
};

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function installCanvasProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let labels: PaintedLabel[] = [];
    const host = window as unknown as CanvasProbeHost;
    host.resetBannerPreviewProbe = () => {
      labels = [];
    };
    host.readBannerPreviewProbe = () => [...labels];
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) {
        labels.push({ text: String(text), alpha: Number(this.globalAlpha.toFixed(3)) });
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
  await installCanvasProbe(page);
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

async function readBanner(page: Page): Promise<BannerSnapshot | null> {
  return page.evaluate((): BannerSnapshot | null => {
    const clearBtn = document.querySelector<HTMLButtonElement>("button[aria-label='Clear focus (Esc)']");
    if (!clearBtn) return null;
    const banner = clearBtn.closest<HTMLElement>("[data-slot=focus-banner]");
    if (!banner || !banner.parentElement) return null;
    const labelEl = banner.querySelector<HTMLElement>("span.truncate");
    const modeEl = banner.querySelector<HTMLElement>("[data-slot=focus-banner-mode]");
    const detailEl = banner.querySelector<HTMLElement>("[data-slot=focus-banner-detail]");
    const dotEl = banner.querySelector<HTMLElement>("span[aria-hidden='true']");
    const frameBtn = banner.querySelector<HTMLButtonElement>("button[title='Frame highlighted nodes']");
    if (!labelEl || !dotEl || !frameBtn) return null;
    const br = banner.getBoundingClientRect();
    const wr = banner.parentElement.getBoundingClientRect();
    const fr = frameBtn.getBoundingClientRect();
    const cr = clearBtn.getBoundingClientRect();
    const bcs = getComputedStyle(banner);
    const dcs = getComputedStyle(dotEl);
    return {
      state: banner.getAttribute("data-state"),
      label: labelEl.textContent?.trim() ?? "",
      modeText: modeEl?.textContent?.trim() ?? null,
      detailText: detailEl?.textContent?.trim() ?? null,
      borderStyle: bcs.borderTopStyle,
      dotBg: dcs.backgroundColor,
      dotBorderWidth: dcs.borderTopWidth,
      left: br.left,
      right: br.right,
      width: br.width,
      height: br.height,
      labelScrollWidth: labelEl.scrollWidth,
      labelClientWidth: labelEl.clientWidth,
      wrapperLeft: wr.left,
      wrapperRight: wr.right,
      frameRight: fr.right,
      clearRight: cr.right,
    };
  });
}

async function readFullAlphaCanvasLabels(page: Page): Promise<readonly string[]> {
  await page.evaluate(() => {
    (window as unknown as CanvasProbeHost).resetBannerPreviewProbe?.();
    document.documentElement.classList.toggle("graph-lab-banner-preview-tick");
  });
  await settle(page);
  const painted = await page.evaluate(() => (window as unknown as CanvasProbeHost).readBannerPreviewProbe?.() ?? []);
  return [...new Set(painted.filter((item) => item.alpha === 1 && !item.text.startsWith("LAYER ")).map((item) => item.text))];
}

async function readZoomPercent(page: Page): Promise<string> {
  return (await page.locator("button[aria-label='Zoom out'] + span").innerText()).trim();
}

describe.skipIf(browser === undefined)("GraphLab FocusBanner hover and focus preview sync in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: real Chromium mouse hover/leave, Tab focus across ask-row and ask-frame, Canvas 2D highlight alpha sync, CSS border-style/truncation bounds, watch/checkPage, and axe-core WCAG 2.2 AA across all 4 skins exist only in a real browser.
  test("desktop and laptop FocusBanner tracks hover and keyboard Tab preview across AskPanel rows without camera drift, overflow, or skin regressions", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await ask.waitFor({ state: "visible" });

    // 1. Unpinned hover keeps FocusBanner absent while still lighting the canvas subgraph.
    const authRowBtn = ask.getByRole("button", { name: /^auth-broker/ }).first();
    const auditRowBtn = ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first();
    await authRowBtn.hover();
    await settle(page);
    expect(await readBanner(page)).toBeNull();
    expect(await readFullAlphaCanvasLabels(page)).toContain("auth-broker");

    // 2. Pinning audit-sink/ingest renders FocusBanner in pinned state (solid border, filled dot, no Preview tag).
    await auditRowBtn.click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const pinned = await readBanner(page);
    expect(pinned).not.toBeNull();
    expect(pinned!.state).toBe("pinned");
    expect(pinned!.label).toBe("audit-sink/ingest");
    expect(pinned!.modeText).toBeNull();
    expect(pinned!.detailText).toBe("4 lit");
    expect(pinned!.borderStyle).toBe("solid");
    expect(pinned!.dotBorderWidth).toBe("0px");
    expect(pinned!.dotBg).not.toBe("rgba(0, 0, 0, 0)");
    expect(Math.round(pinned!.height)).toBe(38);
    const zoomPinned = await readZoomPercent(page);

    // 3. Hovering a different AskPanel row updates FocusBanner to preview auth-broker cleanly with zero camera drift.
    await authRowBtn.hover();
    await settle(page);
    const hovered = await readBanner(page);
    expect(hovered).not.toBeNull();
    expect(hovered!.state).toBe("preview");
    expect(hovered!.label).toBe("auth-broker");
    expect(hovered!.modeText).toBe("Preview");
    expect(hovered!.detailText).toBe("4 lit");
    expect(hovered!.borderStyle).toBe("dashed");
    expect(hovered!.dotBg).toBe("rgba(0, 0, 0, 0)");
    expect(hovered!.dotBorderWidth).toBe("1px");
    expect(Math.round(hovered!.height)).toBe(38);
    expect(hovered!.width).toBeLessThanOrEqual(448.5);
    expect(await readZoomPercent(page)).toBe(zoomPinned);
    const hoverLit = await readFullAlphaCanvasLabels(page);
    expect(hoverLit).toContain("auth-broker");
    expect(hoverLit).toContain("webhook-ingest");

    // 4. Moving pointer off AskPanel restores the pinned audit-sink/ingest banner cleanly.
    await page.mouse.move(640, 420);
    await settle(page);
    const restoredAfterMouse = await readBanner(page);
    expect(restoredAfterMouse?.state).toBe("pinned");
    expect(restoredAfterMouse?.label).toBe("audit-sink/ingest");
    expect(restoredAfterMouse?.modeText).toBeNull();

    // 5. Closing Inspector keeps audit-sink/ingest pinned; keyboard Tab onto auth-broker and its ask-frame shows Preview auth-broker.
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);
    const zoomNoInspector = await readZoomPercent(page);

    await authRowBtn.focus();
    await page.keyboard.press("Tab");
    await settle(page);
    const activeSlot = await page.evaluate(() => ({
      slot: document.activeElement?.getAttribute("data-slot"),
      label: document.activeElement?.getAttribute("aria-label"),
    }));
    expect(activeSlot).toEqual({ slot: "ask-frame", label: "Frame auth-broker on canvas" });

    const tabPreview = await readBanner(page);
    expect(tabPreview).not.toBeNull();
    expect(tabPreview!.state).toBe("preview");
    expect(tabPreview!.label).toBe("auth-broker");
    expect(tabPreview!.modeText).toBe("Preview");
    expect(tabPreview!.detailText).toBe("4 lit");
    expect(tabPreview!.borderStyle).toBe("dashed");
    expect(Math.round(tabPreview!.height)).toBe(38);
    expect(await readZoomPercent(page)).toBe(zoomNoInspector);
    const tabLit = await readFullAlphaCanvasLabels(page);
    expect(tabLit).toContain("auth-broker");
    expect(tabLit).toContain("webhook-ingest");

    // 6. All four skins across light & dark registers pass checkPage and axeDefects in preview state (govuk light-only).
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        const themed = await readBanner(page);
        expect(themed?.state).toBe("preview");
        expect(themed?.label).toBe("auth-broker");
        expect(themed?.width).toBeLessThanOrEqual(448.5);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 7. Blurring out of AskPanel restores pinned audit-sink/ingest; clicking auth-broker commits pin (data-state="pinned").
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await settle(page);
    const restoredAfterBlur = await readBanner(page);
    expect(restoredAfterBlur?.state).toBe("pinned");
    expect(restoredAfterBlur?.label).toBe("audit-sink/ingest");

    await authRowBtn.click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    const committedAuth = await readBanner(page);
    expect(committedAuth?.state).toBe("pinned");
    expect(committedAuth?.label).toBe("auth-broker");
    expect(committedAuth?.modeText).toBeNull();
    expect(committedAuth?.borderStyle).toBe("solid");

    // 8. Pressing Escape clears pinned focus completely.
    await page.mouse.move(640, 420);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await settle(page);
    expect(await readBanner(page)).toBeNull();

    // 9. Long-label preview in Unstated lens stays within 28rem cap with ellipsis clipping and unclipped controls.
    await chooseLens(ask, /Unstated/, false);
    const sitelessRow = ask.getByRole("button", { name: /^Nodes without code declarations/ }).first();
    const unanchoredRow = ask.getByRole("button", { name: new RegExp(`^${LONG_GOVERN_LABEL.replaceAll(".", "\\.")}`) }).first();
    await sitelessRow.click();
    await page.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(page);
    expect((await readBanner(page))?.state).toBe("pinned");

    await unanchoredRow.hover();
    await settle(page);
    const longPreview = await readBanner(page);
    expect(longPreview).not.toBeNull();
    expect(longPreview!.state).toBe("preview");
    expect(longPreview!.modeText).toBe("Preview");
    expect(longPreview!.label).toBe(LONG_GOVERN_LABEL);
    expect(longPreview!.width).toBeLessThanOrEqual(448.5);
    expect(longPreview!.left).toBeGreaterThanOrEqual(longPreview!.wrapperLeft - 0.5);
    expect(longPreview!.right).toBeLessThanOrEqual(longPreview!.wrapperRight + 0.5);
    expect(longPreview!.clearRight).toBeLessThanOrEqual(longPreview!.right + 0.5);
    expect(longPreview!.frameRight).toBeLessThanOrEqual(longPreview!.clearRight);
    expect(longPreview!.labelScrollWidth).toBeGreaterThan(longPreview!.labelClientWidth);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);
    await close(page);

    // 10. Laptop 1024x768 keeps preview FocusBanner cleanly contained and clears hover preview on row leave & scroll.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    await laptopAsk.waitFor({ state: "visible" });
    await laptopAsk.getByRole("button", { name: /^Services/ }).first().click();
    await laptop.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(laptop);
    expect((await readBanner(laptop))?.state).toBe("pinned");

    await laptopAsk.getByRole("button", { name: /^Doors/ }).first().hover();
    await settle(laptop);
    const laptopPreview = await readBanner(laptop);
    expect(laptopPreview?.state).toBe("preview");
    expect(laptopPreview?.label).toBe("Doors");
    expect(laptopPreview?.modeText).toBe("Preview");
    expect(laptopPreview!.width).toBeLessThanOrEqual(448.5);
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);

    // Moving the pointer off the hovered row onto a section heading restores the pinned banner.
    await laptopAsk.getByRole("heading", { name: "What's here" }).hover();
    await settle(laptop);
    const restoredOnHeading = await readBanner(laptop);
    expect(restoredOnHeading?.state).toBe("pinned");
    expect(restoredOnHeading?.label).toBe("Services");
    expect(restoredOnHeading?.modeText).toBeNull();

    // Hovering Secrets and then scrolling AskPanel down past Secrets clears the preview back to pinned Services.
    await laptopAsk.getByRole("button", { name: /^Secrets/ }).first().hover();
    await settle(laptop);
    expect((await readBanner(laptop))?.state).toBe("preview");
    expect((await readBanner(laptop))?.label).toBe("Secrets");

    await laptopAsk.locator("[data-slot=ask-list]").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await settle(laptop);
    const restoredOnScroll = await readBanner(laptop);
    expect(restoredOnScroll?.state).toBe("pinned");
    expect(restoredOnScroll?.label).toBe("Services");
    expect(restoredOnScroll?.modeText).toBeNull();
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);
  }, SLOW);

  // admits: integration: mobile touch Ask overlay pinning and FocusBanner pinned-state rendering without stray preview indicators on 375x812 touch viewports exist only in a mobile browser.
  test("phone 375x812 touch flow keeps pinned FocusBanner clean with no stale preview state", async () => {
    const phone = await open(PHONE, true);
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    const ask = phone.getByRole("complementary", { name: "Ask the graph" });
    await ask.waitFor({ state: "visible" });
    await settle(phone);

    // Tap an above-the-fold row (Services): dismisses overlay and pins FocusBanner cleanly in pinned state.
    await ask.getByRole("button", { name: /^Services/ }).first().tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);
    const firstPin = await readBanner(phone);
    expect(firstPin).not.toBeNull();
    expect(firstPin!.state).toBe("pinned");
    expect(firstPin!.label).toBe("Services");
    expect(firstPin!.modeText).toBeNull();
    expect(firstPin!.borderStyle).toBe("solid");
    expect(firstPin!.left).toBeGreaterThanOrEqual(12);
    expect(firstPin!.right).toBeLessThanOrEqual(363);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    // Reopen Ask and pin Doors instead: FocusBanner reflects Doors in pinned state with zero stale preview state.
    await phone.getByRole("button", { name: /^Ask/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(phone);
    await ask.getByRole("button", { name: /^Doors/ }).first().tap();
    await phone.getByRole("button", { name: "Clear focus (Esc)" }).waitFor({ state: "visible" });
    await settle(phone);
    const secondPin = await readBanner(phone);
    expect(secondPin).not.toBeNull();
    expect(secondPin!.state).toBe("pinned");
    expect(secondPin!.label).toBe("Doors");
    expect(secondPin!.modeText).toBeNull();
    expect(secondPin!.borderStyle).toBe("solid");
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    await close(phone);
  }, SLOW);
});

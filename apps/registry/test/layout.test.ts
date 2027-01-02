/**
 * The browser gate: every component on the showcase, in Chrome, against the built Worker, at four widths in all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 * `UI_SHOTS=<directory>` also writes a screenshot of each state, to look at.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Metric, MetricStrip } from "@sibylline-labs/ui";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import type { Page } from "playwright-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ITEMS } from "../src/registry.ts";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const SHOTS = process.env["UI_SHOTS"];

const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const SCREENS = { phone: PHONE, tablet: TABLET, laptop: LAPTOP, desktop: DESKTOP } as const;
type Screen = keyof typeof SCREENS;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

/** The largest radius any skin gives. */
const CORNERS = { maxRadius: 10 } as const;
const journeys = new WeakMap<Page, Watched>();

async function open(screen: Screen, path = ""): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...SCREENS[screen], reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  journeys.set(page, await watch(page, { ...CORNERS, ...(SHOTS ? { frames: join(SHOTS, `journey-${crypto.randomUUID().slice(0, 8)}`) } : {}) }));
  await page.goto(home() + path, { waitUntil: "networkidle" });
  await waitForHydration(page);
  return page;
}

/* oxlint-disable unicorn/consistent-function-scoping */
/** Waits until nothing on the page has moved for a few frames, because a drawer is moved by script and a skin by transitions. */
const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const places = () => JSON.stringify([...document.querySelectorAll("[role=dialog], [data-slot=toast]")].map((el) => el.getBoundingClientRect()));
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let [last, still] = ["", 0];
    for (let frames = 0; frames < 240 && still < 5; frames += 1) {
      await frame();
      const now = places();
      still = now === last && document.getAnimations().every(({ playState, effect, timeline }) => playState !== "running" || timeline !== document.timeline || effect?.getTiming().iterations === Number.POSITIVE_INFINITY) ? still + 1 : 0;
      last = now;
    }
  });
/* oxlint-enable unicorn/consistent-function-scoping */

/** Ends a journey. Every state it passed through has to stand clean, whatever the test was about. */
async function close(page: Page): Promise<void> {
  expect(await journeys.get(page)?.found()).toEqual([]);
  await page.context().close();
}

type Found = Partial<Record<SkinName, string[]>>;

async function wear(page: Page, skin: SkinName): Promise<void> {
  await page.evaluate((name) => {
    document.documentElement.dataset["skin"] = name;
  }, skin);
  await settle(page);
}

/** Checks the page as currently painted (in `skin`) and optionally writes its `UI_SHOTS` screenshot. */
async function inspectSkin(page: Page, state: string, skin: SkinName): Promise<string[]> {
  const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    const width = page.viewportSize()?.width;
    await page.screenshot({ path: join(SHOTS, `${state}-${width}-${skin}.png`), fullPage: state === "page" });
  }
  return defects;
}

/** The page in every skin, left in the one it came in. A skin with nothing wrong is left out, so `{}` is a pass. */
async function audit(page: Page, state: string): Promise<Found> {
  const found: Found = {};
  const worn = await page.evaluate(() => document.documentElement.dataset["skin"] as SkinName);
  for (const skin of SKIN_NAMES) {
    await wear(page, skin);
    const defects = await inspectSkin(page, state, skin);
    if (defects.length > 0) found[skin] = defects;
  }
  await wear(page, worn);
  return found;
}

/** Runs one of the highlighted command's actions, from the Action Panel. */
async function act(page: Page, name: string): Promise<void> {
  const actions = page.getByRole("combobox", { name: "Search actions" });
  await page.keyboard.press("ControlOrMeta+k");
  await actions.fill(name);
  await page.keyboard.press("Enter");
  await actions.waitFor({ state: "hidden" });
}

const LONG_FIGURES = ["£128,400.00", "£12,400,000.00", "JPY 1,234,567,890"] as const;

const metricStripFor = (figure: string, column: 0 | 1): readonly Metric[] => [
  { label: "Taken today", value: column === 0 ? figure : "£18,204.50", note: "1,204 tickets" },
  { label: "Refunded, including delay claims still being checked", value: column === 1 ? figure : "£312.00", note: "9 claims", tone: "danger" },
  { label: "On time", value: "94.2%", note: "Up 1.1 points", tone: "ok" },
  { label: "Waiting to settle", value: "£2,050.10", note: "By 17:00", tone: "warn" },
];

const inspectMetricStrips = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const docScroll = document.documentElement.scrollWidth;
    const docClient = document.documentElement.clientWidth;
    if (docScroll > docClient) problems.push(`page scrolls sideways: ${docScroll} > ${docClient}`);
    const host = document.querySelector("[data-long-metrics]");
    if (!host) return { problems: ["missing mounted metric strips"], multiRowCounts: [] as number[] };
    const multiRowCounts: number[] = [];
    for (const box of host.querySelectorAll<HTMLElement>("[data-metric-case]")) {
      const label = box.dataset["metricCase"] ?? "unknown";
      const rowTops = new Map<number, number>();
      for (const dd of box.querySelectorAll<HTMLElement>("[data-metric]")) {
        const cell = dd.parentElement;
        if (!cell) continue;
        const cellRect = cell.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(dd);
        const textRect = range.getBoundingClientRect();
        const rects = range.getClientRects();
        const style = getComputedStyle(dd);
        const text = dd.textContent ?? "";
        if (textRect.right > cellRect.right + 1 || textRect.left < cellRect.left - 1) {
          problems.push(`${label}: "${text}" past cell (${Math.round(textRect.right - cellRect.right)}px)`);
        }
        if (dd.scrollWidth > dd.clientWidth + 1) {
          problems.push(`${label}: "${text}" scrollWidth ${dd.scrollWidth} > clientWidth ${dd.clientWidth}`);
        }
        if (style.overflowX !== "visible" || style.textOverflow === "ellipsis") {
          problems.push(`${label}: "${text}" clipped (${style.overflowX}, ${style.textOverflow})`);
        }
        if (rects.length !== 1) {
          problems.push(`${label}: "${text}" wrapped across ${rects.length} lines`);
        }
        const top = Math.round(cellRect.top);
        rowTops.set(top, (rowTops.get(top) ?? 0) + 1);
      }
      multiRowCounts.push(Math.max(0, ...rowTops.values()));
    }
    return { problems, multiRowCounts };
  });

const readGraphLabCanvasMetrics = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const rect = canvas?.getBoundingClientRect();
    const zoomRaw = document.querySelector("button[aria-label='Zoom out'] + span")?.textContent?.trim() ?? "";
    const cue = document.querySelector("[role=group][aria-label='Graph layers']")?.textContent?.trim() ?? null;
    let leftEdgePainted = -1;
    let rightHalfPainted = -1;
    if (canvas && rect && rect.width > 0 && rect.height > 0) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const dpr = canvas.width / rect.width;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = (cx: number, cy: number) => (cy * canvas.width + cx) * 4;
        const baseIdx = px(Math.min(canvas.width - 1, Math.round(2 * dpr)), Math.min(canvas.height - 1, Math.round(2 * dpr)));
        const br = data[baseIdx] ?? 0;
        const bg = data[baseIdx + 1] ?? 0;
        const bb = data[baseIdx + 2] ?? 0;
        const diffFromGround = (cx: number, cy: number) => {
          const i = px(cx, cy);
          return Math.abs((data[i] ?? 0) - br) + Math.abs((data[i + 1] ?? 0) - bg) + Math.abs((data[i + 2] ?? 0) - bb) > 18;
        };
        leftEdgePainted = 0;
        const lxEnd = Math.min(canvas.width - 1, Math.round(4 * dpr));
        const lyStart = Math.round(80 * dpr);
        const lyEnd = Math.max(lyStart, Math.round((rect.height - 80) * dpr));
        for (let y = lyStart; y <= lyEnd; y += 2) {
          for (let x = 0; x <= lxEnd; x += 1) {
            // Require two vertically adjacent non-ground samples so isolated 1px drafting-grid dots at x=0..4 are ignored.
            if (diffFromGround(x, y) && y + 2 <= lyEnd && diffFromGround(x, y + 2)) leftEdgePainted += 1;
          }
        }
        rightHalfPainted = 0;
        const rxStart = Math.round(rect.width * 0.65 * dpr);
        const rxEnd = Math.min(canvas.width - 1, Math.round(rect.width * 0.88 * dpr));
        const ryStart = Math.round(rect.height * 0.22 * dpr);
        const ryEnd = Math.min(canvas.height - 1, Math.round(rect.height * 0.65 * dpr));
        for (let y = ryStart; y <= ryEnd; y += 2) {
          for (let x = rxStart; x <= rxEnd; x += 2) {
            if (diffFromGround(x, y)) rightHalfPainted += 1;
          }
        }
      }
    }
    return {
      cw: Math.round(rect?.width ?? 0),
      zoom: Number.parseInt(zoomRaw, 10),
      cue,
      leftEdgePainted,
      rightHalfPainted,
    };
  });

const inspectGraphLabHeader = (page: Page) =>
  page.evaluate(() => {
    const header = document.querySelector("header");
    const toolbar = header?.querySelector<HTMLElement>("[data-slot=lab-toolbar]");
    const telemetry = header?.querySelector<HTMLElement>("[data-slot=lab-telemetry]");
    const layoutControl = header?.querySelector<HTMLElement>("[role=radiogroup][aria-label='Layout']");
    if (!header || !toolbar || !telemetry) {
      return {
        missing: true,
        wrapped: true,
        visualRows: 0,
        scrollOverflow: true,
        headerH: 0,
        toolbarH: 0,
        teleVisible: false,
        teleText: "",
        teleWrappedBelowControls: true,
        teleOverflowRight: true,
        layoutControlH: 0,
        gapBeforeTele: -1,
      };
    }
    const toolbarRect = toolbar.getBoundingClientRect();
    const teleRect = telemetry.getBoundingClientRect();
    const children = [...toolbar.children]
      .map((el) => ({ rect: el.getBoundingClientRect(), display: getComputedStyle(el).display }))
      .filter(({ rect, display }) => rect.width > 0 && rect.height > 0 && display !== "none");
    let wrapped = false;
    const rowMids: number[] = [];
    for (const child of children) {
      const midY = child.rect.top + child.rect.height / 2;
      if (!rowMids.some((y) => Math.abs(y - midY) < 12)) rowMids.push(midY);
      for (const other of children) {
        if (child.rect.top >= other.rect.bottom - 1) wrapped = true;
      }
    }
    const prevChild = children.length >= 2 ? children.at(-2) : undefined;
    const teleWrappedBelowControls = prevChild ? teleRect.top >= prevChild.rect.bottom - 1 : false;
    const gapBeforeTele = prevChild ? Math.round((teleRect.left - prevChild.rect.right) * 10) / 10 : -1;
    return {
      missing: false,
      wrapped,
      visualRows: rowMids.length,
      scrollOverflow: toolbar.scrollWidth > toolbar.clientWidth,
      headerH: Math.round(header.getBoundingClientRect().height * 10) / 10,
      toolbarH: Math.round(toolbarRect.height * 10) / 10,
      teleVisible: teleRect.width > 0 && teleRect.height > 0,
      teleText: telemetry.textContent?.trim() ?? "",
      teleWrappedBelowControls,
      teleOverflowRight: teleRect.right > toolbarRect.right + 0.5,
      layoutControlH: layoutControl ? Math.round(layoutControl.getBoundingClientRect().height * 10) / 10 : 0,
      gapBeforeTele,
    };
  });

type RecordedCanvasRect = { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };
type RecordedBandsFrame = { readonly rects: readonly RecordedCanvasRect[]; readonly labels: readonly string[] };
type BandsRecorderHost = {
  resetGraphLabBandsFrames?: () => void;
  flushGraphLabBandsFrame?: () => RecordedBandsFrame;
};

async function installGraphLabBandsRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const origBegin = CanvasRenderingContext2D.prototype.beginPath;
    const origMove = CanvasRenderingContext2D.prototype.moveTo;
    const origLine = CanvasRenderingContext2D.prototype.lineTo;
    const origQuad = CanvasRenderingContext2D.prototype.quadraticCurveTo;
    const origFill = CanvasRenderingContext2D.prototype.fill;
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    let pts: [number, number][] = [];
    let curRects: RecordedCanvasRect[] = [];
    let curLabels: string[] = [];
    const host = window as unknown as BandsRecorderHost;
    host.resetGraphLabBandsFrames = () => {
      curRects = [];
      curLabels = [];
    };
    host.flushGraphLabBandsFrame = () => ({ rects: [...curRects], labels: [...curLabels] });

    CanvasRenderingContext2D.prototype.beginPath = function (...args: unknown[]) {
      pts = [];
      return Reflect.apply(origBegin, this, args);
    };
    CanvasRenderingContext2D.prototype.moveTo = function (x, y) {
      pts.push([x, y]);
      return origMove.call(this, x, y);
    };
    CanvasRenderingContext2D.prototype.lineTo = function (x, y) {
      pts.push([x, y]);
      return origLine.call(this, x, y);
    };
    CanvasRenderingContext2D.prototype.quadraticCurveTo = function (cx, cy, x, y) {
      pts.push([cx, cy], [x, y]);
      return origQuad.call(this, cx, cy, x, y);
    };
    CanvasRenderingContext2D.prototype.fill = function (...args: unknown[]) {
      const canvas = this.canvas;
      // Record only the main GraphCanvas (exclude 176x108 minimap).
      if (canvas.clientWidth > 220 && pts.length >= 4) {
        const m = this.getTransform();
        const dpr = window.devicePixelRatio || 1;
        const mapped = pts.map(([x, y]) => [(m.a * x + m.c * y + m.e) / dpr, (m.b * x + m.d * y + m.f) / dpr] as const);
        const xs = mapped.map((p) => p[0]);
        const ys = mapped.map((p) => p[1]);
        const rect = {
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minY: Math.min(...ys),
          maxY: Math.max(...ys),
        };
        const w = rect.maxX - rect.minX;
        const h = rect.maxY - rect.minY;
        if (h > 120 && w > 60 && curRects.some((r) => r.maxY - r.minY <= 48)) {
          curRects = [];
          curLabels = [];
        }
        if (w >= 40 && h >= 12) curRects.push(rect);
      }
      return Reflect.apply(origFill, this, args);
    };
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (this.canvas.clientWidth > 220) curLabels.push(String(text));
      return origFillText.call(this, text, x, y, ...rest);
    };
  });
}

async function verifyGraphLabBandsFrame(page: Page, expectedLabels: readonly string[]): Promise<void> {
  const frame = await page.evaluate(() => (window as unknown as BandsRecorderHost).flushGraphLabBandsFrame?.() ?? { rects: [], labels: [] });
  const columns = frame.rects.filter((r) => r.maxY - r.minY > 120);
  const pills = frame.rects.filter((r) => r.maxY - r.minY <= 48 && r.maxX - r.minX >= 40);
  expect(columns.length).toBeGreaterThanOrEqual(2);
  expect(pills.length).toBeGreaterThanOrEqual(5);

  for (const label of expectedLabels) {
    expect(frame.labels).toContain(label);
  }
  // No showcase label should truncate with an ellipsis in Bands view.
  expect(frame.labels.filter((l) => l.endsWith("…"))).toEqual([]);

  for (const pill of pills) {
    const host = columns.find((c) => pill.minX >= c.minX && pill.maxX <= c.maxX && pill.minY >= c.minY && pill.maxY <= c.maxY);
    expect(host).toBeDefined();
    if (host) {
      expect(pill.minX - host.minX).toBeGreaterThanOrEqual(14);
      expect(host.maxX - pill.maxX).toBeGreaterThanOrEqual(14);
    }
  }
}

async function inspectGraphLabContextTrayOverlap(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const trayEl = document.querySelector<HTMLElement>("[role=region][aria-label='Withheld graph layers']");
    const zoomRaw = document.querySelector("button[aria-label='Zoom out'] + span")?.textContent?.trim() ?? "";
    const cr = canvas?.getBoundingClientRect();
    const tr = trayEl?.getBoundingClientRect();
    const tray =
      cr && tr && tr.width > 0 && tr.height > 0
        ? {
            minX: tr.left - cr.left,
            maxX: tr.right - cr.left,
            minY: tr.top - cr.top,
            maxY: tr.bottom - cr.top,
          }
        : null;
    const frame = (window as unknown as BandsRecorderHost).flushGraphLabBandsFrame?.() ?? { rects: [], labels: [] };
    const columns = frame.rects.filter((r) => r.maxY - r.minY > 120);
    const pills = frame.rects.filter((r) => r.maxY - r.minY <= 48 && r.maxX - r.minX >= 40);
    const pillHits = tray ? pills.filter((p) => p.minX < tray.maxX && p.maxX > tray.minX && p.minY < tray.maxY && p.maxY > tray.minY).length : 0;
    const columnHits = tray ? columns.filter((c) => c.minX < tray.maxX && c.maxX > tray.minX && c.minY < tray.maxY && c.maxY > tray.minY).length : 0;
    const maxPillY = pills.reduce((m, p) => Math.max(m, p.maxY), Number.NEGATIVE_INFINITY);
    const maxColY = columns.reduce((m, c) => Math.max(m, c.maxY), Number.NEGATIVE_INFINITY);
    return {
      zoom: Number.parseInt(zoomRaw, 10),
      trayVisible: tray !== null,
      trayText: trayEl?.textContent?.trim() ?? "",
      pillCount: pills.length,
      columnCount: columns.length,
      labels: frame.labels,
      pillHits,
      columnHits,
      gapPillToTray: tray && Number.isFinite(maxPillY) ? Math.round((tray.minY - maxPillY) * 10) / 10 : null,
      gapColToTray: tray && Number.isFinite(maxColY) ? Math.round((tray.minY - maxColY) * 10) / 10 : null,
    };
  });
}

describe.skipIf(browser === undefined)("the showcase in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  for (const screen of Object.keys(SCREENS) as Screen[]) {
    // admits: integration: only a browser works out overflow, overlap, baselines, corners and the contrast of what is painted.
    test.concurrent(`every component stands clean at ${screen} width in every skin`, async () => {
      const page = await open(screen);
      expect(await audit(page, "page")).toEqual({});
      await close(page);
    }, SLOW);

    for (const skin of SKIN_NAMES) {
      // admits: integration: what opens is placed by script against the screen, so it has its own overflow, scrim and contrast.
      test.concurrent(`what opens stands clean at ${screen} width in ${skin}`, async () => {
        const page = await open(screen, `?skin=${skin}`);
        expect(await page.evaluate(() => document.documentElement.dataset["skin"])).toBe(skin);
        const press = (name: string) => page.getByRole("button", { name, exact: true }).first();
        const states: Record<string, string[]> = {};
        const look = async (state: string) => {
          await settle(page);
          const defects = await inspectSkin(page, state, skin);
          if (defects.length > 0) states[state] = defects;
        };
        const shut = async () => {
          await page.keyboard.press("Escape");
          await page.locator(":popover-open:not([data-slot=toast-region]), :modal").first().waitFor({ state: "hidden" });
        };

        await press("Cancel booking").last().waitFor();
        await page.locator("[data-specimen=dialog]").getByRole("button").first().click();
        await page.getByRole("dialog", { name: "Cancel this booking?" }).waitFor();
        await look("dialog");
        await shut();

        for (const name of ["Open wallet", "Share"]) {
          await press(name).click();
          await page.getByRole("dialog").waitFor();
          await look(`sheet-${name === "Share" ? "bottom" : "right"}`);
          await shut();
        }

        await page.getByRole("combobox", { name: "Class" }).click();
        await page.getByRole("option", { name: "Sleeper" }).waitFor();
        await look("select");
        await shut();

        await (screen === "phone" ? page.getByRole("button", { name: /^From / }).tap() : press("Show stations for From").click());
        await page.getByRole("option", { name: "London Euston" }).waitFor();
        await look("combobox");
        await shut();

        await press("Search this page").click();
        const palette = page.getByRole("dialog", { name: "Command palette" });
        const search = palette.getByRole("combobox").first();
        await palette.waitFor();
        await look("palette");
        await search.fill("booking");
        await palette.getByRole("button", { name: "Actions" }).click();
        await page.getByRole("option", { name: "Copy command" }).waitFor();
        await look("palette-actions");
        await page.keyboard.press("Escape");
        await search.fill("install");
        await search.press("Enter");
        await palette.getByRole("option", { name: /^Combobox/ }).waitFor();
        await look("palette-page");
        for (let back = 0; back < 3; back += 1) await search.press("Escape");
        await palette.waitFor({ state: "hidden" });

        await press("Filter by state").click();
        await page.getByRole("menuitemcheckbox", { name: /^Refunded/ }).waitFor();
        await look("table-filter");
        await shut();
        await page.getByRole("checkbox", { name: "Select Leeds to York" }).click();
        await press("Details of Leeds to York").click();
        await press("Failed").click();
        await look("table-chosen-and-open");

        await press("Lift the cover").click();
        await press("Save ticket").click();
        await press("Pay").click();
        await page.locator("[data-slot=toast]").getByText("Payment refused").waitFor();
        await look("armed-and-toasts");
        expect(states).toEqual({});
        await close(page);
      }, SLOW);
    }
  }

  // admits: integration: the page and the registry are built apart, and a component nobody shows is one the gate never sees.
  test.concurrent("every component in the registry is on the page", async () => {
    const page = await open("desktop");
    const shown = await page.locator("[data-specimen]").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset["specimen"]));
    expect(shown.toSorted()).toEqual(ITEMS.filter(({ type }) => type === "registry:ui").map(({ name }) => name).toSorted());
    await close(page);
  }, SLOW);

  // admits: integration: which rows are listed, ticked and read out after each key is decided by the table, the grid and focus together.
  test.concurrent("a table is searched, sorted, paged, ticked and opened from the keyboard", async () => {
    const page = await open("desktop");
    const table = page.getByRole("table", { name: "Bookings", exact: true });
    const names = () => table.getByRole("rowheader").or(table.getByRole("link")).allInnerTexts();
    const part = page.locator("[data-specimen=data-table]");
    const focused = (name: string) => page.evaluate((label) => document.activeElement?.getAttribute("aria-label") === label, name);

    expect(await table.getByRole("columnheader", { name: "Leaves" }).getAttribute("aria-sort")).toBe("descending");
    await table.getByRole("button", { name: "Price" }).focus();
    await page.keyboard.press("Enter");
    expect(await table.getByRole("columnheader", { name: "Price" }).getAttribute("aria-sort")).not.toBe("none");
    expect(await table.getByRole("columnheader", { name: "Leaves" }).getAttribute("aria-sort")).toBe("none");

    // The last page keeps the focus on the button that led to it.
    const next = part.getByRole("button", { name: "Next page" });
    await next.focus();
    for (let step = 0; step < 6; step += 1) await page.keyboard.press("Enter");
    expect([await part.getByText("Page 5 of 5").isVisible(), await focused("Next page"), await next.getAttribute("aria-disabled")]).toEqual([true, true, "true"]);

    // Words may be in any column, and a search goes back to the first page.
    await part.getByRole("searchbox").fill("york ada");
    expect(new Set(await names())).toEqual(new Set(["Leeds to York"]));
    expect(await part.getByRole("status").first().innerText()).toMatch(/^\d+ of 34/);
    await part.getByRole("searchbox").press("Escape");
    await part.getByRole("button", { name: "Filter by state" }).press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    expect(await table.getByText("Travelled").count()).toBe(0);
    await part.getByRole("button", { name: "Clear", exact: true }).click();
    await part.getByRole("button", { name: "Choose columns" }).click();
    await page.getByRole("menuitemcheckbox", { name: "Rider" }).click();
    await page.keyboard.press("Escape");
    expect(await table.getByRole("columnheader", { name: "Rider" }).count()).toBe(0);

    const refunds = page.getByRole("table", { name: "Bookings to refund" });
    const all = refunds.getByRole("checkbox", { name: /^Select every row/ });
    await refunds.getByRole("checkbox", { name: "Select Leeds to York" }).focus();
    const top = (await refunds.boundingBox())?.y;
    await page.keyboard.press("Space");
    expect([await all.getAttribute("aria-checked"), await part.getByText("1 selected").isVisible(), (await refunds.boundingBox())?.y]).toEqual(["mixed", true, top]);
    await all.click();
    await part.getByRole("button", { name: "Refund", exact: true }).click();
    await page.locator("[data-slot=toast]").getByText("Refund 4?").waitFor();
    await part.getByRole("button", { name: "Clear selection" }).click();
    expect(await all.getAttribute("aria-checked")).toBe("false");

    const opener = part.getByRole("button", { name: "Details of Leeds to York" });
    await opener.press("Enter");
    expect(await opener.getAttribute("aria-expanded")).toBe("true");
    expect(await page.locator(`[id="${await opener.getAttribute("aria-controls")}"]`).innerText()).toContain("Tickets are held");
    await close(page);
  }, SLOW);

  // admits: integration: that what stands over stacked rows, in them and under them starts on the same two lines is known only once it is laid out.
  test.concurrent("on a phone everything in and around a table starts on one of its two columns", async () => {
    const page = await open("phone");
    const strays = () =>
      page.locator("[data-specimen=data-table] [data-stack='4xl']:has(> [data-stack])").evaluateAll((tables) =>
        tables.flatMap((table) => {
          const { left, width } = table.getBoundingClientRect();
          const parts = [...table.querySelectorAll("button[aria-haspopup]:not(tbody *), input[role=searchbox], label:has(select), [role=status], tbody th, tbody td")];
          return parts
            .map((part) => ({ part, at: part.getBoundingClientRect() }))
            .filter(({ part, at }) => at.width > 1 && getComputedStyle(part).position !== "absolute" && getComputedStyle(part).visibility === "visible")
            // The first column gives room to a tick. The second never moves.
            .filter(({ at }) => ![0, 36, (width + 24) / 2].some((line) => Math.abs(at.left - left - line) < 1))
            .map(({ part, at }) => `${part.textContent} at ${Math.round(at.left - left)}`);
        }),
      );
    expect(await strays()).toEqual([]);
    // What can be done to a row is level with its name.
    const level = await page.locator("[data-specimen=table] tbody tr:has([data-actions])").evaluateAll((lines) =>
      lines.map((line) => {
        const [button, name] = ["[data-actions] button", "th"].map((part) => line.querySelector(part)?.getBoundingClientRect() ?? new DOMRect());
        return Math.abs((button?.top ?? 0) + (button?.height ?? 0) / 2 - (name?.top ?? 0) - (name?.height ?? 0) / 2) < 2;
      }),
    );
    expect(level).toEqual([true, true]);
    await page.getByRole("checkbox", { name: "Select Leeds to York" }).tap();
    expect(await strays()).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: focus moving into a modal and back to what opened it exists only in a browser.
  test.concurrent("the menu opens on a phone, closes on Escape and gives the focus back", async () => {
    const page = await open("phone");
    const trigger = page.getByRole("button", { name: "Menu", exact: true });
    await trigger.click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    expect(await menu.getByRole("link").allInnerTexts()).toEqual(["Actions", "Fields", "Surfaces", "Tables", "Registers", "Contrast", "Install"]);
    expect(await audit(page, "menu")).toEqual({});
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
    await close(page);
  }, SLOW);

  // admits: integration: whether the page moves, what a tap focuses and what fits above the keys exist only in a browser.
  test.concurrent("on a phone one tap opens a picker above the keyboard, and the page behind it never moves", async () => {
    const page = await open("phone");
    const errors: string[] = [];
    page.on("pageerror", ({ message }) => errors.push(message));
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    const from = page.getByRole("button", { name: /^From / });
    await from.scrollIntoViewIfNeeded();
    const places = () =>
      page.evaluate(() =>
        [...document.querySelectorAll(":is([data-specimen=combobox], [data-specimen=select]) [data-slot=field] > :is(label, button)")].map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return [el.textContent, x, y, width, height];
        }),
      );
    const before = await places();
    expect((await from.boundingBox())?.height).toBe(44);

    await from.tap();
    const picker = page.getByRole("dialog", { name: "From" });
    const search = picker.getByRole("combobox", { name: "From" });
    await picker.waitFor();
    expect(await search.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await picker.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 812 });
    expect(await places()).toEqual(before);
    expect(await picker.getByRole("heading", { name: "From" }).isVisible()).toBe(true);
    const hints = ["type", "inputmode", "enterkeyhint", "autocomplete", "autocorrect"];
    expect(await search.evaluate((el, names) => names.map((name) => el.getAttribute(name)), hints)).toEqual(["search", "search", "search", "off", "off"]);

    const wholeOptions = () =>
      picker.getByRole("option").evaluateAll((all) => {
        const list = all[0]?.closest("[role=listbox]")?.getBoundingClientRect();
        return all.filter((el) => list && el.getBoundingClientRect().top >= list.top && el.getBoundingClientRect().bottom <= list.bottom).length;
      });
    // The keyboard resizes the page, as the viewport of this page asks.
    await page.setViewportSize({ width: 375, height: 420 });
    await page.waitForFunction(() => document.querySelector("[role=dialog]")?.getBoundingClientRect().height === 420);
    expect(await wholeOptions()).toBeGreaterThanOrEqual(4);
    expect(await picker.getByRole("button", { name: "Close" }).isVisible()).toBe(true);

    // The keyboard lies over the page and pans it, as in Safari.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { configurable: true, get: () => 420 });
      Object.defineProperty(visualViewport, "offsetTop", { configurable: true, get: () => 60 });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await page.waitForFunction(() => document.querySelector("[role=dialog]")?.getBoundingClientRect().top === 60);
    expect(await picker.boundingBox()).toEqual({ x: 0, y: 60, width: 375, height: 420 });
    expect(await wholeOptions()).toBeGreaterThanOrEqual(4);

    // Putting the keyboard away blurs the search, and leaves the picker.
    await search.blur();
    await picker.getByRole("button", { name: "Clear" }).tap();
    expect(await search.inputValue()).toBe("");
    expect(await search.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await picker.getByRole("button", { name: "Clear" }).isVisible()).toBe(false);
    await picker.getByRole("button", { name: "Close" }).tap();
    await picker.waitFor({ state: "hidden" });
    expect(await places()).toEqual(before);
    const focused = async () => page.waitForFunction((el) => el === document.activeElement, await from.elementHandle(), { timeout: 2000 });
    await focused();

    await from.tap();
    await search.fill("eus");
    await picker.getByRole("option", { name: "London Euston" }).tap();
    await picker.waitFor({ state: "hidden" });
    expect(await from.innerText()).toBe("London Euston (EUS)");
    await focused();

    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport ?? {}, "height");
      Reflect.deleteProperty(visualViewport ?? {}, "offsetTop");
    });
    await page.setViewportSize({ width: 375, height: 420 });
    await from.tap();
    await picker.waitFor();
    expect(await audit(page, "picker-keyboard")).toEqual({});
    expect(errors).toEqual([]);
    await close(page);
  }, SLOW);

  // admits: integration: which of the page, the palette and its panel answers a key depends on focus and layers a browser holds.
  test.concurrent("the palette opens from a text field, and every key steps in or back by one", async () => {
    const page = await open("desktop");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const search = palette.getByRole("combobox").first();
    const lit = palette.locator("[role=option][data-highlighted]");
    const from = page.getByRole("combobox", { name: "From" });
    await from.focus();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("skn");
    expect(await lit.innerText()).toBe("Change the skin");
    expect((await lit.locator("mark").allInnerTexts()).join("")).toBe("skn");
    // Typing finds a command and does not run it.
    expect(await palette.isVisible()).toBe(true);

    await page.keyboard.press("Enter");
    await palette.getByText("Command palette › Change the skin").waitFor();
    expect(await search.inputValue()).toBe("");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.documentElement.dataset["skin"] === "fluid");
    expect(await palette.isVisible()).toBe(true);
    await page.keyboard.press("Backspace");
    expect(await search.inputValue()).toBe("skn");

    await page.keyboard.press("Enter");
    await page.keyboard.type("gbr");
    await page.keyboard.press("ControlOrMeta+k");
    const actions = page.getByRole("combobox", { name: "Search actions" });
    await actions.waitFor();
    await page.keyboard.press("ControlOrMeta+k");
    await actions.waitFor({ state: "hidden" });
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("pin");
    const steps = async () => [await actions.isVisible().then((shown) => (shown ? actions.inputValue() : "shut")), await search.inputValue(), await palette.getByRole("button", { name: "Back" }).isVisible()];
    const unwound: unknown[] = [await steps()];
    for (let step = 0; step < 5; step += 1) {
      await page.keyboard.press("Escape");
      await settle(page);
      unwound.push(await steps());
    }
    expect(unwound).toEqual([["pin", "gbr", true], ["", "gbr", true], ["shut", "gbr", true], ["shut", "", true], ["shut", "skn", false], ["shut", "", false]]);
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    expect(await from.evaluate((el) => el === document.activeElement)).toBe(true);
    await close(page);
  }, SLOW);

  // admits: integration: the clipboard, storage and a reload are the browser's, and a reset has to outlive them too.
  test.concurrent("pins and use outlive a reload, a reset clears them, and a command is copied", async () => {
    const page = await open("desktop");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const specimen = page.locator("[data-specimen=command-palette]");
    const groups = async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await palette.waitFor();
      return palette.getByRole("group").evaluateAll((all) => all.slice(0, 3).map((el) => (el as HTMLElement).innerText.split("\n").slice(0, 2)));
    };
    expect(await groups()).toEqual([["On this page", "Refund this booking"], ["Booking", "Check for delays"], ["Sections", "Go to actions"]]);
    await page.keyboard.type("contrast");
    await page.keyboard.press("ControlOrMeta+Shift+p");
    await palette.getByLabel("Pinned", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.type("delays");
    await page.keyboard.press("Enter");
    await palette.getByText("Working…").waitFor();
    await palette.waitFor({ state: "hidden" });
    await specimen.getByText("No delays").waitFor();

    await page.reload({ waitUntil: "networkidle" });
    await waitForHydration(page);
    expect(await groups()).toEqual([["Pinned", "Go to contrast"], ["On this page", "Refund this booking"], ["Recent", "Check for delays"]]);
    await page.keyboard.type("delays");
    await act(page, "reset ranking for this");
    await page.keyboard.press("Escape");
    await page.keyboard.type("contrast");
    await act(page, "unpin");
    await page.reload({ waitUntil: "networkidle" });
    await waitForHydration(page);
    expect((await groups()).map(([name]) => name)).toEqual(["On this page", "Booking", "Sections"]);

    await page.keyboard.press("ControlOrMeta+Shift+c");
    await page.locator("[data-slot=toast]").getByText("Copied").waitFor();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("trains refund bk_0412");
    expect(await palette.isVisible()).toBe(false);
    await close(page);
  }, SLOW);

  // admits: integration: a promise that fails, the shift key and a focus set elsewhere on the page meet only in the running palette.
  test.concurrent("what is in focus comes first, Shift+Enter does the other thing, and a failure keeps the palette open", async () => {
    const page = await open("desktop");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const specimen = page.locator("[data-specimen=command-palette]");
    const look = page.getByRole("switch", { name: "Look at a booking" });
    await look.click();
    await page.keyboard.press("ControlOrMeta+k");
    expect((await palette.getByRole("group").first().innerText()).split("\n").slice(0, 2)).toEqual(["Focused: Edinburgh to York", "Refund this booking"]);
    expect(await palette.getByText("Edinburgh to York", { exact: true }).isVisible()).toBe(true);
    await page.keyboard.press("Shift+Enter");
    await specimen.getByText("Refunded, and kept the seat").waitFor();
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.press("Enter");
    await specimen.getByText("Refunded Edinburgh to York").waitFor();
    for (const [name, outcome] of [["send", "Sent the receipt"], ["keep the seat", "Refunded, and kept the seat"], ["run", "Refunded Edinburgh to York"]] as const) {
      await page.keyboard.press("ControlOrMeta+k");
      await act(page, name);
      await specimen.getByText(outcome).waitFor();
      await palette.waitFor({ state: "hidden" });
    }
    await look.click();
    await page.keyboard.press("ControlOrMeta+k");
    expect(await palette.getByText("Edinburgh to York").count()).toBe(0);
    await page.keyboard.type("hold");
    await page.keyboard.press("Enter");
    await palette.getByRole("status").getByText("Hold a seat: Failed. Try again").waitFor({ state: "attached" });
    expect(await palette.getByRole("option", { name: /Failed\. Try again/ }).isVisible()).toBe(true);

    // One that ends once the user has gone on leaves them where they are, and one that fails then still says so.
    await page.keyboard.press("Enter");
    await palette.getByText("Working…").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.type("delays");
    await page.locator("[data-slot=toast]").getByText("Hold a seat").waitFor();
    await page.keyboard.press("Enter");
    await palette.getByText("Working…").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.type("skin");
    await specimen.getByText("No delays").waitFor();
    expect(await palette.getByRole("combobox").inputValue()).toBe("skin");
    await close(page);
  }, SLOW);

  // admits: integration: a modal holds the page's shortcuts and its focus, and only a browser stacks one over another.
  test.concurrent("the palette opens over a dialog, and gives it back", async () => {
    const page = await open("desktop");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const question = page.getByRole("dialog", { name: "Cancel this booking?" });
    await page.locator("[data-specimen=dialog]").getByRole("button").first().click();
    await question.waitFor();
    await page.keyboard.press("ControlOrMeta+k");
    await palette.waitFor();
    await page.keyboard.type("go to fields");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search actions" }).waitFor();
    for (let back = 0; back < 3; back += 1) await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    expect(await question.isVisible()).toBe(true);
    expect(await question.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await close(page);
  }, SLOW);

  // admits: integration: the room above a keyboard, and the task a tap's focus lands in, exist only in a browser.
  test.concurrent("on a phone the palette fills the screen above the keyboard, and a page that fails to load can be tried again", async () => {
    const page = await open("phone");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const focused = page.evaluate(async () => {
      const trigger = document.querySelector<HTMLElement>("header [aria-label='Search this page']");
      await new Promise((tapped) => trigger?.addEventListener("click", () => setTimeout(tapped), { once: true }));
      return document.activeElement?.getAttribute("role");
    });
    await page.getByRole("button", { name: "Search this page" }).tap();
    expect(await focused).toBe("combobox");
    expect(await palette.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 812 });

    // The keyboard lies over the page and pans it, as in Safari.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { configurable: true, get: () => 420 });
      Object.defineProperty(visualViewport, "offsetTop", { configurable: true, get: () => 60 });
      visualViewport?.dispatchEvent(new Event("resize"));
    });
    await page.waitForFunction(() => document.querySelector("[role=dialog]")?.getBoundingClientRect().top === 60);
    expect(await palette.boundingBox()).toEqual({ x: 0, y: 60, width: 375, height: 420 });
    expect(await palette.getByRole("button", { name: "Actions" }).isVisible()).toBe(true);
    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport ?? {}, "height");
      Reflect.deleteProperty(visualViewport ?? {}, "offsetTop");
      visualViewport?.dispatchEvent(new Event("resize"));
    });

    await page.route("**/r/registry.json", (route) => route.abort(), { times: 1 });
    await palette.getByRole("option", { name: /^Install a component/ }).tap();
    await palette.getByText("This list did not load.").waitFor();
    expect(await audit(page, "palette-failed")).toEqual({});
    // Each of these goes away when it is tapped, and must leave the focus, and so the keyboard, with the search.
    const search = palette.getByRole("combobox");
    await palette.getByRole("button", { name: "Try again" }).tap();
    await palette.getByRole("option", { name: /^Badge/ }).waitFor();
    await page.keyboard.type("bad");
    expect(await search.inputValue()).toBe("bad");
    await palette.getByRole("button", { name: "Back" }).tap();
    await page.keyboard.type("go");
    expect(await search.inputValue()).toBe("go");
    await palette.getByRole("option", { name: "Go to install" }).tap();
    await palette.waitFor({ state: "hidden" });
    expect(new URL(page.url()).hash).toBe("#install");
    await close(page);
  }, SLOW);

  // admits: integration: typing, the highlighted option and what the field holds after it run through a real input.
  test.concurrent("a station is found by its code from the keyboard, and a search that finds none keeps the last", async () => {
    const page = await open("desktop");
    const from = page.getByRole("combobox", { name: "From" });
    await from.fill("eus");
    expect(await page.getByRole("option").allInnerTexts()).toEqual([expect.stringContaining("London Euston")]);
    await from.press("Enter");
    expect(await from.inputValue()).toBe("London Euston (EUS)");
    await from.fill("zzz");
    await page.locator('[data-slot="combobox-empty"]', { hasText: "No station matches" }).waitFor();
    await from.press("Escape");
    await from.blur();
    expect(await from.inputValue()).toBe("London Euston (EUS)");
    await close(page);
  }, SLOW);

  // admits: integration: the second press has to do nothing until the first, whatever the markup says.
  test.concurrent("the interlock fires only while its cover is up, and closes behind itself", async () => {
    const page = await open("desktop");
    const guard = page.locator("[data-specimen=armed-interlock]");
    const fire = guard.getByRole("button", { name: "Release £12,400.00" });
    await fire.dispatchEvent("click");
    expect(await guard.getByText("Released 0 times").isVisible()).toBe(true);
    await guard.getByRole("button", { name: "Lift the cover" }).click();
    await fire.click();
    await guard.getByText("Released 1 time").waitFor();
    expect(await fire.isDisabled()).toBe(true);
    await close(page);
  }, SLOW);

  // admits: integration: the script in the head, storage and the address only meet in a browser.
  test.concurrent("a shared skin applies before any app script, and a choice is kept", async () => {
    const page = await open("desktop", "?skin=govuk");
    const skin = () => page.evaluate(() => document.documentElement.dataset["skin"]);
    const bare = await page.context().newPage();
    await bare.route("**/*.js", (route) => route.abort());
    await bare.goto(`${home()}?skin=gbr`);
    expect(await bare.evaluate(() => document.documentElement.dataset["skin"])).toBe("gbr");
    expect(await skin()).toBe("govuk");
    expect(await bare.evaluate(() => localStorage.getItem("sibylline-ui:skin"))).toBe("gbr");
    await page.getByRole("radiogroup", { name: "Skin of this page" }).getByRole("radio", { name: "Fluid" }).click();
    expect(new URL(page.url()).searchParams.get("skin")).toBe("fluid");
    await page.goto(`${home()}?skin=nonsense`);
    await waitForHydration(page);
    expect(await skin()).toBe("fluid");
    await close(page);
  }, SLOW);

  // admits: integration: the clipboard is the browser's, and the label must follow what it did.
  test.concurrent("the copy button copies, and says so", async () => {
    const page = await open("desktop");
    const specimen = page.locator("[data-specimen=copy-button]");
    await specimen.getByRole("button").click();
    await specimen.getByRole("status").filter({ hasText: "Copied" }).waitFor();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("bunx shadcn add @sibylline-labs/button");
    await close(page);
  }, SLOW);

  // admits: integration: computed accessible name, axe label-content-name-mismatch, CSS Grid width stability across skin fonts and single role=status exposure exist only in a real browser.
  test.concurrent("the copy button keeps its accessible name, width and single announcement across skins", async () => {
    const page = await open("desktop");
    const cases = [
      {
        host: page.locator("[data-specimen=copy-button]"),
        expectedText: "bunx shadcn add @sibylline-labs/button",
        names: { idle: "Copy command", done: "Copied", refused: "Not allowed" },
        visible: { idle: "Copy command", done: "Copied", refused: "Not allowed" },
      },
      {
        host: page.locator("#install + div"),
        expectedText: "bunx shadcn add https://ui.sibylline.group/r/tokens.json",
        names: { idle: "Copy install command", done: "Copied, Copy install command", refused: "Not allowed, Copy install command" },
        visible: { idle: "Copy", done: "Copied", refused: "Not allowed" },
      },
    ] as const;

    const verify = async (
      host: ReturnType<Page["locator"]>,
      expectedName: string,
      expectedVisible: string,
      expectedStatus: string,
      expectedBox: { readonly width: number; readonly height: number },
    ): Promise<void> => {
      const button = host.getByRole("button");
      const status = host.getByRole("status");
      expect(await host.getByRole("button", { name: expectedName, exact: true }).count()).toBe(1);
      expect(await button.getAttribute("aria-live")).toBeNull();
      expect(await button.locator("[aria-live], [role=status]").count()).toBe(0);
      expect(await status.count()).toBe(1);
      expect(await status.textContent()).toBe(expectedStatus);
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.abs((box?.width ?? 0) - expectedBox.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box?.height ?? 0) - expectedBox.height)).toBeLessThanOrEqual(0.5);
      const activeFaces = await button.locator(":scope > span > span").evaluateAll((spans) =>
        spans
          .filter((span) => getComputedStyle(span).visibility === "visible")
          .map((span) => ({ text: span.textContent, ariaHidden: span.getAttribute("aria-hidden") })),
      );
      expect(activeFaces).toEqual([{ text: expectedVisible, ariaHidden: null }]);
      const hiddenFaces = await button.locator(":scope > span > span").evaluateAll((spans) =>
        spans
          .filter((span) => getComputedStyle(span).visibility !== "visible")
          .map((span) => span.getAttribute("aria-hidden")),
      );
      expect(hiddenFaces).toEqual(["true", "true"]);
      expect(await axeDefects(page)).toEqual([]);
      // Confirm the 2.4s timer did not expire mid-audit.
      expect(await status.textContent()).toBe(expectedStatus);
    };

    const waitForIdle = async (item: (typeof cases)[number]): Promise<void> => {
      await item.host.getByRole("button", { name: item.names.idle, exact: true }).waitFor({ timeout: 5000 });
      await item.host.getByRole("status").filter({ hasText: /^$/ }).waitFor({ state: "attached", timeout: 5000 });
    };

    const idleBoxes = new Map<string, { readonly width: number; readonly height: number }>();
    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      for (const [index, item] of cases.entries()) {
        const box = await item.host.getByRole("button").boundingBox();
        if (!box) throw new Error(`missing CopyButton bounding box in ${skin}`);
        const size = { width: box.width, height: box.height };
        idleBoxes.set(`${skin}:${index}`, size);
        await verify(item.host, item.names.idle, item.visible.idle, "", size);
      }
    }

    // Isolate each CopyButton's 2.4s timer across cases so a sibling timer cannot expire mid-axeDefects(page).
    for (const [index, item] of cases.entries()) {
      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        await item.host.getByRole("button").click();
        await item.host.getByRole("status").filter({ hasText: "Copied" }).waitFor();
        await settle(page);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(item.expectedText);
        const size = idleBoxes.get(`${skin}:${index}`);
        if (!size) throw new Error(`missing idle box for ${skin}:${index}`);
        await verify(item.host, item.names.done, item.visible.done, "Copied", size);
      }
      await waitForIdle(item);
    }

    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException("Not allowed", "NotAllowedError")) },
      });
    });

    for (const [index, item] of cases.entries()) {
      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        await item.host.getByRole("button").click();
        await item.host.getByRole("status").filter({ hasText: "Not allowed" }).waitFor();
        await settle(page);
        const size = idleBoxes.get(`${skin}:${index}`);
        if (!size) throw new Error(`missing idle box for ${skin}:${index}`);
        await verify(item.host, item.names.refused, item.visible.refused, "Not allowed", size);
      }
      if (index < cases.length - 1) await waitForIdle(item);
    }

    // Wait for all CopyButton cases to return to idle with empty status before running full-page axe audits.
    const lastSkin = SKIN_NAMES.at(-1);
    if (!lastSkin) throw new Error("missing skin");
    for (const item of cases) {
      await waitForIdle(item);
    }
    await settle(page);
    for (const [index, item] of cases.entries()) {
      const size = idleBoxes.get(`${lastSkin}:${index}`);
      if (!size) throw new Error(`missing idle box for ${lastSkin}:${index}`);
      await verify(item.host, item.names.idle, item.visible.idle, "", size);
    }

    await close(page);
  }, SLOW);

  // admits: integration: CSS :hover specificity against data-checked, skin token resolution and painted WCAG contrast exist only in a browser.
  test.concurrent("a hovered selected segment keeps segment-ink contrast in every skin", async () => {
    const page = await open("desktop");
    const checked = page.locator("[data-specimen=segmented-control] [data-checked]").first();
    await checked.scrollIntoViewIfNeeded();
    const checkAllSkins = async (): Promise<void> => {
      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        await page.mouse.move(0, 0);
        await settle(page);
        const before = await checked.evaluate((el) => {
          const resolve = (token: string): string => {
            const probe = document.createElement("canvas").getContext("2d");
            const raw = getComputedStyle(el).getPropertyValue(token).trim();
            if (!probe || !raw) return "";
            probe.fillStyle = raw;
            probe.fillRect(0, 0, 1, 1);
            const { data } = probe.getImageData(0, 0, 1, 1);
            return `rgb(${data[0] ?? 0}, ${data[1] ?? 0}, ${data[2] ?? 0})`;
          };
          return {
            color: getComputedStyle(el).color,
            segmentInk: resolve("--color-segment-ink"),
            ink: resolve("--color-ink"),
          };
        });
        await checked.hover();
        await settle(page);
        const hovered = await checked.evaluate((el) => ({
          color: getComputedStyle(el).color,
          matchesHover: el.matches(":hover"),
        }));
        expect(hovered.matchesHover).toBe(true);
        expect(hovered.color).toBe(before.color);
        expect(hovered.color).toBe(before.segmentInk);
        expect(hovered.color).not.toBe(before.ink);
        expect(await axeDefects(page)).toEqual([]);
      }
    };

    await checkAllSkins();
    // Mirror consumer stylesheets whose data-checked variant has lower specificity than :hover (e.g. :where([data-checked])).
    await page.addStyleTag({
      content: "@layer utilities { @media (hover: hover) { .hover\\:text-ink:hover { color: var(--color-ink); } } }",
    });
    await checkAllSkins();
    await close(page);
  }, SLOW);

  // admits: integration: monospace glyph widths, CSS Grid auto-fit stacking, container-query font sizing, cell containment and subgrid baselines across all four skins exist only in a real browser.
  test.concurrent("long figures fit their cell at phone width in every skin and keep a shared baseline", async () => {
    const strips = [
      ...LONG_FIGURES.flatMap((figure) =>
        ([0, 1] as const).map((column) =>
          createElement("div", { key: `page-${figure}-${column}`, "data-metric-case": `page:${figure}:col-${column}` }, createElement(MetricStrip, { metrics: metricStripFor(figure, column) })),
        ),
      ),
      ...LONG_FIGURES.flatMap((figure) =>
        ([0, 1] as const).map((column) =>
          createElement(
            "div",
            { key: `panel-${figure}-${column}`, "data-metric-case": `panel:${figure}:col-${column}`, className: "p-4" },
            createElement(MetricStrip, { metrics: metricStripFor(figure, column) }),
          ),
        ),
      ),
      createElement(
        "div",
        { key: "stack-jpy", "data-metric-case": "stack:JPY 1,234,567,890" },
        createElement(MetricStrip, {
          stack: true,
          metrics: [
            { label: "Reconciliation claims pending", value: "JPY 1,234,567,890", note: "9 claims", tone: "danger" },
            { label: "Taken today", value: "£12,400,000.00", note: "1,204 tickets" },
          ],
        }),
      ),
      createElement(
        "div",
        { key: "narrow-jpy", "data-metric-case": "narrow:JPY 1,234,567,890", style: { width: "220px" } },
        createElement(MetricStrip, {
          metrics: [
            { label: "Taken today", value: "JPY 1,234,567,890", note: "1,204 tickets" },
            { label: "Waiting to settle", value: "£12,400,000.00", note: "By 17:00", tone: "warn" },
          ],
        }),
      ),
    ];
    const markup = renderToStaticMarkup(createElement("div", { className: "grid gap-6", "data-long-metrics": "" }, strips));

    const phone = await open("phone");
    await phone.locator("[data-specimen=metric-strip]").evaluate((article, html) => {
      article.insertAdjacentHTML("beforeend", html);
    }, markup);
    const phoneFindings: Found = {};
    for (const skin of SKIN_NAMES) {
      await wear(phone, skin);
      const { problems } = await inspectMetricStrips(phone);
      const defects = [...problems, ...(await checkPage(phone, CORNERS))];
      if (defects.length > 0) phoneFindings[skin] = defects;
    }
    expect(phoneFindings).toEqual({});
    await phone.locator("[data-long-metrics] [data-metric-case]").first().scrollIntoViewIfNeeded();
    await close(phone);

    // At tablet width the long-figure strips lay out across multiple columns, proving shared baseline across mixed-height labels.
    const tablet = await open("tablet");
    await tablet.locator("[data-specimen=metric-strip]").evaluate((article, html) => {
      article.insertAdjacentHTML("beforeend", html);
    }, markup);
    const tabletFindings: Found = {};
    for (const skin of SKIN_NAMES) {
      await wear(tablet, skin);
      const { problems, multiRowCounts } = await inspectMetricStrips(tablet);
      const nonMulti = multiRowCounts.slice(0, LONG_FIGURES.length * 2).filter((count) => count < 2);
      const defects = [
        ...problems,
        ...(nonMulti.length > 0 ? [`expected >=2 columns per row at tablet width, got counts: ${multiRowCounts.join(",")}`] : []),
        ...(await checkPage(tablet, CORNERS)),
      ];
      if (defects.length > 0) tabletFindings[skin] = defects;
    }
    expect(tabletFindings).toEqual({});
    await close(tablet);
  }, SLOW);

  for (const screen of ["phone", "laptop", "desktop"] as const) {
    // admits: integration: HiDPI Canvas 2D paint, toolbar layout, Ask panel, Inspector overlay and WCAG contrast exist only in a real browser.
    test.concurrent(`graph-lab renders cleanly at ${screen} width in every skin`, async () => {
      const page = await open(screen, "graph-lab");
      await page.locator("canvas").first().waitFor({ state: "visible" });
      await settle(page);
      expect(await audit(page, "graph-lab")).toEqual({});
      if (screen === "laptop") {
        await page.getByRole("radio", { name: "Rings" }).click();
        await settle(page);
        expect(await audit(page, "graph-lab-rings")).toEqual({});
      }
      if (screen === "phone") {
        // Off-screen layer cue is visible on phone and advances layers cleanly.
        const cue = page.getByRole("group", { name: "Graph layers" });
        await cue.waitFor({ state: "visible" });
        const beforeText = await cue.innerText();
        await cue.getByRole("button", { name: "Next layer" }).click();
        await settle(page);
        expect(await cue.innerText()).not.toBe(beforeText);
        expect(await audit(page, "graph-lab-step")).toEqual({});

        await page.getByRole("button", { name: "Key", exact: true }).click();
        await settle(page);
        expect(await audit(page, "graph-lab-key")).toEqual({});
        await page.getByRole("button", { name: "Key", exact: true }).click();
        await page.getByRole("button", { name: /^Ask/ }).click();
        await settle(page);
        expect(await audit(page, "graph-lab-ask")).toEqual({});
        await page.getByRole("button", { name: /^Graph/ }).click();
        await settle(page);

        await page.getByRole("button", { name: "Controls" }).click();
        await settle(page);
        await page.getByRole("radio", { name: "Rings" }).click();
        await settle(page);
        await page.getByRole("button", { name: "Hide" }).click();
        await settle(page);
        expect(await audit(page, "graph-lab-rings")).toEqual({});
      }
      await close(page);
    }, SLOW);
  }

  // admits: integration: opening zoom, header/estate boundary count reconciliation, and AskPanel title/figure baselines exist only in a real browser.
  test.concurrent("graph-lab keeps opening zoom legible, reconciles boundary counts, and aligns AskPanel figures", async () => {
    const page = await open("desktop", "graph-lab");
    await page.locator("canvas").first().waitFor({ state: "visible" });
    await settle(page);

    // Header total reconciles with per-estate counts + boundary nodes (storefront 6 + platform 18 + 6 boundary = 30).
    await page.locator("[data-slot=lab-telemetry]").getByText(/30 nodes \(6 boundary\)/).waitFor({ state: "visible" });
    await page.locator("li", { hasText: "+6 boundary nodes" }).waitFor({ state: "visible" });

    // Opening zoom stays legible (>= 65%) rather than shrinking to ~48%.
    const zoomText = await page.locator("button[aria-label='Zoom out'] + span").innerText();
    expect(Number.parseInt(zoomText, 10)).toBeGreaterThanOrEqual(65);

    // AskPanel right-hand figures share the row title's typographic baseline and sit flush with the panel edge.
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const alignment = await ask.evaluate((panel) => {
      const panelRight = panel.getBoundingClientRect().right;
      const rows = [...panel.querySelectorAll("li")].flatMap((li) => {
        const title = li.querySelector("[data-slot=ask-title]");
        const figure = li.querySelector("[data-slot=ask-figure]");
        if (!title || !figure) return [];
        const titleRect = title.getBoundingClientRect();
        const figureRect = figure.getBoundingClientRect();
        // Only check single-line titles for baseline comparison against the figure on line 1.
        if (titleRect.height > 28) return [];
        const [titleBase, figureBase] = [title, figure].map((el) => {
          const mark = el.appendChild(document.createElement("span"));
          mark.style.display = "inline-block";
          const bottom = mark.getBoundingClientRect().bottom;
          mark.remove();
          return bottom;
        });
        return [{
          baselineDelta: Math.abs((titleBase ?? 0) - (figureBase ?? 0)),
          rightGap: panelRight - figureRect.right,
        }];
      });
      return rows;
    });
    expect(alignment.length).toBeGreaterThanOrEqual(5);
    for (const row of alignment) {
      expect(row.baselineDelta).toBeLessThanOrEqual(2);
      expect(row.rightGap).toBeLessThanOrEqual(26);
    }

    await close(page);
  }, SLOW);

  // admits: integration: switching layouts, clicking Ask rows and opening the Node Inspector combine canvas hit-testing, DOM overlays and focus.
  test.concurrent("graph-lab supports layout switching, Ask lenses and node inspection", async () => {
    const page = await open("desktop", "graph-lab");
    const canvas = page.locator("canvas").first();
    await canvas.waitFor({ state: "visible" });
    const canvasBox = await canvas.boundingBox();
    expect(canvasBox?.width ?? 0).toBeGreaterThan(400);
    expect(canvasBox?.height ?? 0).toBeGreaterThan(400);

    await page.getByRole("radio", { name: "Rings" }).click();
    await settle(page);
    expect(await audit(page, "graph-lab-rings")).toEqual({});
    await page.getByRole("radio", { name: "Bands" }).click();
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await audit(page, "graph-lab-inspector")).toEqual({});
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await close(page);
  }, SLOW);

  // admits: integration: computed Chromium accessible name, axe label-content-name-mismatch, skin layout stability, real clipboard write/refusal, and single role=status live-region exposure exist only in a real browser.
  test.concurrent("graph-lab Inspector CopyId keeps its accessible name, layout and single announcement across skins", async () => {
    const page = await open("desktop", "graph-lab");
    await page.locator("canvas").first().waitFor({ state: "visible" });
    await settle(page);

    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    const verifyCopyId = async (label: string, value: string): Promise<void> => {
      const expectedName = `Copy ${label}: ${value}`;
      const expectedCopied = `${label} copied`;
      const button = inspector.getByRole("button", { name: expectedName, exact: true });
      const status = inspector.getByRole("status");

      const assertState = async (
        expectedStatus: string,
        expectedBox: { readonly width: number; readonly height: number },
      ): Promise<void> => {
        expect(await button.count()).toBe(1);
        expect(await button.textContent()).toBe(value);
        expect(await button.getAttribute("aria-live")).toBeNull();
        expect(await button.locator("[aria-live], [role=status]").count()).toBe(0);
        expect(await status.count()).toBe(1);
        expect(await status.textContent()).toBe(expectedStatus);
        const box = await button.boundingBox();
        expect(box).not.toBeNull();
        expect(Math.abs((box?.width ?? 0) - expectedBox.width)).toBeLessThanOrEqual(0.5);
        expect(Math.abs((box?.height ?? 0) - expectedBox.height)).toBeLessThanOrEqual(0.5);
        expect(await axeDefects(page)).toEqual([]);
        // Confirm the 1.5s timer did not expire mid-audit.
        expect(await status.textContent()).toBe(expectedStatus);
        expect(await checkPage(page, CORNERS)).toEqual([]);
      };

      const idleBoxes = new Map<SkinName, { readonly width: number; readonly height: number }>();
      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const box = await button.boundingBox();
        if (!box) throw new Error(`missing CopyId bounding box for ${label} in ${skin}`);
        const size = { width: box.width, height: box.height };
        idleBoxes.set(skin, size);
        await assertState("", size);
      }

      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const size = idleBoxes.get(skin);
        if (!size) throw new Error(`missing idle box for ${label} in ${skin}`);
        await page.evaluate(() => navigator.clipboard.writeText(""));
        await button.click();
        await page.waitForFunction((expected) => navigator.clipboard.readText().then((text) => text === expected), value);
        await status.filter({ hasText: expectedCopied }).waitFor();
        await assertState(expectedCopied, size);
      }

      // Confirm the 1.5s reset timer clears role=status while keeping the accessible name and layout intact.
      const lastSkin = SKIN_NAMES.at(-1);
      if (!lastSkin) throw new Error("missing skin");
      const lastSize = idleBoxes.get(lastSkin);
      if (!lastSize) throw new Error(`missing idle box for ${label} in ${lastSkin}`);
      await page.waitForFunction(
        () => document.querySelector("aside[aria-label='Inspector'] [role=status]")?.textContent === "",
        undefined,
        { timeout: 5000 },
      );
      await assertState("", lastSize);
    };

    // Node Inspector CopyId (label="srn")
    await verifyCopyId("srn", "srn:door:audit-sink/ingest");

    // Seam Inspector CopyId (label="seam id")
    await inspector.locator("ul li button").first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);
    const seamAria = await inspector.getByRole("button", { name: /^Copy seam id: / }).getAttribute("aria-label");
    if (!seamAria) throw new Error("missing seam CopyId aria-label");
    const seamId = seamAria.replace(/^Copy seam id: /, "");
    await verifyCopyId("seam id", seamId);

    // Refused clipboard write emits no unhandled rejection (enforced by close/watch) and keeps status empty.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException("Not allowed", "NotAllowedError")) },
      });
    });
    const seamButton = inspector.getByRole("button", { name: `Copy seam id: ${seamId}`, exact: true });
    await seamButton.click();
    await settle(page);
    expect(await inspector.getByRole("status").textContent()).toBe("");
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: neither tsc nor ast-grep executes getComputedStyle or CanvasRenderingContext2D CSS colour parsing across skins and registers; a broken color-mix expression or stale token name would silently revert Canvas 2D fills to black or keep Sibylline danger hues on GBR/GOV.UK.
  test.concurrent("graph-lab CanvasPalette derives skin-accurate Canvas 2D overlay, halo, and shadow colours across all four skins and registers", async () => {
    if (!browser) throw new Error("no browser");
    const distDir = join(import.meta.dir, "../../../packages/ui/dist");
    const tokensCssText = readFileSync(join(distDir, "tokens/tokens.gen.css"), "utf8");
    const canvasThemeJs = readFileSync(join(distDir, "graph-lab/canvas-theme.js"), "utf8");
    const page = await browser.newPage();
    try {
      await page.setContent(`<!doctype html><html><head><style>${tokensCssText}</style></head><body><div id="probe" class="graph-lab"></div><canvas id="c" width="4" height="4"></canvas></body></html>`);
      await page.addScriptTag({
        type: "module",
        content: `${canvasThemeJs}\nwindow.resolveGraphLabCanvasPalette = resolveCanvasPalette;`,
      });
      await page.waitForFunction(() => typeof (window as unknown as { resolveGraphLabCanvasPalette?: unknown }).resolveGraphLabCanvasPalette === "function");

      const results = await page.evaluate((skinNames) => {
        const resolve = (window as unknown as { resolveGraphLabCanvasPalette: (el: HTMLElement) => Record<string, unknown> }).resolveGraphLabCanvasPalette;
        const html = document.documentElement;
        const probe = document.getElementById("probe")!;
        const ctx = (document.getElementById("c") as HTMLCanvasElement).getContext("2d")!;
        const checkFill = (value: string) => {
          ctx.fillStyle = "#010203";
          ctx.fillStyle = value;
          return { accepted: ctx.fillStyle !== "#010203", resolved: ctx.fillStyle };
        };
        const checkShadow = (value: string) => {
          ctx.shadowColor = "#040506";
          ctx.shadowColor = value;
          return { accepted: ctx.shadowColor !== "#040506", resolved: ctx.shadowColor };
        };
        const contexts = [
          { key: "paper", theme: "", reg: "reg-paper" },
          { key: "band", theme: "", reg: "reg-band" },
          { key: "dark", theme: "dark", reg: "" },
        ] as const;
        const out: Record<
          string,
          {
            readonly isDark: boolean;
            readonly viewportFill: { readonly accepted: boolean; readonly resolved: string };
            readonly columnTint: { readonly accepted: boolean; readonly resolved: string };
            readonly lostHalo: { readonly accepted: boolean; readonly resolved: string };
            readonly lostDotHalo: { readonly accepted: boolean; readonly resolved: string };
            readonly cardShadow: { readonly accepted: boolean; readonly resolved: string };
          }
        > = {};
        for (const skin of skinNames) {
          html.setAttribute("data-skin", skin);
          for (const entry of contexts) {
            if (entry.theme) html.setAttribute("data-theme", entry.theme);
            else html.removeAttribute("data-theme");
            probe.className = `graph-lab ${entry.reg}`.trim();
            const pal = resolve(probe);
            out[`${skin}:${entry.key}`] = {
              isDark: Boolean(pal["isDark"]),
              viewportFill: checkFill(String(pal["viewportFill"])),
              columnTint: checkFill(String(pal["columnTint"])),
              lostHalo: checkFill(String(pal["lostHalo"])),
              lostDotHalo: checkFill(String(pal["lostDotHalo"])),
              cardShadow: checkShadow(String(pal["cardShadow"])),
            };
          }
        }
        return out;
      }, [...SKIN_NAMES]);

      for (const [key, row] of Object.entries(results)) {
        expect({ key, ok: row.viewportFill.accepted }).toEqual({ key, ok: true });
        expect({ key, ok: row.columnTint.accepted }).toEqual({ key, ok: true });
        expect({ key, ok: row.lostHalo.accepted }).toEqual({ key, ok: true });
        expect({ key, ok: row.lostDotHalo.accepted }).toEqual({ key, ok: true });
        expect({ key, ok: row.cardShadow.accepted }).toEqual({ key, ok: true });
      }

      // Skin-accurate danger halos differentiate Sibylline, GBR, and GOV.UK in both registers.
      expect(results["sibylline:paper"]?.lostHalo.resolved).not.toBe(results["gbr:paper"]?.lostHalo.resolved);
      expect(results["sibylline:paper"]?.lostHalo.resolved).not.toBe(results["govuk:paper"]?.lostHalo.resolved);
      expect(results["gbr:paper"]?.lostHalo.resolved).not.toBe(results["govuk:paper"]?.lostHalo.resolved);
      expect(results["sibylline:band"]?.lostHalo.resolved).not.toBe(results["gbr:band"]?.lostHalo.resolved);
      expect(results["sibylline:paper"]?.lostDotHalo.resolved).not.toBe(results["sibylline:paper"]?.lostHalo.resolved);

      // Skin-accurate card shadows follow --color-fall (teal on Sibylline, rail blue on GBR, dark on dark registers, flat transparent on GOV.UK).
      expect(results["sibylline:paper"]?.cardShadow.resolved).toBe("rgba(13, 46, 43, 0.13)");
      expect(results["fluid:paper"]?.cardShadow.resolved).toBe("rgba(13, 46, 43, 0.13)");
      expect(results["gbr:paper"]?.cardShadow.resolved).toBe("rgba(0, 58, 112, 0.16)");
      expect(results["sibylline:band"]?.cardShadow.resolved).toBe("rgba(0, 0, 0, 0.34)");
      expect(results["gbr:dark"]?.cardShadow.resolved).toBe("rgba(0, 0, 0, 0.34)");
      expect(results["govuk:paper"]?.cardShadow.resolved).toBe("rgba(0, 0, 0, 0)");
      expect(results["govuk:dark"]?.cardShadow.resolved).toBe("rgba(0, 0, 0, 0)");
      expect(results["govuk:dark"]?.isDark).toBe(false);

      // Viewport & column tints follow each skin's register ink and flip between light and dark registers.
      expect(results["sibylline:paper"]?.viewportFill.resolved).not.toBe(results["sibylline:band"]?.viewportFill.resolved);
      expect(results["sibylline:paper"]?.viewportFill.resolved).not.toBe(results["gbr:paper"]?.viewportFill.resolved);
      expect(results["sibylline:paper"]?.columnTint.resolved).not.toBe(results["sibylline:band"]?.columnTint.resolved);
    } finally {
      await page.close();
    }
  }, SLOW);

  // admits: integration: React effect ordering, < 400ms focus-resize race suppression, ResizeObserver flex reflow at 1024px and 1600px, RAF camera glide, and Canvas 2D pixel occupancy exist only in a real browser.
  test.concurrent("graph-lab re-fits Bands into the reclaimed desktop canvas width after closing the Node Inspector", async () => {
    // 1. Desktop 1280x840 (floating 372px inspector): Escape (> 400ms & < 400ms), close button, and right-side canvas node click.
    const desktop = await open("desktop", "graph-lab");
    await desktop.locator("canvas").first().waitFor({ state: "visible" });
    await settle(desktop);
    const desktopInit = await readGraphLabCanvasMetrics(desktop);
    expect(desktopInit.zoom).toBeGreaterThanOrEqual(72);
    expect(desktopInit.cue).toBe("Layers 0–3 · 1 more");
    expect(desktopInit.leftEdgePainted).toBe(0);
    expect(desktopInit.rightHalfPainted).toBeGreaterThan(200);

    const ask = desktop.getByRole("complementary", { name: "Ask the graph" });
    const inspector = desktop.getByRole("complementary", { name: "Inspector" });

    // > 400ms wait before Escape (reproduces the stuck 46% zoom + clipped Layer 0 regression).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.waitForTimeout(500);
    const desktopOpened = await readGraphLabCanvasMetrics(desktop);
    expect(desktopOpened.zoom).toBeLessThan(60);
    expect(desktopOpened.leftEdgePainted).toBeGreaterThan(0);
    await desktop.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);
    const afterEscSlow = await readGraphLabCanvasMetrics(desktop);
    expect(afterEscSlow.zoom).toBe(desktopInit.zoom);
    expect(afterEscSlow.cue).toBe("Layers 0–3 · 1 more");
    expect(afterEscSlow.leftEdgePainted).toBe(0);
    expect(afterEscSlow.rightHalfPainted).toBeGreaterThan(200);

    // < 400ms fast Escape must not let Effect 3's stale focus-resize window overwrite the full-width re-fit.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.waitForTimeout(100);
    await desktop.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);
    const afterEscFast = await readGraphLabCanvasMetrics(desktop);
    expect(afterEscFast.zoom).toBe(desktopInit.zoom);
    expect(afterEscFast.cue).toBe("Layers 0–3 · 1 more");
    expect(afterEscFast.leftEdgePainted).toBe(0);
    expect(afterEscFast.rightHalfPainted).toBeGreaterThan(200);

    // Inspector close button while keeping audit-sink/ingest focused re-frames the focused subgraph cleanly
    // into the reclaimed width (zooming up from 46% with Layer 4 visible and zero Layer 0 left-edge peek).
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.waitForTimeout(500);
    await desktop.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);
    const afterBtn = await readGraphLabCanvasMetrics(desktop);
    expect(afterBtn.zoom).toBeGreaterThanOrEqual(72);
    expect(afterBtn.leftEdgePainted).toBeLessThanOrEqual(8);
    expect(afterBtn.leftEdgePainted).toBeLessThan(desktopOpened.leftEdgePainted);
    expect(afterBtn.rightHalfPainted).toBeGreaterThan(200);
    await desktop.getByRole("button", { name: "Clear focus (Esc)" }).click();
    await settle(desktop);

    // Selecting a right-hand canvas node (no FocusBanner) shifts camera left to clear floating Inspector;
    // closing via the close button restores the full-width default Bands framing.
    await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await desktop.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);
    const box = (await desktop.locator("canvas").first().boundingBox())!;
    let openedViaCanvas = false;
    for (let fx = 0.88; fx >= 0.65 && !openedViaCanvas; fx -= 0.03) {
      for (let fy = 0.3; fy <= 0.7 && !openedViaCanvas; fy += 0.06) {
        await desktop.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
        await desktop.waitForTimeout(30);
        if (await inspector.isVisible()) openedViaCanvas = true;
      }
    }
    expect(openedViaCanvas).toBe(true);
    await desktop.waitForTimeout(500);
    await desktop.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(desktop);
    const afterCanvasClose = await readGraphLabCanvasMetrics(desktop);
    expect(afterCanvasClose.zoom).toBe(desktopInit.zoom);
    expect(afterCanvasClose.cue).toBe("Layers 0–3 · 1 more");
    expect(afterCanvasClose.leftEdgePainted).toBe(0);
    expect(afterCanvasClose.rightHalfPainted).toBeGreaterThan(200);
    expect(await audit(desktop, "graph-lab-inspector-closed")).toEqual({});
    await close(desktop);

    // 2. Desktop 1280x840 with full motion (smooth 280ms glide settles cleanly without reduced-motion snapping).
    if (!browser) throw new Error("no browser");
    const motionCtx = await browser.newContext({ viewport: { width: 1280, height: 840 }, reducedMotion: "no-preference" });
    const motionPage = await motionCtx.newPage();
    try {
      await motionPage.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await motionPage.evaluate(() => document.fonts.ready);
      await motionPage.locator("canvas").first().waitFor({ state: "visible" });
      await motionPage.waitForTimeout(450);
      await motionPage.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
      await motionPage.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "visible" });
      await motionPage.waitForTimeout(500);
      await motionPage.keyboard.press("Escape");
      await motionPage.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "hidden" });
      await motionPage.waitForFunction(
        (target) => Number.parseInt(document.querySelector("button[aria-label='Zoom out'] + span")?.textContent ?? "0", 10) === target,
        desktopInit.zoom,
        { timeout: 3000 },
      );
      await motionPage.waitForTimeout(120);
      const motionClosed = await readGraphLabCanvasMetrics(motionPage);
      expect(motionClosed.zoom).toBe(desktopInit.zoom);
      expect(motionClosed.cue).toBe("Layers 0–3 · 1 more");
      expect(motionClosed.leftEdgePainted).toBe(0);
      expect(motionClosed.rightHalfPainted).toBeGreaterThan(200);
    } finally {
      await motionCtx.close();
    }

    // 3. Laptop 1024x768 (AskPanel hides on Inspector open and restores on close, changing canvas width 704 -> 1024 -> 704).
    const laptop = await open("laptop", "graph-lab");
    await laptop.locator("canvas").first().waitFor({ state: "visible" });
    await settle(laptop);
    const laptopInit = await readGraphLabCanvasMetrics(laptop);
    expect(laptopInit.zoom).toBeGreaterThanOrEqual(72);
    expect(laptopInit.cue).toBe("Layers 0–2 · 2 more");
    await laptop.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
    await laptop.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "visible" });
    await laptop.waitForTimeout(500);
    await laptop.keyboard.press("Escape");
    await laptop.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "hidden" });
    await settle(laptop);
    const laptopClosed = await readGraphLabCanvasMetrics(laptop);
    expect(laptopClosed.cw).toBe(laptopInit.cw);
    expect(laptopClosed.zoom).toBe(laptopInit.zoom);
    expect(laptopClosed.cue).toBe("Layers 0–2 · 2 more");
    expect(laptopClosed.leftEdgePainted).toBe(0);
    expect(laptopClosed.rightHalfPainted).toBeGreaterThan(200);
    await close(laptop);

    // 4. Wide desktop 1600x900 (2xl:static docked Inspector changes canvas width 1280 -> 928 -> 1280 with floatingInset=0).
    const wideCtx = await browser.newContext({ viewport: { width: 1600, height: 900 }, reducedMotion: "reduce" });
    const wide = await wideCtx.newPage();
    try {
      await wide.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await wide.evaluate(() => document.fonts.ready);
      await wide.locator("canvas").first().waitFor({ state: "visible" });
      await settle(wide);
      const wideInit = await readGraphLabCanvasMetrics(wide);
      expect(wideInit.zoom).toBeGreaterThanOrEqual(72);
      expect(wideInit.cue).toBeNull();
      await wide.getByRole("complementary", { name: "Ask the graph" }).getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
      await wide.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "visible" });
      await wide.waitForTimeout(500);
      expect((await readGraphLabCanvasMetrics(wide)).cw).toBeLessThan(wideInit.cw);
      await wide.getByRole("button", { name: "Close the inspector (Esc)" }).click();
      await wide.getByRole("complementary", { name: "Inspector" }).waitFor({ state: "hidden" });
      await wide.keyboard.press("Escape");
      await settle(wide);
      const wideClosed = await readGraphLabCanvasMetrics(wide);
      expect(wideClosed.cw).toBe(wideInit.cw);
      expect(wideClosed.zoom).toBe(wideInit.zoom);
      expect(wideClosed.cue).toBeNull();
      expect(wideClosed.leftEdgePainted).toBe(0);
      expect(wideClosed.rightHalfPainted).toBeGreaterThan(200);
    } finally {
      await wideCtx.close();
    }
  }, SLOW);

  // admits: integration: CSS flexbox line-wrapping, descendant [data-slot=segmented-control-item] specificity against sm:px-3, cross-skin font metrics across all 4 skins, active filter badge headroom, and rooted row count exist only in a real browser.
  test.concurrent("graph-lab keeps LabHeader on a single clean row at 1024px laptop and 1280px desktop widths across all skins", async () => {
    for (const screen of ["laptop", "desktop"] as const) {
      const page = await open(screen, "graph-lab");
      await page.locator("canvas").first().waitFor({ state: "visible" });
      await settle(page);

      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const header = await inspectGraphLabHeader(page);
        expect({ screen, skin, ...header }).toMatchObject({
          screen,
          skin,
          missing: false,
          wrapped: false,
          visualRows: 1,
          scrollOverflow: false,
          teleVisible: true,
          teleWrappedBelowControls: false,
          teleOverflowRight: false,
        });
        expect(header.headerH).toBeLessThanOrEqual(56);
        expect(header.toolbarH).toBeLessThanOrEqual(54);
        expect(header.layoutControlH).toBeLessThanOrEqual(34);
        expect(header.gapBeforeTele).toBeGreaterThanOrEqual(6);
        expect(header.teleText).toContain("30 nodes (6 boundary) · 22 seams");
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);
      }

      if (screen === "laptop") {
        // Active filter count badge + boundary summary still keep the top toolbar on a single row across all skins.
        await page.getByRole("button", { name: /^Filters/ }).click();
        await page.locator("header").getByRole("button", { name: /^Secrets/ }).click();
        await settle(page);
        for (const skin of SKIN_NAMES) {
          await wear(page, skin);
          const filtered = await inspectGraphLabHeader(page);
          expect({ skin, ...filtered }).toMatchObject({
            skin,
            missing: false,
            wrapped: false,
            visualRows: 1,
            scrollOverflow: false,
            teleVisible: true,
            teleWrappedBelowControls: false,
            teleOverflowRight: false,
          });
          expect(filtered.gapBeforeTele).toBeGreaterThanOrEqual(6);
          expect(filtered.teleText).toContain("27 nodes (6 boundary) · 19 seams");
          expect(await checkPage(page, CORNERS)).toEqual([]);
        }
        await page.locator("header").getByRole("button", { name: /^Secrets/ }).click();
        await page.getByRole("button", { name: /^Filters/ }).click();
        await settle(page);

        // Rooted walk keeps toolbar summary on the controls row rather than creating a sparse 3rd row.
        const ask = page.getByRole("complementary", { name: "Ask the graph" });
        await ask.getByRole("button", { name: /^audit-sink\/ingest/ }).first().click();
        const inspector = page.getByRole("complementary", { name: "Inspector" });
        await inspector.waitFor({ state: "visible" });
        await inspector.getByRole("button", { name: /Who calls it/ }).click();
        await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
        await inspector.waitFor({ state: "hidden" });
        await settle(page);
        for (const skin of SKIN_NAMES) {
          await wear(page, skin);
          const rooted = await inspectGraphLabHeader(page);
          expect({ skin, ...rooted }).toMatchObject({
            skin,
            missing: false,
            scrollOverflow: false,
            teleVisible: true,
            teleWrappedBelowControls: false,
            teleOverflowRight: false,
          });
          expect(rooted.visualRows).toBeLessThanOrEqual(2);
          expect(await checkPage(page, CORNERS)).toEqual([]);
        }
      }

      await close(page);
    }

    // Mobile 375px with Controls expanded stays clean across all four skins.
    const phone = await open("phone", "graph-lab");
    await phone.locator("canvas").first().waitFor({ state: "visible" });
    await settle(phone);
    await phone.getByRole("button", { name: "Controls" }).click();
    await settle(phone);
    expect(await audit(phone, "graph-lab-phone-controls")).toEqual({});
    await close(phone);
  }, SLOW);

  // admits: integration: live Chromium DM Sans & Arial ctx.measureText() widths, Canvas 2D path transforms, and responsive desktop/phone Bands column framing exist only in a real browser.
  test.concurrent("graph-lab Bands pills fit their text cleanly and paint strictly inside grey layer column borders on desktop and phone across all skins", async () => {
    if (!browser) throw new Error("no browser");

    // 1. Desktop 1280x840 across all four skins (validates both DM Sans and Arial/govuk glyph fit).
    const desktopCtx = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const desktop = await desktopCtx.newPage();
    try {
      await installGraphLabBandsRecorder(desktop);
      await desktop.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await desktop.evaluate(() => document.fonts.ready);
      await desktop.locator("canvas").first().waitFor({ state: "visible" });
      await settle(desktop);
      const expectedDesktop = ["edge-gateway/public", "rate_limit_per_minute", "WEBHOOK_HMAC_KEY", "JWT_SIGNING_PRIVATE_KEY"];
      await verifyGraphLabBandsFrame(desktop, expectedDesktop);
      for (const skin of SKIN_NAMES.filter((s) => s !== "sibylline")) {
        await desktop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
        await wear(desktop, skin);
        await verifyGraphLabBandsFrame(desktop, expectedDesktop);
      }
    } finally {
      await desktopCtx.close();
    }

    // 2. Phone 375x812 initial Layers 0-1 and stepped Layers 2-3.
    const phoneCtx = await browser.newContext({ ...PHONE, reducedMotion: "reduce" });
    const phone = await phoneCtx.newPage();
    try {
      await installGraphLabBandsRecorder(phone);
      await phone.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await phone.evaluate(() => document.fonts.ready);
      await phone.locator("canvas").first().waitFor({ state: "visible" });
      await settle(phone);
      await verifyGraphLabBandsFrame(phone, ["edge-gateway/public", "rate_limit_per_minute", "webhook-ingest"]);

      await phone.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
      await phone.getByRole("button", { name: "Next layer" }).click();
      await settle(phone);
      await verifyGraphLabBandsFrame(phone, ["WEBHOOK_HMAC_KEY", "JWT_SIGNING_PRIVATE_KEY", "auth-broker"]);
    } finally {
      await phoneCtx.close();
    }
  }, SLOW);

  // admits: integration: FilterBar multi-row flex reflow, synchronous ResizeObserver canvas height reduction, @2xl/@5xl ContextTray container-query geometry across all 4 skins, and Canvas 2D painted node/band overlap exist only in a real browser.
  test.concurrent("graph-lab keeps floating ContextTray clear of bottom LAYER 0 nodes when FilterBar is open and a node kind is withheld at 1024px", async () => {
    if (!browser) throw new Error("no browser");

    // 1. Laptop 1024x768 with FilterBar expanded and Secrets withheld across all 4 skins, Rings, Web, Next layer, and Show all.
    const laptopCtx = await browser.newContext({ ...LAPTOP, reducedMotion: "reduce" });
    const laptop = await laptopCtx.newPage();
    try {
      const watched = await watch(laptop, { ...CORNERS, ...(SHOTS ? { frames: join(SHOTS, `journey-${crypto.randomUUID().slice(0, 8)}`) } : {}) });
      await installGraphLabBandsRecorder(laptop);
      await laptop.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await laptop.evaluate(() => document.fonts.ready);
      await laptop.locator("canvas").first().waitFor({ state: "visible" });
      await settle(laptop);

      await laptop.getByRole("button", { name: /^Filters/ }).click();
      await settle(laptop);
      await laptop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
      await laptop.locator("header").getByRole("button", { name: /^Secrets/ }).click();
      await laptop.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "visible" });
      await settle(laptop);

      for (const skin of SKIN_NAMES) {
        await laptop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
        await wear(laptop, skin);
        const state = await inspectGraphLabContextTrayOverlap(laptop);
        expect({ skin, trayVisible: state.trayVisible, pillHits: state.pillHits, columnHits: state.columnHits }).toEqual({
          skin,
          trayVisible: true,
          pillHits: 0,
          columnHits: 0,
        });
        expect(state.trayText).toContain("27 shown");
        expect(state.trayText).toContain("3 withheld");
        expect(state.trayText).toContain("Show all");
        expect(state.zoom).toBeGreaterThanOrEqual(72);
        expect(state.labels).toContain("session_ttl_days");
        expect(state.labels).toContain("trial_days");
        expect(state.gapPillToTray).toBeGreaterThanOrEqual(20);
        expect(state.gapColToTray).toBeGreaterThanOrEqual(14);
        expect(await checkPage(laptop, CORNERS)).toEqual([]);
        expect(await axeDefects(laptop)).toEqual([]);
      }
      await wear(laptop, "sibylline");

      // Stepping to off-screen layers keeps ContextTray unobstructed.
      await laptop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
      await laptop.getByRole("button", { name: "Next layer" }).click();
      await settle(laptop);
      const stepped = await inspectGraphLabContextTrayOverlap(laptop);
      expect(stepped.trayVisible).toBe(true);
      expect(stepped.pillHits).toBe(0);
      expect(stepped.columnHits).toBe(0);
      expect(stepped.gapColToTray).toBeGreaterThanOrEqual(14);

      // Rings and Web layouts also keep bottom labels and cards clear of ContextTray while Secrets stay withheld.
      for (const mode of ["Rings", "Web"] as const) {
        await laptop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
        await laptop.getByRole("radio", { name: mode }).click();
        await settle(laptop);
        const modeState = await inspectGraphLabContextTrayOverlap(laptop);
        expect({ mode, trayVisible: modeState.trayVisible, pillHits: modeState.pillHits }).toEqual({
          mode,
          trayVisible: true,
          pillHits: 0,
        });
        expect(modeState.pillCount).toBeGreaterThanOrEqual(5);
        expect(modeState.gapPillToTray).toBeGreaterThanOrEqual(14);
      }

      // Returning to Bands and clicking Show all dismisses ContextTray cleanly.
      await laptop.getByRole("radio", { name: "Bands" }).click();
      await settle(laptop);
      await laptop.getByRole("region", { name: "Withheld graph layers" }).getByRole("button", { name: "Show all" }).click();
      await laptop.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "hidden" });
      await settle(laptop);
      expect(await watched.found()).toEqual([]);
    } finally {
      await laptopCtx.close();
    }

    // 2. Short desktop 1280x720 with FilterBar open and Secrets withheld keeps LAYER 0 pills and band borders clear of ContextTray.
    const shortCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    const shortDesktop = await shortCtx.newPage();
    try {
      await installGraphLabBandsRecorder(shortDesktop);
      await shortDesktop.goto(`${home()}graph-lab`, { waitUntil: "networkidle" });
      await shortDesktop.evaluate(() => document.fonts.ready);
      await shortDesktop.locator("canvas").first().waitFor({ state: "visible" });
      await settle(shortDesktop);
      await shortDesktop.getByRole("button", { name: /^Filters/ }).click();
      await settle(shortDesktop);
      await shortDesktop.evaluate(() => (window as unknown as BandsRecorderHost).resetGraphLabBandsFrames?.());
      await shortDesktop.locator("header").getByRole("button", { name: /^Secrets/ }).click();
      await shortDesktop.getByRole("region", { name: "Withheld graph layers" }).waitFor({ state: "visible" });
      await settle(shortDesktop);
      const shortState = await inspectGraphLabContextTrayOverlap(shortDesktop);
      expect(shortState.trayVisible).toBe(true);
      expect(shortState.pillHits).toBe(0);
      expect(shortState.columnHits).toBe(0);
      expect(shortState.zoom).toBeGreaterThanOrEqual(72);
      expect(shortState.labels).toContain("session_ttl_days");
      expect(shortState.labels).toContain("trial_days");
      expect(shortState.gapPillToTray).toBeGreaterThanOrEqual(20);
      expect(shortState.gapColToTray).toBeGreaterThanOrEqual(14);
    } finally {
      await shortCtx.close();
    }
  }, SLOW);

  // admits: integration: top-layer :popover-open isolation, WAI-ARIA combobox/listbox focus & active-descendant attributes, Shift+Enter/Shift+Click/Escape event layering with useLabKeyboard, watch()/checkPage() overlap checks, and axe WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test.concurrent("graph-lab CommandJump opens in a top-layer listbox with clean watch/axe checks and full keyboard and mouse selection across skins", async () => {
    // 1. Desktop 1280x840: top-layer popover, WAI-ARIA combobox/listbox semantics, skin/register contrast, and full keyboard + mouse flows.
    const page = await open("desktop", "graph-lab");
    await page.locator("canvas").first().waitFor({ state: "visible" });
    await settle(page);

    const input = page.getByRole("combobox", { name: "Jump to node or root" });
    const listbox = page.getByRole("listbox", { name: "Jump results" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    expect(await input.getAttribute("aria-expanded")).toBe("false");
    await input.click();
    await listbox.waitFor({ state: "visible" });
    await settle(page);

    const openState = await page.evaluate(() => {
      const inp = document.querySelector<HTMLInputElement>('input[role="combobox"][aria-label="Jump to node or root"]');
      const content = document.querySelector<HTMLElement>('[data-slot="combobox-content"]');
      const list = document.querySelector<HTMLElement>('[role="listbox"]');
      const firstOpt = list?.querySelector<HTMLElement>('[role="option"]');
      return {
        expanded: inp?.getAttribute("aria-expanded") ?? null,
        autocomplete: inp?.getAttribute("aria-autocomplete") ?? null,
        controls: inp?.getAttribute("aria-controls") ?? null,
        activeDesc: inp?.getAttribute("aria-activedescendant") ?? null,
        listId: list?.id ?? null,
        firstOptId: firstOpt?.id ?? null,
        firstOptHighlighted: Boolean(firstOpt?.hasAttribute("data-highlighted")),
        popoverAttr: content?.getAttribute("popover") ?? null,
        popoverOpen: Boolean(content?.matches(":popover-open")),
        inGraphLab: Boolean(content?.closest(".graph-lab")),
        nestedButtons: list?.querySelectorAll("button").length ?? -1,
      };
    });
    expect(openState).toEqual({
      expanded: "true",
      autocomplete: "list",
      controls: expect.any(String),
      activeDesc: expect.any(String),
      listId: openState.controls,
      firstOptId: openState.activeDesc,
      firstOptHighlighted: true,
      popoverAttr: "manual",
      popoverOpen: true,
      inGraphLab: true,
      nestedButtons: 0,
    });

    // Zero checkPage / axe defects across all 4 skins (light + dark registers for non-govuk) while open.
    expect(await audit(page, "graph-lab-command-jump")).toEqual({});
    for (const skin of SKIN_NAMES.filter((s) => s !== "govuk")) {
      await page.evaluate((s) => {
        document.documentElement.dataset["skin"] = s;
        document.documentElement.setAttribute("data-theme", "dark");
      }, skin);
      await settle(page);
      expect({ skin, theme: "dark", defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme: "dark", defects: [] });
      expect({ skin, theme: "dark", axe: await axeDefects(page) }).toEqual({ skin, theme: "dark", axe: [] });
    }
    await page.evaluate(() => {
      document.documentElement.dataset["skin"] = "sibylline";
      document.documentElement.removeAttribute("data-theme");
    });
    await settle(page);

    // Filter, ArrowDown / ArrowUp / ArrowDown, and Enter selects a root and blurs input.
    await input.fill("auth");
    await settle(page);
    await page.keyboard.press("ArrowDown");
    const authOptId = await input.getAttribute("aria-activedescendant");
    expect(authOptId).toContain("auth-broker");
    await page.keyboard.press("ArrowUp");
    expect(await input.getAttribute("aria-activedescendant")).toBe(openState.firstOptId);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await listbox.waitFor({ state: "hidden" });
    await settle(page);
    expect(await input.getAttribute("aria-expanded")).toBe("false");
    expect(await input.getAttribute("placeholder")).toBe("auth-broker");
    expect(await input.evaluate((el) => el === document.activeElement)).toBe(false);

    // `/` shortcut re-opens CommandJump; Shift+Enter inspects the candidate without changing root.
    await page.keyboard.press("/");
    await listbox.waitFor({ state: "visible" });
    await input.fill("ledger");
    await settle(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+Enter");
    await listbox.waitFor({ state: "hidden" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await input.getAttribute("placeholder")).toBe("auth-broker");
    expect(await inspector.locator("h2").first().innerText()).toBe("ledger-worker");

    // First Escape closes only JumpResultsMenu while keeping Inspector open; second Escape closes Inspector.
    await input.click();
    await listbox.waitFor({ state: "visible" });
    await page.keyboard.press("Escape");
    await listbox.waitFor({ state: "hidden" });
    expect(await inspector.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    // Mouse selection: click Whole estate returns to whole estate; Shift+Click opens Inspector without re-rooting.
    await input.click();
    await listbox.waitFor({ state: "visible" });
    await listbox.getByRole("option", { name: /^Whole estate/ }).click();
    await listbox.waitFor({ state: "hidden" });
    await settle(page);
    expect(await input.getAttribute("placeholder")).toBe("Whole estate · jump to node");

    await input.click();
    await listbox.waitFor({ state: "visible" });
    await input.fill("auth-broker");
    await settle(page);
    await listbox.getByRole("option", { name: /auth-broker/ }).click({ modifiers: ["Shift"] });
    await listbox.waitFor({ state: "hidden" });
    await inspector.waitFor({ state: "visible" });
    await settle(page);
    expect(await input.getAttribute("placeholder")).toBe("Whole estate · jump to node");
    expect(await inspector.locator("h2").first().innerText()).toBe("auth-broker");
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await close(page);

    // 2. Laptop 1024x768: open menu stays clean over single-row LabHeader, EstateSwitcher, and AskPanel.
    const laptop = await open("laptop", "graph-lab");
    await laptop.locator("canvas").first().waitFor({ state: "visible" });
    await settle(laptop);
    const laptopInput = laptop.getByRole("combobox", { name: "Jump to node or root" });
    const laptopList = laptop.getByRole("listbox", { name: "Jump results" });
    await laptopInput.click();
    await laptopList.waitFor({ state: "visible" });
    await settle(laptop);
    expect(await audit(laptop, "graph-lab-command-jump-laptop")).toEqual({});
    await laptop.keyboard.press("Escape");
    await laptopList.waitFor({ state: "hidden" });
    await close(laptop);

    // 3. Phone 375x812: touch tap opens popover strictly inside 375px viewport with clean watch/axe checks.
    const phone = await open("phone", "graph-lab");
    await phone.locator("canvas").first().waitFor({ state: "visible" });
    await settle(phone);
    const phoneInput = phone.getByRole("combobox", { name: "Jump to node or root" });
    const phoneList = phone.getByRole("listbox", { name: "Jump results" });
    await phoneInput.tap();
    await phoneList.waitFor({ state: "visible" });
    await settle(phone);
    const phoneBox = await phone.locator('[data-slot="combobox-content"]').boundingBox();
    expect(phoneBox).not.toBeNull();
    expect(phoneBox!.x).toBeGreaterThanOrEqual(0);
    expect(phoneBox!.x + phoneBox!.width).toBeLessThanOrEqual(375);
    expect(await audit(phone, "graph-lab-command-jump-phone")).toEqual({});
    await phoneList.getByRole("option", { name: /auth-broker/ }).tap();
    await phoneList.waitFor({ state: "hidden" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });
    await phoneInspector.waitFor({ state: "visible" });
    await phoneInspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await phoneInspector.waitFor({ state: "hidden" });
    expect(await phoneInput.getAttribute("placeholder")).toBe("auth-broker");
    await close(phone);
  }, SLOW);
});

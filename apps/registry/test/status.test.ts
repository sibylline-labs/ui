/**
 * Browser regression suite for `Status`: first-line mark alignment on wrapped copy, non-radio `ask` geometry,
 * and five distinct monochrome tone shapes across all four skins at phone and desktop widths.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Status, type StatusTone } from "@sibylline-labs/ui";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

const TONES: readonly StatusTone[] = ["ask", "busy", "good", "bad", "quiet"];

const WRAPPED_COPY: Readonly<Record<StatusTone, string>> = {
  ask: "Waiting for you to confirm the fare change and seat reservation before the operator hold expires at 17:00",
  busy: "Checking seat availability and fare rules with London North Eastern Railway for your return journey",
  good: "Confirmed for the 10:30 departure from Edinburgh Waverley to York with a reserved window seat in coach C",
  bad: "Refused by the card issuer; try another payment method or contact your bank before booking again",
  quiet: "Expired before payment was completed; search again for current fares and available seats on this route",
};

const SHORT_COPY: Readonly<Record<StatusTone, string>> = {
  ask: "Waiting for you",
  busy: "Checking now",
  good: "Confirmed",
  bad: "Refused",
  quiet: "Expired",
};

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

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 6; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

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

const WRAPPED_MARKUP = renderToStaticMarkup(
  createElement(
    "div",
    { className: "grid gap-3 border-t border-hairline pt-4", "data-wrapped-statuses": "" },
    TONES.map((tone) => createElement(Status, { key: `wrapped-${tone}`, tone, id: `status-case-wrapped-${tone}` }, WRAPPED_COPY[tone])),
  ),
);

const SHORT_MARKUP = renderToStaticMarkup(
  createElement(
    "div",
    { className: "grid gap-2 border-t border-hairline pt-4", "data-short-statuses": "" },
    TONES.map((tone) => createElement(Status, { key: `short-${tone}`, tone, id: `status-case-short-${tone}` }, SHORT_COPY[tone])),
  ),
);

async function mountStatusCases(page: Page, includeShort = false): Promise<void> {
  await page.locator("[data-specimen=status]").evaluate(
    (specimen, html) => {
      specimen.insertAdjacentHTML("beforeend", html);
    },
    includeShort ? WRAPPED_MARKUP + SHORT_MARKUP : WRAPPED_MARKUP,
  );
  await settle(page);
}

interface AlignmentRow {
  readonly key: string;
  readonly lines: number;
  readonly deltaFromFirst: number;
  readonly deltaFromLast: number;
}

const measureAlignment = (page: Page, selector: string): Promise<AlignmentRow[]> =>
  page.evaluate((sel) => {
    return [...document.querySelectorAll<HTMLElement>(sel)].map((paragraph) => {
      const [wrap, text] = [...paragraph.children] as [HTMLElement | undefined, HTMLElement | undefined];
      const mark = wrap?.firstElementChild as HTMLElement | null | undefined;
      if (!wrap || !text || !mark) throw new Error(`unexpected Status DOM for "${paragraph.textContent}"`);
      const markRect = mark.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      const byLine = [...new Map(rects.map((rect) => [Math.round(rect.top), rect])).values()].toSorted((a, b) => a.top - b.top);
      const first = byLine[0];
      const last = byLine.at(-1);
      if (!first || !last) throw new Error(`no text rects for "${paragraph.textContent}"`);
      const markMid = markRect.top + markRect.height / 2;
      const firstMid = first.top + first.height / 2;
      const lastMid = last.top + last.height / 2;
      return {
        key: paragraph.id || paragraph.textContent?.slice(0, 24) || "unknown",
        lines: byLine.length,
        deltaFromFirst: Math.abs(markMid - firstMid),
        deltaFromLast: Math.abs(markMid - lastMid),
      };
    });
  }, selector);

interface ShapeRow {
  readonly tone: StatusTone;
  readonly borderRadius: string;
  readonly outlineStyle: string;
  readonly outlineWidth: number;
  readonly borderWidth: number;
  readonly rotated: boolean;
  readonly filled: boolean;
  readonly gradient: boolean;
  readonly signature: string;
}

const inspectShapes = (page: Page): Promise<ShapeRow[]> =>
  page.evaluate((tones) => {
    return tones.map((tone) => {
      const paragraph = document.getElementById(`status-case-wrapped-${tone}`);
      const mark = paragraph?.children[0]?.firstElementChild as HTMLElement | null | undefined;
      if (!mark) throw new Error(`missing mark for tone ${tone}`);
      const style = getComputedStyle(mark);
      const outlineWidth = Number.parseFloat(style.outlineWidth);
      const borderWidth = Number.parseFloat(style.borderTopWidth);
      const rotated = (style.rotate !== "none" && style.rotate !== "0deg") || (style.transform !== "none" && style.transform !== "matrix(1, 0, 0, 1, 0, 0)");
      const filled = !/^rgba\(.*, 0\)$|^transparent$/.test(style.backgroundColor);
      const gradient = style.backgroundImage !== "none";
      const outlined = style.outlineStyle !== "none" && outlineWidth > 0;
      const round = style.borderRadius === "50%";
      const signature = [
        round ? "round" : "angular",
        rotated ? "rotated" : "upright",
        borderWidth > 0 ? "bordered" : "borderless",
        filled ? "filled" : "hollow",
        gradient ? "gradient" : "solid",
        outlined ? "outlined" : "plain",
      ].join(":");
      return {
        tone,
        borderRadius: style.borderRadius,
        outlineStyle: style.outlineStyle,
        outlineWidth,
        borderWidth,
        rotated,
        filled,
        gradient,
        signature,
      };
    });
  }, TONES);

describe.skipIf(browser === undefined)("Status in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: line wrapping, font line-box metrics across DM Sans and Arial, CSS 1lh sizing, and painted checkPage/axe contrast exist only in a real browser.
  test("wrapped Status aligns its mark beside the first line in every skin at phone width", async () => {
    const page = await open(PHONE);
    await mountStatusCases(page, true);

    const defectsBySkin: Partial<Record<SkinName, string[]>> = {};
    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      const wrapped = await measureAlignment(page, "[id^='status-case-wrapped-']");
      expect(wrapped).toHaveLength(TONES.length);
      for (const row of wrapped) {
        expect(row.lines).toBeGreaterThanOrEqual(2);
        expect(row.deltaFromFirst).toBeLessThanOrEqual(2);
        expect(row.deltaFromFirst).toBeLessThan(row.deltaFromLast);
      }

      const short = await measureAlignment(page, "[id^='status-case-short-']");
      expect(short).toHaveLength(TONES.length);
      for (const row of short) {
        expect(row.lines).toBe(1);
        expect(row.deltaFromFirst).toBeLessThanOrEqual(2);
      }

      // The showcase's own ask specimen wraps at 375px and aligns beside line 1.
      const showcaseAsk = await measureAlignment(page, "[data-specimen=status] > div:first-of-type > p:first-child");
      expect(showcaseAsk).toHaveLength(1);
      expect(showcaseAsk[0]?.lines).toBeGreaterThanOrEqual(2);
      expect(showcaseAsk[0]?.deltaFromFirst).toBeLessThanOrEqual(2);

      const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
      if (defects.length > 0) defectsBySkin[skin] = defects;
    }
    expect(defectsBySkin).toEqual({});
    await close(page);
  }, SLOW);

  // admits: integration: compiled Tailwind v4 utilities, CSS rotate/border/gradient properties, and skin token resolution across all four skins exist only in a real browser.
  test("Status tones keep five distinct shapes and ask is not a ringed dot", async () => {
    const page = await open(PHONE);
    await mountStatusCases(page);

    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      const shapes = await inspectShapes(page);
      expect(shapes).toHaveLength(TONES.length);

      const byTone = Object.fromEntries(shapes.map((row) => [row.tone, row])) as Record<StatusTone, ShapeRow>;

      // ask must not be a dot inside a ring (radio button lookalike); it is an upright solid square.
      expect(byTone.ask.outlineStyle).toBe("none");
      expect(byTone.ask.borderRadius).toBe("0px");
      expect(byTone.ask.borderWidth).toBe(0);
      expect(byTone.ask.rotated).toBe(false);
      expect(byTone.ask.filled).toBe(true);
      expect(byTone.ask.gradient).toBe(false);

      // All five tones remain pairwise distinct by monochrome geometric shape.
      expect(new Set(shapes.map((row) => row.signature)).size).toBe(TONES.length);
      expect(byTone.busy.signature).toBe("round:upright:bordered:hollow:gradient:plain");
      expect(byTone.good.signature).toBe("round:upright:borderless:filled:solid:plain");
      expect(byTone.bad.signature).toBe("angular:rotated:borderless:filled:solid:plain");
      expect(byTone.quiet.signature).toBe("round:upright:bordered:hollow:solid:plain");
    }
    await close(page);
  }, SLOW);

  // admits: integration: showcase Status specimen visual layout, skin transitions, and watch frame capture at phone and desktop viewports exist only in a real browser.
  test("wrapped Status stands clean at phone and desktop widths in every skin", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);
      for (const [index, skin] of SKIN_NAMES.entries()) {
        if (index > 0) {
          await page.goto(`${home()}?skin=${skin}`, { waitUntil: "networkidle" });
          await waitForHydration(page);
        }
        await mountStatusCases(page);
        await page.locator("[data-specimen=status]").scrollIntoViewIfNeeded();
        await settle(page);
        const wrapped = await measureAlignment(page, "[id^='status-case-wrapped-']");
        for (const row of wrapped) {
          expect(row.lines).toBeGreaterThanOrEqual(2);
          expect(row.deltaFromFirst).toBeLessThanOrEqual(2);
        }
        expect(await axeDefects(page)).toEqual([]);
      }
      await close(page);
    }
  }, SLOW);
});

/**
 * Browser regression suite for the showcase Contrast table (`#contrast`): responsive phone stacking with every register
 * visible and unclipped at 375px, six aligned columns at tablet/desktop widths, and zero checkPage/axe violations across
 * all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { INKS, lowestContrast, REGISTER_NAMES, SKIN_NAMES, type SkinName, skins } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function open(viewport: typeof PHONE | typeof TABLET | typeof DESKTOP, path = "", track = false): Promise<Page> {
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

const expectedRatios = (skin: SkinName): readonly (readonly [string, readonly (readonly [string, string])[]])[] =>
  INKS.map((ink) => [ink, REGISTER_NAMES.map((name) => [name, lowestContrast(skins[skin].registers[name], ink).toFixed(2)])]);

describe.skipIf(browser === undefined)("Contrast table in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: @container 42rem stacking, font glyph widths across DM Sans/Arial/JetBrains Mono, element bounding-box containment, checkPage, and axe-core contrast across all 4 skins exist only in a real browser.
  test("Contrast table stacks cleanly at phone width with every register visible and zero clipping in all four skins", async () => {
    const page = await open(PHONE);
    await page.locator("#contrast").scrollIntoViewIfNeeded();

    const defectsBySkin: Partial<Record<SkinName, string[]>> = {};
    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      const expected = expectedRatios(skin);
      const problems = await page.evaluate((rows) => {
        const issues: string[] = [];
        const docWidth = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > docWidth) {
          issues.push(`page overflows sideways: ${document.documentElement.scrollWidth} > ${docWidth}`);
        }
        const table = document.querySelector<HTMLTableElement>('#contrast table[aria-label="Contrast table"]');
        const wrapper = table?.parentElement;
        if (!table || !wrapper) return ["missing Contrast table"];

        const wrapperStyle = getComputedStyle(wrapper);
        if (wrapperStyle.overflowX !== "visible") {
          issues.push(`unexpected overflow-x on phone table wrapper: ${wrapperStyle.overflowX}`);
        }
        const tableRect = table.getBoundingClientRect();
        if (tableRect.width > wrapper.clientWidth + 1) {
          issues.push(`table wider than wrapper: ${Math.round(tableRect.width)} > ${wrapper.clientWidth}`);
        }
        if (tableRect.left < -1 || tableRect.right > docWidth + 1) {
          issues.push(`table outside viewport: [${Math.round(tableRect.left)}, ${Math.round(tableRect.right)}]`);
        }

        const thead = table.tHead;
        if (thead && thead.getBoundingClientRect().height > 8) {
          issues.push(`thead should stay sr-only when stacked on phone, got height ${Math.round(thead.getBoundingClientRect().height)}`);
        }

        const bodyRows = [...(table.tBodies[0]?.rows ?? [])];
        if (bodyRows.length !== rows.length) {
          issues.push(`expected ${rows.length} ink rows, got ${bodyRows.length}`);
        }

        for (const [rowIndex, expectedRow] of rows.entries()) {
          const [ink, pairs] = expectedRow;
          const tr = bodyRows[rowIndex];
          if (!tr) continue;
          const rowHeader = tr.querySelector<HTMLElement>('th[scope="row"]');
          if (!rowHeader || rowHeader.textContent?.trim() !== ink) {
            issues.push(`row ${rowIndex}: expected row header "${ink}", got "${rowHeader?.textContent?.trim()}"`);
            continue;
          }
          const headerRange = document.createRange();
          headerRange.selectNodeContents(rowHeader);
          const headerRects = [...headerRange.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
          const headerLines = new Set(headerRects.map((r) => Math.round(r.top))).size;
          const headerRect = headerRange.getBoundingClientRect();
          if (headerLines !== 1) issues.push(`row ${ink}: header wrapped across ${headerLines} lines`);
          if (headerRect.left < tableRect.left - 1 || headerRect.right > tableRect.right + 1) {
            issues.push(`row ${ink}: header outside table bounds`);
          }

          const cells = [...tr.querySelectorAll<HTMLElement>("td")];
          if (cells.length !== pairs.length) {
            issues.push(`row ${ink}: expected ${pairs.length} cells, got ${cells.length}`);
            continue;
          }
          for (const [cellIndex, [registerName, ratio]] of pairs.entries()) {
            const td = cells[cellIndex];
            if (!td) continue;
            const tdRect = td.getBoundingClientRect();
            const spans = [...td.querySelectorAll<HTMLElement>(":scope > span")];
            const labelSpan = spans[0];
            const valueSpan = spans[1];
            if (!labelSpan || !valueSpan) {
              issues.push(`row ${ink}/${registerName}: expected label and value spans`);
              continue;
            }
            if (!labelSpan.checkVisibility() || !valueSpan.checkVisibility()) {
              issues.push(`row ${ink}/${registerName}: label or value is hidden on phone`);
            }
            if (labelSpan.textContent?.trim() !== registerName) {
              issues.push(`row ${ink}/${registerName}: expected label "${registerName}", got "${labelSpan.textContent?.trim()}"`);
            }
            if (valueSpan.textContent?.trim() !== ratio) {
              issues.push(`row ${ink}/${registerName}: expected ratio "${ratio}", got "${valueSpan.textContent?.trim()}"`);
            }
            const labelRange = document.createRange();
            labelRange.selectNodeContents(labelSpan);
            const labelLines = new Set(
              [...labelRange.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).map((r) => Math.round(r.top)),
            ).size;
            const labelRect = labelRange.getBoundingClientRect();

            const valueRange = document.createRange();
            valueRange.selectNodeContents(valueSpan);
            const valueLines = new Set(
              [...valueRange.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).map((r) => Math.round(r.top)),
            ).size;
            const valueRect = valueRange.getBoundingClientRect();

            if (labelLines !== 1 || valueLines !== 1) {
              issues.push(`row ${ink}/${registerName}: wrapped (${labelLines} label lines, ${valueLines} value lines)`);
            }
            if (labelRect.right > valueRect.left + 1) {
              issues.push(`row ${ink}/${registerName}: label collides with ratio`);
            }
            for (const [part, box] of [
              ["label", labelRect],
              ["value", valueRect],
            ] as const) {
              if (box.left < tdRect.left - 1 || box.right > tdRect.right + 1) {
                issues.push(`row ${ink}/${registerName}: ${part} overflows cell`);
              }
              if (box.left < tableRect.left - 1 || box.right > tableRect.right + 1 || box.right > docWidth + 1) {
                issues.push(`row ${ink}/${registerName}: ${part} clipped at viewport/table edge`);
              }
            }
          }
        }
        return issues;
      }, expected);

      const defects = [...problems, ...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
      if (defects.length > 0) defectsBySkin[skin] = defects;
    }

    expect(defectsBySkin).toEqual({});
    await close(page);
  }, SLOW);

  // admits: integration: CSS subgrid track alignment at >=42rem, inter-column gap balance, checkPage column-header checks, and axe-core across all 4 skins exist only in a real browser.
  test("Contrast table renders six aligned columns at tablet and desktop widths with zero overflow and zero axe defects in all four skins", async () => {
    for (const viewport of [TABLET, DESKTOP] as const) {
      const page = await open(viewport);
      await page.locator("#contrast").scrollIntoViewIfNeeded();

      const defectsBySkin: Partial<Record<SkinName, string[]>> = {};
      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const expected = expectedRatios(skin);
        const problems = await page.evaluate(
          ({ headers, rows }) => {
            const issues: string[] = [];
            const docWidth = document.documentElement.clientWidth;
            if (document.documentElement.scrollWidth > docWidth) {
              issues.push(`page overflows sideways: ${document.documentElement.scrollWidth} > ${docWidth}`);
            }
            const table = document.querySelector<HTMLTableElement>('#contrast table[aria-label="Contrast table"]');
            const wrapper = table?.parentElement;
            if (!table || !wrapper) return ["missing Contrast table"];

            const tableRect = table.getBoundingClientRect();
            if (tableRect.width > wrapper.clientWidth + 1) {
              issues.push(`table wider than wrapper: ${Math.round(tableRect.width)} > ${wrapper.clientWidth}`);
            }

            const ths = [...(table.tHead?.rows[0]?.cells ?? [])];
            if (ths.length !== headers.length) {
              issues.push(`expected ${headers.length} column headers, got ${ths.length}`);
              return issues;
            }
            const headRects = ths.map((th) => th.getBoundingClientRect());
            const firstTop = headRects[0]?.top ?? 0;
            for (const [index, expectedText] of headers.entries()) {
              const th = ths[index];
              const rect = headRects[index];
              if (!th || !rect) continue;
              if (th.textContent?.trim() !== expectedText) {
                issues.push(`col ${index}: expected header "${expectedText}", got "${th.textContent?.trim()}"`);
              }
              if (rect.height <= 8 || rect.width <= 8) {
                issues.push(`col ${expectedText}: header not visible in tabular mode`);
              }
              if (Math.abs(rect.top - firstTop) > 2) {
                issues.push(`col ${expectedText}: header not on single row`);
              }
              if (rect.left < tableRect.left - 1 || rect.right > tableRect.right + 1) {
                issues.push(`col ${expectedText}: header outside table bounds`);
              }
            }

            const bodyRows = [...(table.tBodies[0]?.rows ?? [])];
            if (bodyRows.length !== rows.length) {
              issues.push(`expected ${rows.length} ink rows, got ${bodyRows.length}`);
            }
            for (const [rowIndex, [ink, pairs]] of rows.entries()) {
              const tr = bodyRows[rowIndex];
              if (!tr) continue;
              const cells = [...tr.querySelectorAll<HTMLElement>("td")];
              for (const [cellIndex, [registerName, ratio]] of pairs.entries()) {
                const td = cells[cellIndex];
                const colHead = headRects[cellIndex + 1];
                if (!td || !colHead) continue;
                const spans = [...td.querySelectorAll<HTMLElement>(":scope > span")];
                const labelSpan = spans[0];
                const valueSpan = spans[1];
                if (labelSpan?.checkVisibility()) {
                  issues.push(`row ${ink}/${registerName}: inline mobile label visible in tabular mode`);
                }
                if (valueSpan?.textContent?.trim() !== ratio) {
                  issues.push(`row ${ink}/${registerName}: expected ratio "${ratio}", got "${valueSpan?.textContent?.trim()}"`);
                }
                const tdRect = td.getBoundingClientRect();
                if (Math.abs(tdRect.right - colHead.right) > 2) {
                  issues.push(`row ${ink}/${registerName}: cell right (${Math.round(tdRect.right)}) off column header (${Math.round(colHead.right)})`);
                }
                if (tdRect.left < tableRect.left - 1 || tdRect.right > tableRect.right + 1) {
                  issues.push(`row ${ink}/${registerName}: cell outside table bounds`);
                }
              }
            }
            return issues;
          },
          { headers: ["Ink", ...REGISTER_NAMES], rows: expected },
        );

        const defects = [...problems, ...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
        if (defects.length > 0) defectsBySkin[skin] = defects;
      }

      expect(defectsBySkin).toEqual({});
      await close(page);
    }
  }, SLOW);

  // admits: integration: watch() frame capture and rendered layout across all four skins at phone (375px) and desktop (1280px) viewports exist only in a real browser.
  test("Contrast table stands clean under watch across all four skins at phone and desktop widths", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);
      for (const [index, skin] of SKIN_NAMES.entries()) {
        if (index > 0) {
          await page.goto(`${home()}?skin=${skin}`, { waitUntil: "networkidle" });
          await waitForHydration(page);
        }
        await page.locator("#contrast").scrollIntoViewIfNeeded();
        await settle(page);
        await page.waitForTimeout(150);
        expect(await axeDefects(page)).toEqual([]);
      }
      await close(page);
    }
  }, SLOW);
});

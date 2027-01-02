/**
 * Disjoint browser regression suite for GraphLab `TrustFormulaTree` `AnchorLeafRow` layout:
 * verifies nested `ALL OF` / `ANY OF` anchor identifiers never truncate awkwardly in the `w-88`
 * desktop Seam Inspector (`1280x840`, `1024x768`) or on phone (`375x812`), longer identifiers
 * wrap strictly at delimiter boundaries (`/`, `_`, `:`, `-`) with top-aligned icons, and row
 * status chips align cleanly along a flush trailing rail across stacked rows (both clickable
 * `<button>` and non-clickable `<div>` leaves, across all four skins and light/dark registers)
 * with zero overlap, zero overflow, `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA compliance.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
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

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

interface MeasuredAnchorRow {
  readonly tagName: string;
  readonly groupIndex: number;
  readonly label: string;
  readonly chipText: string;
  readonly truncated: boolean;
  readonly textOverflow: string;
  readonly lines: readonly string[];
  readonly sameLine: boolean;
  readonly overlapsLabel: boolean;
  readonly insideRow: boolean;
  readonly insideInspector: boolean;
  readonly iconAlignedToFirstLine: boolean;
  readonly chipRight: number;
  readonly gapRightToRow: number;
}

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let fixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let frame = 0; frame < 8; frame += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
}

async function openFixture(viewport: ViewportSpec, sel: string, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  const base = home();
  await page.route(
    (url) => url.pathname === "/__graph-lab-trust-formula-rows.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__graph-lab-trust-formula-rows",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GraphLab TrustFormulaTree rows fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__graph-lab-trust-formula-rows.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${base}__graph-lab-trust-formula-rows?sel=${encodeURIComponent(sel)}`, { waitUntil: "networkidle" });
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

/** Measures every `AnchorLeafRow` (`<button>` or `<div>`) inside the Seam Inspector's `TrustFormulaTree`. */
async function measureAnchorRows(inspector: Locator): Promise<MeasuredAnchorRow[]> {
  return inspector.evaluate((aside) => {
    const insRect = aside.getBoundingClientRect();
    const groups = [...aside.querySelectorAll<HTMLElement>('[data-slot="trust-formula-group"]')];
    const rows = [
      ...aside.querySelectorAll<HTMLElement>(
        '[data-slot="anchor-leaf-row"], [data-slot="trust-formula-group"] > div:last-child > :is(button[title^="srn:"], div[title^="srn:"])',
      ),
    ];
    return rows.map((row) => {
      const rowRect = row.getBoundingClientRect();
      const parentGroup = row.closest<HTMLElement>('[data-slot="trust-formula-group"]');
      const groupIndex = parentGroup ? groups.indexOf(parentGroup) : -1;
      const labelWrap = row.querySelector<HTMLElement>("span.font-mono");
      const labelTextEl = labelWrap?.querySelector<HTMLElement>("span") ?? labelWrap;
      const iconEl = row.querySelector<SVGElement>("svg");
      const chipEl = [...row.children].find((el) => el.tagName === "SPAN" && el !== labelWrap) as HTMLElement | undefined;

      const labelRect = labelWrap?.getBoundingClientRect();
      const chipRect = chipEl?.getBoundingClientRect();
      const iconRect = iconEl?.getBoundingClientRect();

      const lines: string[] = [];
      let firstLineRect: DOMRect | null = null;
      if (labelTextEl) {
        const walker = document.createTreeWalker(labelTextEl, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let curTop: number | null = null;
        let curLine = "";
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const text = node.textContent ?? "";
          for (let i = 0; i < text.length; i += 1) {
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (firstLineRect === null) firstLineRect = rect;
            if (curTop === null || Math.abs(rect.top - curTop) > 2) {
              if (curLine.length > 0) lines.push(curLine);
              curTop = rect.top;
              curLine = text[i] ?? "";
            } else {
              curLine += text[i] ?? "";
            }
          }
        }
        if (curLine.length > 0) lines.push(curLine);
      }

      const style = labelTextEl ? getComputedStyle(labelTextEl) : null;
      const truncated = Boolean(
        (labelWrap && labelWrap.scrollWidth > labelWrap.clientWidth + 1) ||
          (labelTextEl && labelTextEl.scrollWidth > labelTextEl.clientWidth + 1) ||
          style?.textOverflow === "ellipsis",
      );
      const overlapsLabel = Boolean(
        labelRect &&
          chipRect &&
          labelRect.right > chipRect.left + 0.5 &&
          labelRect.bottom > chipRect.top + 0.5 &&
          labelRect.top < chipRect.bottom - 0.5,
      );
      const sameLine = Boolean(
        labelRect &&
          chipRect &&
          Math.abs((labelRect.top + labelRect.bottom) / 2 - (chipRect.top + chipRect.bottom) / 2) <= 2,
      );
      const insideRow = Boolean(
        labelRect &&
          chipRect &&
          labelRect.left >= rowRect.left - 0.5 &&
          labelRect.right <= rowRect.right + 0.5 &&
          chipRect.left >= rowRect.left - 0.5 &&
          chipRect.right <= rowRect.right + 0.5,
      );
      const insideInspector = Boolean(
        rowRect.left >= insRect.left - 0.5 &&
          rowRect.right <= insRect.right + 0.5 &&
          chipRect &&
          chipRect.right <= insRect.right + 0.5,
      );
      const iconAlignedToFirstLine = Boolean(
        iconRect &&
          firstLineRect &&
          Math.abs((iconRect.top + iconRect.bottom) / 2 - (firstLineRect.top + firstLineRect.bottom) / 2) <= 3,
      );

      return {
        tagName: row.tagName,
        groupIndex,
        label: labelWrap?.textContent?.trim() ?? "",
        chipText: chipEl?.textContent?.trim() ?? "",
        truncated,
        textOverflow: style?.textOverflow ?? "",
        lines,
        sameLine,
        overlapsLabel,
        insideRow,
        insideInspector,
        iconAlignedToFirstLine,
        chipRight: chipRect ? Math.round(chipRect.right * 10) / 10 : -1,
        gapRightToRow: chipRect ? Math.round((rowRect.right - chipRect.right) * 10) / 10 : -1,
      };
    });
  });
}

/** Asserts every wrapped line of an identifier breaks cleanly after `/`, `_`, `:`, or `-` (never mid-word). */
function expectDelimiterBoundaryWrap(row: MeasuredAnchorRow, context: string): void {
  expect({ context, label: row.label, joined: row.lines.join("") }).toEqual({
    context,
    label: row.label,
    joined: row.label,
  });
  for (let i = 0; i < row.lines.length; i += 1) {
    const line = row.lines[i] ?? "";
    if (i < row.lines.length - 1) {
      expect({ context, label: row.label, line, endsAtDelimiter: /[/_\-:]$/.test(line) }).toEqual({
        context,
        label: row.label,
        line,
        endsAtDelimiter: true,
      });
    }
    if (i > 0) {
      expect({ context, label: row.label, line, startsAtDelimiter: /^[/_\-:]/.test(line) }).toEqual({
        context,
        label: row.label,
        line,
        startsAtDelimiter: false,
      });
    }
  }
}

/** Asserts all sibling rows inside the same `trust-formula-group` share an identical trailing chip edge (`<= 1px`). */
function expectAlignedChipRails(rows: readonly MeasuredAnchorRow[], context: string): void {
  const byGroup = new Map<number, MeasuredAnchorRow[]>();
  for (const row of rows) {
    expect({ context, label: row.label, gapRightToRow: row.gapRightToRow }).toEqual({
      context,
      label: row.label,
      gapRightToRow: expect.any(Number),
    });
    expect(row.gapRightToRow).toBeGreaterThanOrEqual(7);
    expect(row.gapRightToRow).toBeLessThanOrEqual(11);
    const list = byGroup.get(row.groupIndex) ?? [];
    list.push(row);
    byGroup.set(row.groupIndex, list);
  }
  for (const [groupIndex, groupRows] of byGroup) {
    if (groupRows.length < 2) continue;
    const rights = groupRows.map((row) => row.chipRight);
    const spread = Math.max(...rights) - Math.min(...rights);
    expect({ context, groupIndex, spread: Math.round(spread * 10) / 10 }).toEqual({
      context,
      groupIndex,
      spread: expect.any(Number),
    });
    expect(spread).toBeLessThanOrEqual(1);
  }
}

describe.skipIf(browser === undefined)("GraphLab TrustFormulaTree anchor rows in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "graph-lab-trust-formula-rows-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle graph-lab-trust-formula-rows-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
    }
    fixtureJs = await built.outputs[0].text();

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

  // admits: integration: compiled Tailwind v4 flexbox layout, real JetBrains Mono/DM Sans/Arial glyph widths, scrollWidth vs clientWidth truncation checks, trailing chip rail pixel alignment, click-through navigation, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across 1280x840, 1024x768, 375x812 and all four skins exist only in a real browser.
  test("nested ALL OF / ANY OF Seam Inspector rows display full untruncated identifiers and flush-right aligned status chips across desktop, laptop, phone, and all four skins", async () => {
    const expectedLabels = ["vendor/jwks", "vendor/oidc-certs", "vendor/webhook-cert", "vendor/partner-jwks"];
    const expectedChips = ["Observed · 5m · prod", "Stale · >1h", "Failed", "Unobserved"];

    for (const [vpName, vp] of [
      ["desktop-1280", DESKTOP],
      ["laptop-1024", LAPTOP],
      ["phone-375", PHONE],
    ] as const) {
      const page = await openFixture(vp, "e-gw-auth", true);
      const inspector = page.getByRole("complementary", { name: "Inspector" });
      await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
      await settle(page);

      for (const skin of SKIN_NAMES) {
        const themes: readonly ("light" | "dark")[] =
          vpName === "desktop-1280" && skin !== "govuk" ? ["light", "dark"] : ["light"];
        for (const theme of themes) {
          await wear(page, skin, theme);
          const ctx = `${vpName}/${skin}/${theme}`;
          const rows = await measureAnchorRows(inspector);
          expect(rows.map((r) => r.label)).toEqual(expectedLabels);
          expect(rows.map((r) => r.chipText)).toEqual(expectedChips);

          for (const row of rows) {
            expect({ ctx, label: row.label, truncated: row.truncated, textOverflow: row.textOverflow }).toEqual({
              ctx,
              label: row.label,
              truncated: false,
              textOverflow: "clip",
            });
            expect({ ctx, label: row.label, lines: row.lines }).toEqual({
              ctx,
              label: row.label,
              lines: [row.label],
            });
            expect({
              ctx,
              label: row.label,
              sameLine: row.sameLine,
              overlapsLabel: row.overlapsLabel,
              insideRow: row.insideRow,
              insideInspector: row.insideInspector,
              iconAlignedToFirstLine: row.iconAlignedToFirstLine,
            }).toEqual({
              ctx,
              label: row.label,
              sameLine: true,
              overlapsLabel: false,
              insideRow: true,
              insideInspector: true,
              iconAlignedToFirstLine: true,
            });
          }

          expectAlignedChipRails(rows, ctx);
          expect({ ctx, defects: await checkPage(page, CORNERS) }).toEqual({ ctx, defects: [] });
          expect({ ctx, axe: await axeDefects(page) }).toEqual({ ctx, axe: [] });
        }
      }

      // Clicking vendor/partner-jwks navigates cleanly to its Node Inspector (scoped inside Inspector away from announcer).
      await wear(page, "sibylline", "light");
      await inspector.getByRole("button", { name: /vendor\/partner-jwks/ }).click();
      await inspector.getByRole("heading", { level: 2, name: "partner-jwks" }).waitFor({ state: "visible" });
      await settle(page);
      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);

      await close(page);
    }
  }, SLOW);

  // admits: integration: Range.getClientRects() delimiter-boundary line wrapping, flex-wrap chip drop to aligned trailing rail, icon top-line alignment, clickable button vs non-clickable div AnchorLeafRow geometry, depth-2 nesting, watch/checkPage, and axeDefects across desktop, laptop, phone, and all four skins exist only in a real browser.
  test("long identifiers, medium labels with long freshness chips, non-clickable missing-node rows, and depth-2 nesting wrap cleanly at delimiters with flush-right chips", async () => {
    const expected = [
      { tagName: "BUTTON", label: "identity-platform-eu-west/JWT_SIGNING_PRIVATE_KEY", chipText: "self-forges" },
      { tagName: "BUTTON", label: "vendor/partner-jwks-observed", chipText: "Observed · 5m · prod" },
      { tagName: "DIV", label: "vendor/unprobed-missing-node", chipText: "unprobed" },
      { tagName: "BUTTON", label: "vendor/EXT_PARTNER_SIGNING_KEY", chipText: "external" },
      { tagName: "BUTTON", label: "vendor/partner-jwks", chipText: "Unobserved" },
    ];

    for (const [vpName, vp] of [
      ["desktop-1280", DESKTOP],
      ["laptop-1024", LAPTOP],
      ["phone-375", PHONE],
    ] as const) {
      const page = await openFixture(vp, "e-deep-wrap", true);
      const inspector = page.getByRole("complementary", { name: "Inspector" });
      await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
      await settle(page);

      let observedWrappedLabel = false;
      let observedWrappedChip = false;

      for (const skin of SKIN_NAMES) {
        const themes: readonly ("light" | "dark")[] =
          vpName === "desktop-1280" && skin !== "govuk" ? ["light", "dark"] : ["light"];
        for (const theme of themes) {
          await wear(page, skin, theme);
          const ctx = `${vpName}/${skin}/${theme}`;
          const rows = await measureAnchorRows(inspector);
          expect(rows.map(({ tagName, label, chipText }) => ({ tagName, label, chipText }))).toEqual(expected);

          for (const row of rows) {
            expect({ ctx, label: row.label, truncated: row.truncated }).toEqual({
              ctx,
              label: row.label,
              truncated: false,
            });
            expectDelimiterBoundaryWrap(row, ctx);
            expect({
              ctx,
              label: row.label,
              overlapsLabel: row.overlapsLabel,
              insideRow: row.insideRow,
              insideInspector: row.insideInspector,
              iconAlignedToFirstLine: row.iconAlignedToFirstLine,
            }).toEqual({
              ctx,
              label: row.label,
              overlapsLabel: false,
              insideRow: true,
              insideInspector: true,
              iconAlignedToFirstLine: true,
            });
            if (row.lines.length >= 2) observedWrappedLabel = true;
            if (!row.sameLine) observedWrappedChip = true;
          }

          expectAlignedChipRails(rows, ctx);
          expect({ ctx, defects: await checkPage(page, CORNERS) }).toEqual({ ctx, defects: [] });
          expect({ ctx, axe: await axeDefects(page) }).toEqual({ ctx, axe: [] });
        }
      }

      // Guard against vacuous passes: verify both multi-line identifier wrapping and wrapped right-aligned chips occurred.
      expect(observedWrappedLabel).toBe(true);
      expect(observedWrappedChip).toBe(true);

      await close(page);
    }
  }, SLOW);
});

/**
 * Browser regression suite for the hero install command (`#install`): clean URL path-boundary wrapping with zero
 * single-character orphan lines and zero horizontal overflow at phone widths, single-line rendering at tablet and
 * desktop widths, exact selection/clipboard parity, and zero checkPage/axe violations across all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const INSTALL = "bunx shadcn add https://ui.sibylline.group/r/tokens.json";
const CLEAN_BREAK = /(\s|[^/:]\/)$/;

const COMPACT_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true } as const;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

type Viewport = typeof COMPACT_PHONE | typeof PHONE | typeof TABLET | typeof DESKTOP;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function open(viewport: Viewport, path = "", track = false): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({
    ...viewport,
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
  });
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

async function inspectHeroInstall(page: Page): Promise<{ readonly lines: readonly string[]; readonly problems: readonly string[] }> {
  return page.evaluate((expected) => {
    const problems: string[] = [];
    const docWidth = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > docWidth) {
      problems.push(`page overflows sideways: ${document.documentElement.scrollWidth} > ${docWidth}`);
    }

    const pre = document.querySelector<HTMLElement>("#install");
    const code = pre?.querySelector<HTMLElement>("code");
    if (!pre || !code) return { lines: [], problems: ["missing #install code block"] };

    const preRect = pre.getBoundingClientRect();
    if (preRect.left < -1 || preRect.right > docWidth + 1) {
      problems.push(`#install outside viewport: [${Math.round(preRect.left)}, ${Math.round(preRect.right)}]`);
    }
    if (pre.scrollWidth > pre.clientWidth + 1) {
      problems.push(`#install overflows horizontally: scrollWidth ${pre.scrollWidth} > clientWidth ${pre.clientWidth}`);
    }
    if (code.textContent !== expected) {
      problems.push(`#install textContent mismatch: got ${JSON.stringify(code.textContent)}`);
    }

    const selection = window.getSelection();
    if (selection) {
      selection.selectAllChildren(code);
      const selected = selection.toString();
      selection.removeAllRanges();
      if (selected !== expected) {
        problems.push(`#install selection mismatch: got ${JSON.stringify(selected)}`);
      }
    }

    const byTop = new Map<number, string>();
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const text = node.textContent ?? "";
      for (let index = 0; index < text.length; index += 1) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const top = Math.round(rect.top);
        byTop.set(top, (byTop.get(top) ?? "") + (text[index] ?? ""));
      }
    }
    const lines = [...byTop.entries()].toSorted((a, b) => a[0] - b[0]).map(([, line]) => line);
    return { lines, problems };
  }, INSTALL);
}

describe.skipIf(browser === undefined)("Hero install command in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: monospace glyph metrics across JetBrains Mono and system UI monospace, <wbr> line breaking, Range line-box measurement, bounding-box containment, selection/clipboard preservation, checkPage, and axe-core contrast across all 4 skins exist only in a real browser.
  test("Hero install command wraps cleanly at path boundaries with no orphan character and zero horizontal overflow across all four skins at phone widths", async () => {
    for (const [label, viewport] of [
      ["375px", PHONE],
      ["320px", COMPACT_PHONE],
    ] as const) {
      const page = await open(viewport);
      const defectsBySkin: Partial<Record<SkinName, string[]>> = {};

      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const { lines, problems } = await inspectHeroInstall(page);
        const trimmed = lines.map((line) => line.trim());
        const issues = [...problems];

        if (lines.join("") !== INSTALL) {
          issues.push(`${label}: rendered lines lost characters: ${JSON.stringify(lines)}`);
        }
        if (trimmed.some((line) => line.length <= 1)) {
          issues.push(`${label}: single-character orphan line in ${JSON.stringify(trimmed)}`);
        }
        if (!trimmed.some((line) => line.includes("https://ui.sibylline.group/"))) {
          issues.push(`${label}: host split across lines in ${JSON.stringify(trimmed)}`);
        }
        if (!trimmed.some((line) => line.includes("tokens.json"))) {
          issues.push(`${label}: "tokens.json" split across lines in ${JSON.stringify(trimmed)}`);
        }
        for (const line of lines.slice(0, -1)) {
          if (!CLEAN_BREAK.test(line)) {
            issues.push(`${label}: mid-word break at end of ${JSON.stringify(line)} in ${JSON.stringify(lines)}`);
          }
        }

        if (viewport === PHONE) {
          const copyHost = page.locator("#install + div");
          await copyHost.getByRole("button", { name: "Copy install command" }).click();
          await copyHost.getByRole("status").filter({ hasText: "Copied" }).waitFor();
          const copied = await page.evaluate(() => navigator.clipboard.readText());
          if (copied !== INSTALL) {
            issues.push(`${label}: CopyButton wrote ${JSON.stringify(copied)}`);
          }
          await copyHost.getByRole("button", { name: "Copy install command", exact: true }).waitFor({ timeout: 5000 });
        }

        const defects = [...issues, ...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
        if (defects.length > 0) defectsBySkin[skin] = defects;
      }

      expect(defectsBySkin).toEqual({});
      await close(page);
    }
  }, SLOW);

  // admits: integration: single-line responsive layout at 768px and 1280px, element containment, checkPage, and axe-core contrast across all 4 skins exist only in a real browser.
  test("Hero install command fits on a single line at tablet and desktop widths with zero overflow and zero axe defects across all four skins", async () => {
    for (const [label, viewport] of [
      ["768px", TABLET],
      ["1280px", DESKTOP],
    ] as const) {
      const page = await open(viewport);
      const defectsBySkin: Partial<Record<SkinName, string[]>> = {};

      for (const skin of SKIN_NAMES) {
        await wear(page, skin);
        const { lines, problems } = await inspectHeroInstall(page);
        const issues = [...problems];
        if (lines.length !== 1 || lines[0] !== INSTALL) {
          issues.push(`${label}: expected single line [${JSON.stringify(INSTALL)}], got ${JSON.stringify(lines)}`);
        }
        const defects = [...issues, ...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
        if (defects.length > 0) defectsBySkin[skin] = defects;
      }

      expect(defectsBySkin).toEqual({});
      await close(page);
    }
  }, SLOW);

  // admits: integration: watch() frame capture and rendered hero layout across all four skins at 375px phone and 1280px desktop viewports exist only in a real browser.
  test("Hero install command stands clean under watch across all four skins at phone and desktop widths", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);
      for (const [index, skin] of SKIN_NAMES.entries()) {
        if (index > 0) {
          await page.goto(`${home()}?skin=${skin}`, { waitUntil: "networkidle" });
          await waitForHydration(page);
        }
        await settle(page);
        await page.waitForTimeout(150);
        expect(await axeDefects(page)).toEqual([]);
      }
      await close(page);
    }
  }, SLOW);
});

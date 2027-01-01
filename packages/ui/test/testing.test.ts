/** Browser regression checks for `@sibylline-labs/ui/testing`. */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { checkPage, watch } from "../src/testing.ts";

const SLOW = 30_000;

function cachedChromiumShell(): string | undefined {
  const roots = [
    process.env["PLAYWRIGHT_BROWSERS_PATH"],
    join(homedir(), ".cache", "ms-playwright"),
    join(homedir(), "Library", "Caches", "ms-playwright"),
  ].filter((dir): dir is string => typeof dir === "string" && dir.length > 0 && existsSync(dir));
  for (const root of roots) {
    const dirs = readdirSync(root).filter((name) => name.startsWith("chromium_headless_shell-")).toSorted().toReversed();
    for (const dir of dirs) {
      for (const sub of [
        "chrome-headless-shell-linux64/chrome-headless-shell",
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
        "chrome-headless-shell-mac-x64/chrome-headless-shell",
      ]) {
        const candidate = join(root, dir, sub);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

const launch = (): Promise<Browser | undefined> =>
  chromium
    .launch({ channel: "chrome" })
    .catch(() => chromium.launch())
    .catch((error: unknown) => {
      const executablePath = cachedChromiumShell();
      if (executablePath) return chromium.launch({ executablePath });
      if (process.env["CI"]) throw error;
      console.warn("The testing browser checks are skipped: Google Chrome is not installed.");
      return undefined;
    });

const browser = await launch();

const HEAD = `<!doctype html><meta name="viewport" content="width=device-width"><style>
  * { box-sizing: border-box } body { margin: 0; font: 16px/1.5 sans-serif } p, h1, h2 { margin: 0 }
</style>`;

async function render(html: string, reducedMotion: "reduce" | "no-preference" = "reduce"): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion });
  const page = await context.newPage();
  await page.setContent(HEAD + html);
  return page;
}

describe.skipIf(browser === undefined)("checkPage and watch closing overlays", () => {
  afterAll(() => browser?.close());

  // admits: integration: DOM getBoundingClientRect(), checkVisibility(), and closest('[data-ending-style]') inside page.evaluate exist only in a real browser layout engine.
  test.concurrent("closing dialogs, popups, sheets and toasts with data-ending-style (direct or ancestor) are ignored while open off-screen ones are still caught", async () => {
    const closingCases = [
      '<main><h1>Settings</h1></main><div role="dialog" data-ending-style style="position:fixed;inset:auto 0 0;height:200px;background:#fff;transform:translateY(100%)"><h2>Sheet</h2><button>Close</button></div>',
      '<main><h1>Search</h1></main><div data-ending-style style="position:fixed;inset:auto 0 0;height:200px;background:#fff;transform:translateY(100%)"><div role="dialog" aria-label="Stations"><h2>Stations</h2><button>Leeds</button></div></div>',
      '<main><h1>Form</h1></main><div role="listbox" data-ending-style style="position:fixed;top:-900px;height:40px;background:#fff"><div role="option">Leeds</div></div>',
      '<main><h1>Form</h1></main><div data-ending-style style="position:fixed;top:-900px;height:40px;background:#fff"><div role="listbox"><div role="option">Leeds</div></div></div>',
      '<main><h1>Home</h1></main><div data-slot="toast" data-ending-style style="position:fixed;right:16px;bottom:16px;background:#111;color:#fff;transform:translateY(120px)">Saved</div>',
      '<main><h1>Home</h1></main><div role="dialog" data-ending-style style="position:fixed;top:0;right:0;width:300px;height:100vh;background:#fff;transform:translateX(100%)"><h2>Details</h2><button>Close</button></div>',
    ];
    for (const html of closingCases) {
      const page = await render(html);
      expect(await checkPage(page)).toEqual([]);
      await page.context().close();
    }

    const openOffScreenCases = [
      '<main><h1>Settings</h1></main><div role="dialog" style="position:fixed;inset:auto 0 0;height:200px;background:#fff;transform:translateY(100%)"><h2>Sheet</h2><button>Close</button></div>',
      '<main><h1>Form</h1></main><div role="listbox" style="position:fixed;top:-900px;height:40px;background:#fff"><div role="option">Leeds</div></div>',
      '<main><h1>Home</h1></main><div data-slot="toast" style="position:fixed;right:16px;bottom:16px;background:#111;color:#fff;transform:translateY(120px)">Saved</div>',
    ];
    for (const html of openOffScreenCases) {
      const page = await render(html);
      expect(await checkPage(page)).toContainEqual(expect.stringContaining("opened off the screen:"));
      await page.context().close();
    }
  }, SLOW);

  // admits: integration: Web Animations document.getAnimations() completion and post-transition static geometry during the unmount gap exist only in a real browser with live CSS transitions.
  test.concurrent("a sheet in the post-animation unmount frame gap after a CSS slide transition is ignored by checkPage", async () => {
    const page = await render(
      `<style>
        .drawer { position: fixed; inset: auto 0 0; height: 200px; background: #fff; transform: translateY(0); transition: transform 40ms linear; }
        .drawer[data-ending-style] { transform: translateY(100%); }
      </style>
      <main><h1>Page</h1></main>
      <div id="sheet" role="dialog" class="drawer"><h2>Bottom sheet</h2><p>Content</p></div>`,
      "no-preference",
    );
    await page.evaluate(() => {
      document.getElementById("sheet")?.setAttribute("data-ending-style", "");
    });
    await page.waitForFunction(() => {
      const el = document.getElementById("sheet");
      return el !== null && el.getBoundingClientRect().top >= window.innerHeight && document.getAnimations().every((anim) => anim.playState !== "running");
    });
    expect(await checkPage(page)).toEqual([]);
    await page.context().close();
  }, SLOW);

  // admits: integration: document.elementsFromPoint() hit-testing and buried() occlusion behind a closing overlay exist only in a real browser compositor.
  test.concurrent("real defects on the rest of the page, including overlaps under an opaque closing overlay, are still reported", async () => {
    const pillPage = await render(
      '<main><button style="border-radius:999px;border:0">Show all</button></main><div role="dialog" data-ending-style style="position:fixed;inset:auto 0 0;height:200px;background:#fff;transform:translateY(100%)"><h2>Sheet</h2></div>',
    );
    expect(await checkPage(pillPage)).toEqual(['a pill (999px): <button> "Show all"']);
    await pillPage.context().close();

    const overlapPage = await render(
      `<div style="position:relative;height:200px">
        <p style="position:absolute;top:20px;left:20px">First line of text</p>
        <p style="position:absolute;top:20px;left:20px">Second line of text</p>
      </div>
      <div role="dialog" data-ending-style style="position:fixed;inset:0;background:#fff"><p>Closing</p></div>`,
    );
    expect(await checkPage(overlapPage)).toContainEqual(expect.stringContaining("overlap:"));
    await overlapPage.context().close();
  }, SLOW);

  // admits: integration: watch() pointer listeners, requestAnimationFrame landing tracking, and disturbed() multi-step state exist only across real browser interactions.
  test.concurrent("watch ignores a closing dialog with data-ending-style during immediate judge, subsequent taps, and unmount before a second dialog", async () => {
    const fixture = `<main><h1>Page</h1><button id="open1">Open first</button><button id="next">Next</button><button id="open2">Open second</button></main>
      <script>
        document.getElementById("open1").onclick = () => {
          const d = document.createElement("div");
          d.id = "d1";
          d.setAttribute("role", "dialog");
          d.setAttribute("style", "position:fixed;inset:auto 0 0;height:200px;background:#fff");
          d.innerHTML = '<h2>First sheet</h2><button id="done">Done</button>';
          document.body.append(d);
          document.getElementById("done").onclick = () => {
            d.setAttribute("data-ending-style", "");
            d.style.transform = "translateY(100%)";
          };
        };
        document.getElementById("open2").onclick = () => {
          document.getElementById("d1")?.remove();
          const d2 = document.createElement("div");
          d2.setAttribute("role", "dialog");
          d2.setAttribute("aria-label", "Second sheet");
          d2.setAttribute("style", "position:fixed;inset:auto 0 0;height:200px;background:#fff");
          d2.innerHTML = '<h2>Second sheet</h2><button>Confirm</button>';
          document.body.append(d2);
        };
      </script>`;

    // Interleaving 1: open >500ms, close into unmount gap, judge immediately via watched.found()
    const immediate = await render(fixture);
    const watchedImmediate = await watch(immediate);
    await immediate.click("#open1");
    await immediate.waitForTimeout(550);
    await immediate.click("#done");
    expect(await watchedImmediate.found()).toEqual([]);
    await immediate.context().close();

    // Interleaving 2 & 3: open >500ms, close into unmount gap, tap page button while closing dialog stays mounted, then unmount as a second dialog opens
    const chained = await render(fixture);
    const watchedChained = await watch(chained);
    await chained.click("#open1");
    await chained.waitForTimeout(550);
    await chained.click("#done");
    await chained.waitForTimeout(50);
    await chained.click("#next");
    await chained.click("#open2");
    expect(await watchedChained.found()).toEqual([]);
    await chained.context().close();
  }, SLOW);
});

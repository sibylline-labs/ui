/** Regression checks for `axeDefects`: proves once-per-document injection reuses `window.axe`, catches new defects, and re-injects on reload. */
import { afterAll, describe, expect, test } from "bun:test";
import { axeDefects } from "./axe.ts";
import { launch } from "./browser.ts";

const SLOW = 30_000;
const CLEAN_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Axe check</title></head><body><main><h1>Axe check</h1><button type="button">Continue</button></main></body></html>`;

const browser = await launch();

describe.skipIf(browser === undefined)("shared axeDefects helper in Chrome", () => {
  afterAll(async () => {
    await browser?.close();
  }, SLOW);

  // admits: integration: Chromium window lifecycle, axe-core runtime state across repeated document mutations, and reload script reset exist only in a real browser.
  test("axeDefects reuses window.axe across consecutive checks without missing new WCAG defects and re-injects after reload", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ viewport: { width: 800, height: 600 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      await page.route("http://axe-check.test/", (route) =>
        route.fulfill({ contentType: "text/html; charset=utf-8", body: CLEAN_HTML }),
      );
      await page.goto("http://axe-check.test/", { waitUntil: "load" });

      expect(await axeDefects(page)).toEqual([]);

      // Attach a marker to `window.axe`; a second call on the same document must reuse it rather than re-evaluating `axe.source`.
      await page.evaluate(() => {
        (window as unknown as { axe: { reuseMarker?: string } }).axe.reuseMarker = "reused";
        const empty = document.createElement("button");
        empty.id = "empty-btn";
        document.querySelector("main")?.appendChild(empty);
      });

      const defects = await axeDefects(page);
      expect(defects).toContainEqual(expect.stringContaining("axe button-name: #empty-btn"));
      expect(await page.evaluate(() => (window as unknown as { axe?: { reuseMarker?: string } }).axe?.reuseMarker)).toBe("reused");

      await page.evaluate(() => document.getElementById("empty-btn")?.remove());
      expect(await axeDefects(page)).toEqual([]);
      expect(await page.evaluate(() => (window as unknown as { axe?: { reuseMarker?: string } }).axe?.reuseMarker)).toBe("reused");

      // Reloading resets `window`; `axeDefects` must re-inject `axe.source` and continue detecting violations.
      await page.reload({ waitUntil: "load" });
      expect(await page.evaluate(() => (window as unknown as { axe?: { reuseMarker?: string } }).axe?.reuseMarker)).toBeUndefined();
      await page.evaluate(() => {
        const empty = document.createElement("button");
        empty.id = "after-reload-btn";
        document.querySelector("main")?.appendChild(empty);
      });
      expect(await axeDefects(page)).toContainEqual(expect.stringContaining("axe button-name: #after-reload-btn"));
    } finally {
      await context.close();
    }
  }, SLOW);
});

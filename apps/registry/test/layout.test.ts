/**
 * The browser gate: every component on the showcase, in Chrome, against the built Worker, at three widths in all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 * `UI_SHOTS=<directory>` also writes a screenshot of each state, to look at.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { ITEMS } from "../src/registry.ts";
import { serve } from "./serve.ts";

const PORT = 4187;
const HOME = `http://localhost:${PORT}/`;
const SLOW = 90_000;
const SHOTS = process.env["UI_SHOTS"];

const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const SCREENS = { phone: PHONE, tablet: TABLET, laptop: LAPTOP, desktop: DESKTOP } as const;
type Screen = keyof typeof SCREENS;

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

const browser: Browser | undefined = await chromium
  .launch({ channel: "chrome" })
  .catch(() => chromium.launch())
  .catch((error: unknown) => {
    const executablePath = cachedChromiumShell();
    if (executablePath) return chromium.launch({ executablePath });
    if (process.env["CI"]) throw error;
    console.warn("The browser gate is skipped: Google Chrome is not installed.");
    return undefined;
  });
let server: Awaited<ReturnType<typeof serve>> | undefined;

async function open(screen: Screen, path = ""): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...SCREENS[screen], reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await page.goto(HOME + path, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/** What is wrong with the layout as it stands. It runs in the page, so its helpers live inside it. */
/* oxlint-disable unicorn/consistent-function-scoping */
function layoutDefects(): string[] {
  const found: string[] = [];
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width) found.push(`the page scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`);

  const name = (el: Element) => `<${el.tagName.toLowerCase()}> "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`;
  const up = (el: Element, is: (style: CSSStyleDeclaration) => boolean): Element | null => {
    for (let at: Element | null = el; at; at = at.parentElement) if (is(getComputedStyle(at))) return at;
    return null;
  };
  // An open dialog or list lies over the page on purpose, so each is judged by itself.
  const layer = (el: Element) => el.closest(":popover-open, :modal") ?? document.body;
  const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !up(el, ({ clipPath }) => clipPath !== "none");

  for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || !seen(el)) continue;
    const scrolls = up(el, ({ overflowX }) => /auto|scroll/.test(overflowX));
    if ((box.right > width + 1 || box.left < -1) && !scrolls && !(el instanceof SVGElement)) found.push(`off the screen: ${name(el)}`);
    const { borderTopLeftRadius: corner, textOverflow } = getComputedStyle(el);
    const radius = corner.endsWith("%") ? (Number.parseFloat(corner) / 100) * Math.min(box.width, box.height) : Number.parseFloat(corner);
    if (radius > 10 || (corner.endsWith("%") && Math.abs(box.width - box.height) > 1)) found.push(`a pill (${corner}): ${name(el)}`);
    if (el.matches("button, a, [role=option]") && el.scrollWidth > el.clientWidth + 1 && textOverflow !== "ellipsis") found.push(`its label is wider than it: ${name(el)}`);
  }

  for (const el of document.querySelectorAll("[role=dialog], [role=listbox], [data-slot=toast]")) {
    if (!el.checkVisibility()) continue;
    const box = el.getBoundingClientRect();
    if (box.top < -1 || box.bottom > innerHeight + 1 || box.height < 2) found.push(`opened off the screen: ${name(el)}`);
  }

  // Controls, and each run of text, must not lie across one another.
  const boxes: { el: Element; box: DOMRect; layer: Element }[] = [];
  for (const el of document.body.querySelectorAll("a, button, input:not([aria-hidden]), textarea, [role=option]")) {
    if (seen(el)) boxes.push({ el, box: el.getBoundingClientRect(), layer: layer(el) });
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { currentNode: node } = texts;
    const el = node.parentElement;
    if (!el || !node.textContent?.trim() || el.closest("script, style") || !seen(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    boxes.push({ el, box: range.getBoundingClientRect(), layer: layer(el) });
  }
  const hidden = (el: Element, box: DOMRect) => {
    const clip = up(el, ({ overflowY }) => /auto|scroll|hidden/.test(overflowY));
    if (!clip || clip === document.body || clip === document.documentElement) return false;
    const view = clip.getBoundingClientRect();
    return box.bottom > view.bottom + 1 || box.top < view.top - 1;
  };
  const shown = boxes.filter(({ el, box }) => box.width > 1 && box.height > 1 && !hidden(el, box));
  shown.forEach((a, i) => {
    for (const b of shown.slice(i + 1)) {
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // The arrow of a combobox lies in the end of its field, which keeps that room clear.
      if (a.el.matches("[data-slot=combobox-input]") && a.el.parentElement?.contains(b.el)) continue;
      // Runs of one paragraph share its lines.
      const paragraph = a.el.closest("p, dt, h1, h2, h3, code");
      if (paragraph?.contains(b.el)) continue;
      const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
      if (across > 2 && down > Math.min(a.box.height, b.box.height) * 0.25) found.push(`overlap: ${name(a.el)} and ${name(b.el)}`);
    }
  });

  // An inline-block of no height sits on the baseline, so its foot is where the figures stand.
  const baseline = (el: Element) => {
    const mark = el.appendChild(document.createElement("span"));
    mark.style.display = "inline-block";
    const { bottom } = mark.getBoundingClientRect();
    mark.remove();
    return bottom;
  };
  for (const strip of document.querySelectorAll("dl:has([data-metric])")) {
    const rows = new Map<number, number[]>();
    for (const value of strip.querySelectorAll("[data-metric]")) {
      const top = Math.round(value.parentElement?.getBoundingClientRect().top ?? 0);
      rows.set(top, [...(rows.get(top) ?? []), baseline(value)]);
    }
    for (const row of rows.values()) if (Math.max(...row) - Math.min(...row) > 0.5) found.push(`figures off one baseline: ${row.join(", ")}`);
  }

  for (const group of document.querySelectorAll("[role=radiogroup]")) {
    const cells = [...group.querySelectorAll("[role=radio]")].filter(seen).map((cell) => cell.getBoundingClientRect());
    const widths = cells.map((cell) => cell.width);
    if (Math.max(...widths) - Math.min(...widths) > 1) found.push(`unequal segments: ${name(group)}`);
    const [tops, lefts] = [new Set(cells.map(({ top }) => Math.round(top))), new Set(cells.map(({ left }) => Math.round(left)))];
    if (tops.size > 1 && lefts.size > 1) found.push(`the segments wrapped: ${name(group)}`);
    // A word that is cut across two lines has a client rect on each. Only a space may end a line.
    for (const cell of group.querySelectorAll("[role=radio]")) {
      if (!seen(cell)) continue;
      const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        const { currentNode: node } = words;
        for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) found.push(`a word is broken across lines: "${word}" in ${name(group)}`);
        }
      }
    }
  }
  return found;
}
/* oxlint-enable unicorn/consistent-function-scoping */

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
      still = now === last && document.getAnimations().every(({ playState, effect }) => playState !== "running" || effect?.getTiming().iterations === Number.POSITIVE_INFINITY) ? still + 1 : 0;
      last = now;
    }
  });
/* oxlint-enable unicorn/consistent-function-scoping */

type Found = Partial<Record<SkinName, string[]>>;

/** The page in every skin. A skin with nothing wrong is left out, so `{}` is a pass. */
async function audit(page: Page, state: string): Promise<Found> {
  const found: Found = {};
  for (const skin of SKIN_NAMES) {
    await page.evaluate((name) => {
      document.documentElement.dataset["skin"] = name;
    }, skin);
    await settle(page);
    const defects = [...(await page.evaluate(layoutDefects)), ...(await axeDefects(page))];
    if (defects.length > 0) found[skin] = defects;
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      const width = page.viewportSize()?.width;
      await page.screenshot({ path: join(SHOTS, `${state}-${width}-${skin}.png`), fullPage: state === "page" });
    }
  }
  return found;
}

describe.skipIf(browser === undefined)("the showcase in Chrome", () => {
  beforeAll(async () => {
    server = await serve(PORT);
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    server?.stop();
  }, SLOW);

  for (const screen of Object.keys(SCREENS) as Screen[]) {
    // admits: integration: only a browser works out overflow, overlap, baselines, corners and the contrast of what is painted.
    test.concurrent(`every component stands clean at ${screen} width in every skin`, async () => {
      const page = await open(screen);
      expect(await audit(page, "page")).toEqual({});
      await page.context().close();
    }, SLOW);

    // admits: integration: what opens is placed by script against the screen, so it has its own overflow, scrim and contrast.
    test.concurrent(`what opens stands clean at ${screen} width in every skin`, async () => {
      const page = await open(screen);
      const press = (name: string) => page.getByRole("button", { name, exact: true }).first();
      const states: Record<string, Found> = {};
      const look = async (state: string) => {
        const found = await audit(page, state);
        if (Object.keys(found).length > 0) states[state] = found;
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

      await press("Lift the cover").click();
      await press("Save ticket").click();
      await press("Pay").click();
      await page.getByText("Payment refused").first().waitFor();
      await look("armed-and-toasts");
      expect(states).toEqual({});
      await page.context().close();
    }, SLOW);
  }

  // admits: integration: the page and the registry are built apart, and a component nobody shows is one the gate never sees.
  test.concurrent("every component in the registry is on the page", async () => {
    const page = await open("desktop");
    const shown = await page.locator("[data-specimen]").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset["specimen"]));
    expect(shown.toSorted()).toEqual(ITEMS.filter(({ type }) => type === "registry:ui").map(({ name }) => name).toSorted());
    await page.context().close();
  }, SLOW);

  // admits: integration: focus moving into a modal and back to what opened it exists only in a browser.
  test.concurrent("the menu opens on a phone, closes on Escape and gives the focus back", async () => {
    const page = await open("phone");
    const trigger = page.getByRole("button", { name: "Menu", exact: true });
    await trigger.click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    expect(await menu.getByRole("link").allInnerTexts()).toEqual(["Actions", "Fields", "Surfaces", "Registers", "Contrast", "Install"]);
    expect(await audit(page, "menu")).toEqual({});
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.context().close();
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

    // Last, because it leaves the page in another skin.
    await page.evaluate(() => {
      Reflect.deleteProperty(visualViewport ?? {}, "height");
      Reflect.deleteProperty(visualViewport ?? {}, "offsetTop");
    });
    await page.setViewportSize({ width: 375, height: 420 });
    await from.tap();
    await picker.waitFor();
    expect(await audit(page, "picker-keyboard")).toEqual({});
    expect(errors).toEqual([]);
    await page.context().close();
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
    await page.getByText("No station matches").waitFor();
    await from.press("Escape");
    await from.blur();
    expect(await from.inputValue()).toBe("London Euston (EUS)");
    await page.context().close();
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
    await page.context().close();
  }, SLOW);

  // admits: integration: the script in the head, storage and the address only meet in a browser.
  test.concurrent("a shared skin applies before any app script, and a choice is kept", async () => {
    const page = await open("desktop", "?skin=govuk");
    const skin = () => page.evaluate(() => document.documentElement.dataset["skin"]);
    const bare = await page.context().newPage();
    await bare.route("**/*.js", (route) => route.abort());
    await bare.goto(`${HOME}?skin=gbr`);
    expect(await bare.evaluate(() => document.documentElement.dataset["skin"])).toBe("gbr");
    expect(await skin()).toBe("govuk");
    expect(await bare.evaluate(() => localStorage.getItem("sibylline-ui:skin"))).toBe("gbr");
    await page.getByRole("radiogroup", { name: "Skin of this page" }).getByRole("radio", { name: "Fluid" }).click();
    expect(new URL(page.url()).searchParams.get("skin")).toBe("fluid");
    await page.goto(`${HOME}?skin=nonsense`);
    expect(await skin()).toBe("fluid");
    await page.context().close();
  }, SLOW);

  // admits: integration: a check that has never been seen to fail may never fire, and a cut word is only seen as client rects.
  test.concurrent("a word cut across two lines is found", async () => {
    const page = await open("desktop");
    await page.evaluate(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div role="radiogroup" aria-label="Narrow" style="width:40px"><span role="radio" aria-checked="true" style="display:block;overflow-wrap:anywhere">Sibylline</span></div>',
      );
    });
    expect(await page.evaluate(layoutDefects)).toContainEqual(expect.stringContaining('a word is broken across lines: "Sibylline"'));
    await page.context().close();
  }, SLOW);

  // admits: integration: the clipboard is the browser's, and the label must follow what it did.
  test.concurrent("the copy button copies, and says so", async () => {
    const page = await open("desktop");
    const specimen = page.locator("[data-specimen=copy-button]");
    await specimen.getByRole("button").click();
    await specimen.getByRole("status").filter({ hasText: "Copied" }).waitFor();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("bunx shadcn add @sibylline/button");
    await page.context().close();
  }, SLOW);
});

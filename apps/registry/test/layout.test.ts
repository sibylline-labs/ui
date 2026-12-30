/**
 * The browser gate: every component on the showcase, in Chrome, against the built Worker, at three widths in all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 * `UI_SHOTS=<directory>` also writes a screenshot of each state, to look at.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { ITEMS } from "../src/registry.ts";
import { launch } from "./browser.ts";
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

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;

/** The largest radius any skin gives. */
const CORNERS = { maxRadius: 10 } as const;
const journeys = new WeakMap<Page, Watched>();

async function open(screen: Screen, path = ""): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...SCREENS[screen], reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  journeys.set(page, await watch(page, { ...CORNERS, ...(SHOTS ? { frames: join(SHOTS, `journey-${crypto.randomUUID().slice(0, 8)}`) } : {}) }));
  await page.goto(HOME + path, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return page;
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

/** The page in every skin, left in the one it came in. A skin with nothing wrong is left out, so `{}` is a pass. */
async function audit(page: Page, state: string): Promise<Found> {
  const found: Found = {};
  const worn = await page.evaluate(() => document.documentElement.dataset["skin"] as SkinName);
  for (const skin of SKIN_NAMES) {
    await wear(page, skin);
    const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
    if (defects.length > 0) found[skin] = defects;
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      const width = page.viewportSize()?.width;
      await page.screenshot({ path: join(SHOTS, `${state}-${width}-${skin}.png`), fullPage: state === "page" });
    }
  }
  await wear(page, worn);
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
      await close(page);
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
      await close(page);
    }, SLOW);
  }

  // admits: integration: the page and the registry are built apart, and a component nobody shows is one the gate never sees.
  test.concurrent("every component in the registry is on the page", async () => {
    const page = await open("desktop");
    const shown = await page.locator("[data-specimen]").evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset["specimen"]));
    expect(shown.toSorted()).toEqual(ITEMS.filter(({ type }) => type === "registry:ui").map(({ name }) => name).toSorted());
    await close(page);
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
    await bare.goto(`${HOME}?skin=gbr`);
    expect(await bare.evaluate(() => document.documentElement.dataset["skin"])).toBe("gbr");
    expect(await skin()).toBe("govuk");
    expect(await bare.evaluate(() => localStorage.getItem("sibylline-ui:skin"))).toBe("gbr");
    await page.getByRole("radiogroup", { name: "Skin of this page" }).getByRole("radio", { name: "Fluid" }).click();
    expect(new URL(page.url()).searchParams.get("skin")).toBe("fluid");
    await page.goto(`${HOME}?skin=nonsense`);
    expect(await skin()).toBe("fluid");
    await close(page);
  }, SLOW);

  // admits: integration: the clipboard is the browser's, and the label must follow what it did.
  test.concurrent("the copy button copies, and says so", async () => {
    const page = await open("desktop");
    const specimen = page.locator("[data-specimen=copy-button]");
    await specimen.getByRole("button").click();
    await specimen.getByRole("status").filter({ hasText: "Copied" }).waitFor();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("bunx shadcn add @sibylline/button");
    await close(page);
  }, SLOW);
});

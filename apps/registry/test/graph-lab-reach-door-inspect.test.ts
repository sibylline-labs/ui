/**
 * Disjoint browser regression suite for GraphLab Reach lens focus retention across door inspection:
 * verifies picking a service in unrooted Reach (`checkout-api`) and clicking reaching doors
 * (`edge-gateway/public`, `webhook-ingest/billing-hook`) opens each door in the Inspector while
 * keeping `Which external doors reach checkout-api?`, its reaching door list, active pinned row,
 * and `FocusBanner` intact; verifies Inspector close (`X`), seam inspection, non-door switching,
 * pre-selected Overview -> Reach transitions, `Escape` reset to `Pick a service` with zero ghost
 * pin, laptop (`1024x768`) and phone (`375x812`) touch flows, and `watch` / `checkPage` /
 * `axe-core` WCAG 2.2 AA across all four skins.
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

const EXPECTED_CHECKOUT_REACH_DOORS = [
  "edge-gateway/public",
  "webhook-ingest/billing-hook",
  "webhook-ingest/webhook-events",
  "auth-broker/jwks",
] as const;

type ViewportSpec = typeof DESKTOP | typeof LAPTOP | typeof PHONE;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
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

async function open(viewport: ViewportSpec, track = true): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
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

async function readAskState(ask: Locator) {
  return ask.evaluate((aside) => {
    const question = aside.querySelector<HTMLElement>("button[aria-expanded] span.text-ui")?.textContent?.trim() ?? "";
    const headings = [...aside.querySelectorAll<HTMLElement>("h3")].map((h) => h.textContent?.trim() ?? "");
    const rows = [...aside.querySelectorAll<HTMLElement>("[data-slot=ask-row]")].map((row) => ({
      id: row.dataset["rowId"] ?? "",
      title: row.querySelector<HTMLElement>("[data-slot=ask-title]")?.textContent?.trim() ?? "",
      pinned: row.className.includes("ring-1"),
    }));
    return { question, headings, rows };
  });
}

async function readFocusBanner(page: Page) {
  return page.evaluate(() => {
    const banner = document.querySelector<HTMLElement>("[data-slot=focus-banner]");
    if (!banner) return null;
    return {
      state: banner.getAttribute("data-state"),
      label: banner.querySelector<HTMLElement>("span.truncate")?.textContent?.trim() ?? "",
      detail: banner.querySelector<HTMLElement>("[data-slot=focus-banner-detail]")?.textContent?.trim() ?? null,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab Reach lens door inspection focus retention in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live Chromium React state sync across Reach AskPanel, Inspector, SeamInspectorView, FocusBanner, Escape reset, and 4-skin watch/checkPage/axeDefects exists only in a real browser.
  test("desktop Reach lens preserves service door list across door stepping, Inspector close, seam inspection, and Overview-to-Reach entry across all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    // 1. Open Reach unrooted -> Pick a service -> pick checkout-api.
    await chooseLens(ask, /Reach/, false);
    const initial = await readAskState(ask);
    expect(initial.question).toBe("Which external doors reach a service?");
    expect(initial.headings).toEqual(["Pick a service"]);

    await ask.getByRole("button", { name: /^checkout-api\b/ }).first().click();
    await inspector.waitFor({ state: "visible" });
    await settle(page);

    const afterPick = await readAskState(ask);
    expect(afterPick.question).toBe("Which external doors reach checkout-api?");
    expect(afterPick.headings).toEqual(["External · 4 doors"]);
    expect(afterPick.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      ...EXPECTED_CHECKOUT_REACH_DOORS,
    ]);
    expect(await inspector.getByRole("heading", { level: 2, name: "checkout-api" }).isVisible()).toBe(true);
    expect(await readFocusBanner(page)).toBeNull();

    // 2. Click edge-gateway/public -> Inspector opens door while AskPanel keeps checkout-api doors and pins FocusBanner.
    await ask.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(page);

    const afterFirstDoor = await readAskState(ask);
    expect(afterFirstDoor.question).toBe("Which external doors reach checkout-api?");
    expect(afterFirstDoor.headings).toEqual(["External · 4 doors"]);
    expect(afterFirstDoor.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      ...EXPECTED_CHECKOUT_REACH_DOORS,
    ]);
    expect(afterFirstDoor.rows.find((r) => r.title === "edge-gateway/public")?.pinned).toBe(true);
    expect(await readFocusBanner(page)).toEqual({
      state: "pinned",
      label: "edge-gateway/public",
      detail: "2 lit",
    });

    // Verify all 4 skins (light + dark; govuk light-only) pass checkPage and axeDefects in this active Reach + Inspector state.
    for (const skin of SKIN_NAMES) {
      const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
      for (const theme of themes) {
        await wear(page, skin, theme);
        expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
        expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
      }
    }
    await wear(page, "sibylline", "light");

    // 3. Step directly to webhook-ingest/billing-hook without re-picking checkout-api.
    await ask.getByRole("button", { name: /^webhook-ingest\/billing-hook\b/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "billing-hook" }).waitFor({ state: "visible" });
    await settle(page);

    const afterSecondDoor = await readAskState(ask);
    expect(afterSecondDoor.question).toBe("Which external doors reach checkout-api?");
    expect(afterSecondDoor.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      ...EXPECTED_CHECKOUT_REACH_DOORS,
    ]);
    expect(afterSecondDoor.rows.find((r) => r.title === "webhook-ingest/billing-hook")?.pinned).toBe(true);
    expect(afterSecondDoor.rows.find((r) => r.title === "edge-gateway/public")?.pinned).toBe(false);
    expect(await readFocusBanner(page)).toEqual({
      state: "pinned",
      label: "webhook-ingest/billing-hook",
      detail: "4 lit",
    });

    // 4. Closing Inspector via X keeps checkout-api Reach doors and pinned FocusBanner intact.
    await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    const afterClose = await readAskState(ask);
    expect(afterClose.question).toBe("Which external doors reach checkout-api?");
    expect(afterClose.headings).toEqual(["External · 4 doors"]);
    expect(await readFocusBanner(page)).toEqual({
      state: "pinned",
      label: "webhook-ingest/billing-hook",
      detail: "4 lit",
    });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    // 5. Inspecting a seam from edge-gateway/public keeps checkout-api Reach list while clearing stale door pin;
    //    clicking a non-door endpoint chip switches Reach focus to that service.
    await ask.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(page);
    await inspector.locator("button[title='Inspect this seam']").filter({ hasText: "edge-gateway" }).first().click();
    await inspector.getByRole("button", { name: /^Copy seam id: / }).waitFor({ state: "visible" });
    await settle(page);

    const afterSeam = await readAskState(ask);
    expect(afterSeam.question).toBe("Which external doors reach checkout-api?");
    expect(afterSeam.headings).toEqual(["External · 4 doors"]);
    expect(await readFocusBanner(page)).toBeNull();

    // Switch to edge-gateway (non-door endpoint chip in SeamInspectorView).
    await inspector.getByRole("button", { name: "edge-gateway", exact: true }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "edge-gateway" }).waitFor({ state: "visible" });
    await settle(page);
    const afterServiceSwitch = await readAskState(ask);
    expect(afterServiceSwitch.question).toBe("Which external doors reach edge-gateway?");
    expect(afterServiceSwitch.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      "edge-gateway/public",
    ]);

    // 6. Pressing Escape resets unrooted Reach cleanly back to Pick a service with zero ghost pin.
    await page.mouse.move(640, 420);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await inspector.waitFor({ state: "hidden" });
    await settle(page);

    const afterEscape = await readAskState(ask);
    expect(afterEscape.question).toBe("Which external doors reach a service?");
    expect(afterEscape.headings).toEqual(["Pick a service"]);
    expect(afterEscape.rows.some((r) => r.pinned)).toBe(false);
    expect(await readFocusBanner(page)).toBeNull();

    // 7. Pre-selected service from Overview -> switch to Reach -> click door preserves service focus.
    await ask.getByRole("button", { name: "Overview", exact: true }).click();
    await settle(page);
    await ask.getByRole("button", { name: /^checkout-api\b/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "checkout-api" }).waitFor({ state: "visible" });
    await settle(page);

    await chooseLens(ask, /Reach/, false);
    expect((await readAskState(ask)).question).toBe("Which external doors reach checkout-api?");
    await ask.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(page);

    const afterOverviewEntry = await readAskState(ask);
    expect(afterOverviewEntry.question).toBe("Which external doors reach checkout-api?");
    expect(afterOverviewEntry.headings).toEqual(["External · 4 doors"]);
    expect(afterOverviewEntry.rows.find((r) => r.title === "edge-gateway/public")?.pinned).toBe(true);
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);
  }, SLOW);

  // admits: integration: responsive lg:max-xl panel swap, mobile touch Ask overlay lifecycle, Inspector close Reach retention, and watch/checkPage/axeDefects exist only in a real browser.
  test("laptop 1024x768 and phone 375x812 preserve Reach service doors after closing Inspector and allow stepping across doors without ghost pins", async () => {
    // 1. Laptop 1024x768 (AskPanel hides while Inspector is open under lg:max-xl).
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });

    await chooseLens(laptopAsk, /Reach/, false);
    await laptopAsk.getByRole("button", { name: /^checkout-api\b/ }).first().click();
    await laptopInspector.getByRole("heading", { level: 2, name: "checkout-api" }).waitFor({ state: "visible" });
    await settle(laptop);

    await laptopInspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await laptopAsk.waitFor({ state: "visible" });
    await settle(laptop);

    const laptopAfterPickClose = await readAskState(laptopAsk);
    expect(laptopAfterPickClose.question).toBe("Which external doors reach checkout-api?");
    expect(laptopAfterPickClose.headings).toEqual(["External · 4 doors"]);
    expect(laptopAfterPickClose.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      ...EXPECTED_CHECKOUT_REACH_DOORS,
    ]);
    expect(await readFocusBanner(laptop)).toBeNull();

    await laptopAsk.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().click();
    await laptopInspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(laptop);

    await laptopInspector.getByRole("button", { name: "Close the inspector (Esc)" }).click();
    await laptopInspector.waitFor({ state: "hidden" });
    await laptopAsk.waitFor({ state: "visible" });
    await settle(laptop);

    const laptopAfterDoorClose = await readAskState(laptopAsk);
    expect(laptopAfterDoorClose.question).toBe("Which external doors reach checkout-api?");
    expect(laptopAfterDoorClose.rows.find((r) => r.title === "edge-gateway/public")?.pinned).toBe(true);
    expect(await readFocusBanner(laptop)).toEqual({
      state: "pinned",
      label: "edge-gateway/public",
      detail: "2 lit",
    });
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);
    await close(laptop);

    // 2. Phone 375x812 touch flow.
    const phone = await open(PHONE, true);
    const phoneAsk = phone.getByRole("complementary", { name: "Ask the graph" });
    const phoneInspector = phone.getByRole("complementary", { name: "Inspector" });

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await phoneAsk.waitFor({ state: "visible" });
    await settle(phone);

    await chooseLens(phoneAsk, /Reach/, true);
    await phoneAsk.getByRole("button", { name: /^checkout-api\b/ }).first().tap();
    await phoneInspector.getByRole("heading", { level: 2, name: "checkout-api" }).waitFor({ state: "visible" });
    await settle(phone);

    await phoneInspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await phoneInspector.waitFor({ state: "hidden" });
    await settle(phone);

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await phoneAsk.waitFor({ state: "visible" });
    await settle(phone);

    const phoneAfterPickClose = await readAskState(phoneAsk);
    expect(phoneAfterPickClose.question).toBe("Which external doors reach checkout-api?");
    expect(phoneAfterPickClose.headings).toEqual(["External · 4 doors"]);
    expect(phoneAfterPickClose.rows.filter((r) => r.id.startsWith("reach:srn:")).map((r) => r.title)).toEqual([
      ...EXPECTED_CHECKOUT_REACH_DOORS,
    ]);

    await phoneAsk.getByRole("button", { name: /^edge-gateway\/public\b/ }).first().tap();
    await phoneInspector.getByRole("heading", { level: 2, name: "edge-gateway/public" }).waitFor({ state: "visible" });
    await settle(phone);

    await phoneInspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
    await phoneInspector.waitFor({ state: "hidden" });
    await settle(phone);

    await phone.getByRole("button", { name: /^Ask$/ }).tap();
    await phoneAsk.waitFor({ state: "visible" });
    await settle(phone);

    const phoneAfterDoorClose = await readAskState(phoneAsk);
    expect(phoneAfterDoorClose.question).toBe("Which external doors reach checkout-api?");
    expect(phoneAfterDoorClose.rows.find((r) => r.title === "edge-gateway/public")?.pinned).toBe(true);
    expect(await checkPage(phone, CORNERS)).toEqual([]);
    expect(await axeDefects(phone)).toEqual([]);

    await close(phone);
  }, SLOW);
});

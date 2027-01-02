/**
 * Disjoint browser regression suite for GraphLab Custody & Node Inspector blast-radius count alignment:
 * verifies every secret row's Custody figure (`N in blast`), Node Inspector `Forward reach` chip count,
 * and `Frame blast radius (N)` button label + tooltip agree across secret and resource anchor nodes,
 * fit cleanly inside desktop (`1280x840`), laptop (`1024x768`), and phone (`375x812`) viewports, and
 * pass `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all four skins.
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

const EXPECTED_SECRETS = [
  {
    name: "JWT_SIGNING_PRIVATE_KEY",
    count: 7,
    forwardReach: "Forward reach · 5 services · 2 doors",
  },
  {
    name: "LEDGER_SIGNING_KEY",
    count: 2,
    forwardReach: "Forward reach · 1 service · 1 door",
  },
  {
    name: "WEBHOOK_HMAC_KEY",
    count: 8,
    forwardReach: "Forward reach · 6 services · 2 doors",
  },
] as const;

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

async function open(viewport: typeof DESKTOP | typeof LAPTOP | typeof PHONE, track = true): Promise<Page> {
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

async function readCustodyFigures(ask: Locator): Promise<ReadonlyMap<string, string>> {
  const entries = await ask.evaluate((aside) =>
    [...aside.querySelectorAll<HTMLElement>("[data-slot=ask-row]")].map((row) => [
      row.querySelector<HTMLElement>("[data-slot=ask-title]")?.textContent?.trim() ?? "",
      row.querySelector<HTMLElement>("[data-slot=ask-figure]")?.textContent?.trim() ?? "",
    ] as const),
  );
  return new Map(entries);
}

async function readInspectorBlast(inspector: Locator) {
  return inspector.evaluate((aside) => {
    const insRect = aside.getBoundingClientRect();
    const forwardReach =
      [...aside.querySelectorAll<HTMLElement>("div.font-mono")]
        .map((el) => el.textContent?.trim() ?? "")
        .find((text) => text.startsWith("Forward reach")) ?? null;
    const button = [...aside.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("Frame blast radius"),
    );
    const reachContainer = button?.parentElement ?? null;
    const chipCount = reachContainer
      ? [...reachContainer.querySelectorAll("button")].filter((btn) => btn !== button).length
      : 0;
    const btnRect = button?.getBoundingClientRect();
    const insideInspector = Boolean(
      btnRect && btnRect.left >= insRect.left - 0.5 && btnRect.right <= insRect.right + 0.5,
    );
    return {
      heading: aside.querySelector("h2")?.textContent?.trim() ?? null,
      forwardReach,
      chipCount,
      buttonLabel: button?.textContent?.replace(/\s+/g, " ").trim() ?? null,
      buttonTitle: button?.getAttribute("title") ?? null,
      insideInspector,
    };
  });
}

describe.skipIf(browser === undefined)("GraphLab blast-radius count alignment in Chrome", () => {
  beforeAll(async () => {
    server = await serve();
  }, SLOW);

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  }, SLOW);

  // admits: integration: live DOM rendering of Custody Ask rows, Node Inspector AnchorBlastSection button label/title/framing click, watch/checkPage geometry, and axe-core WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("desktop and laptop Custody rows, Inspector Forward reach chips, and Frame blast radius buttons agree across secrets, resources, and all skins", async () => {
    const page = await open(DESKTOP, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await ask.getByRole("button", { name: "Custody", exact: true }).click();
    await settle(page);

    const figures = await readCustodyFigures(ask);
    for (const secret of EXPECTED_SECRETS) {
      expect(figures.get(secret.name)).toBe(`${secret.count} in blast`);
    }

    for (const secret of EXPECTED_SECRETS) {
      await ask.getByRole("button", { name: new RegExp(`^${secret.name}\\b`) }).first().click();
      await inspector.getByRole("heading", { level: 2, name: secret.name }).waitFor({ state: "visible" });
      await settle(page);

      const snapshot = await readInspectorBlast(inspector);
      expect(snapshot).toEqual({
        heading: secret.name,
        forwardReach: secret.forwardReach,
        chipCount: secret.count,
        buttonLabel: `Frame blast radius (${secret.count})`,
        buttonTitle: `Frame this secret and its ${secret.count} impacted nodes on the canvas`,
        insideInspector: true,
      });

      const frameButton = inspector.getByRole("button", { name: `Frame blast radius (${secret.count})`, exact: true });
      await frameButton.click();
      await settle(page);

      if (secret.name === "JWT_SIGNING_PRIVATE_KEY") {
        for (const skin of SKIN_NAMES) {
          const themes: readonly ("light" | "dark")[] = skin === "govuk" ? ["light"] : ["light", "dark"];
          for (const theme of themes) {
            await wear(page, skin, theme);
            expect({ skin, theme, defects: await checkPage(page, CORNERS) }).toEqual({ skin, theme, defects: [] });
            expect({ skin, theme, axe: await axeDefects(page) }).toEqual({ skin, theme, axe: [] });
          }
        }
        await wear(page, "sibylline", "light");
      } else {
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);
      }
    }

    // Navigate from WEBHOOK_HMAC_KEY -> custodian webhook-ingest -> Out seam queue/events -> queue/events (kind="res").
    await inspector.getByRole("button", { name: "webhook-ingest", exact: true }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "webhook-ingest" }).waitFor({ state: "visible" });
    await inspector.getByRole("button", { name: /queue\/events/ }).first().click();
    await settle(page);
    await inspector.getByRole("button", { name: "queue/events", exact: true }).first().click();
    await inspector.getByRole("heading", { level: 2, name: "queue/events" }).waitFor({ state: "visible" });
    await settle(page);

    expect(await readInspectorBlast(inspector)).toEqual({
      heading: "queue/events",
      forwardReach: "Forward reach · 6 services · 2 doors",
      chipCount: 8,
      buttonLabel: "Frame blast radius (8)",
      buttonTitle: "Frame this resource and its 8 impacted nodes on the canvas",
      insideInspector: true,
    });
    expect(await checkPage(page, CORNERS)).toEqual([]);
    expect(await axeDefects(page)).toEqual([]);

    await close(page);

    // Laptop 1024x768 check: Custody and Inspector counts align cleanly without horizontal overflow.
    const laptop = await open(LAPTOP, true);
    const laptopAsk = laptop.getByRole("complementary", { name: "Ask the graph" });
    const laptopInspector = laptop.getByRole("complementary", { name: "Inspector" });

    await laptopAsk.getByRole("button", { name: "Custody", exact: true }).click();
    await settle(laptop);
    expect((await readCustodyFigures(laptopAsk)).get("JWT_SIGNING_PRIVATE_KEY")).toBe("7 in blast");

    await laptopAsk.getByRole("button", { name: /^JWT_SIGNING_PRIVATE_KEY\b/ }).first().click();
    await laptopInspector.getByRole("heading", { level: 2, name: "JWT_SIGNING_PRIVATE_KEY" }).waitFor({ state: "visible" });
    await settle(laptop);
    expect(await readInspectorBlast(laptopInspector)).toEqual({
      heading: "JWT_SIGNING_PRIVATE_KEY",
      forwardReach: "Forward reach · 5 services · 2 doors",
      chipCount: 7,
      buttonLabel: "Frame blast radius (7)",
      buttonTitle: "Frame this secret and its 7 impacted nodes on the canvas",
      insideInspector: true,
    });
    expect(await checkPage(laptop, CORNERS)).toEqual([]);
    expect(await axeDefects(laptop)).toEqual([]);

    await close(laptop);
  }, SLOW);

  // admits: integration: mobile touch Ask drawer interaction, 375px viewport containment of AnchorBlastSection button, and watch/checkPage/axeDefects exist only in a mobile browser.
  test("mobile Custody rows and Node Inspector Frame blast radius button agree and fit cleanly inside 375px viewport", async () => {
    const page = await open(PHONE, true);
    const ask = page.getByRole("complementary", { name: "Ask the graph" });
    const inspector = page.getByRole("complementary", { name: "Inspector" });

    await page.getByRole("button", { name: /^Ask$/ }).tap();
    await ask.waitFor({ state: "visible" });
    await settle(page);

    await ask.getByRole("button", { name: "Custody", exact: true }).tap();
    await settle(page);

    const figures = await readCustodyFigures(ask);
    for (const secret of EXPECTED_SECRETS) {
      expect(figures.get(secret.name)).toBe(`${secret.count} in blast`);
    }

    for (const [idx, secret] of EXPECTED_SECRETS.slice(0, 2).entries()) {
      if (idx > 0) {
        await page.getByRole("button", { name: /^Ask$/ }).tap();
        await ask.waitFor({ state: "visible" });
        await settle(page);
      }
      await ask.getByRole("button", { name: new RegExp(`^${secret.name}\\b`) }).first().tap();
      await inspector.getByRole("heading", { level: 2, name: secret.name }).waitFor({ state: "visible" });
      await settle(page);

      expect(await readInspectorBlast(inspector)).toEqual({
        heading: secret.name,
        forwardReach: secret.forwardReach,
        chipCount: secret.count,
        buttonLabel: `Frame blast radius (${secret.count})`,
        buttonTitle: `Frame this secret and its ${secret.count} impacted nodes on the canvas`,
        insideInspector: true,
      });
      expect(await checkPage(page, CORNERS)).toEqual([]);
      expect(await axeDefects(page)).toEqual([]);

      await inspector.getByRole("button", { name: "Close the inspector (Esc)" }).tap();
      await inspector.waitFor({ state: "hidden" });
      await settle(page);
    }

    await close(page);
  }, SLOW);
});

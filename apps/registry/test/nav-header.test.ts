/**
 * Browser regression suite for `NavHeader`: optional `renderLink` router slot (TanStack Router `<Link>` and plain `<a>` fallback),
 * `quiet` secondary-link styling (`text-ink-3` + `font-normal` on desktop, `text-ink-3` in mobile `Sheet`), `:hover` and
 * `aria-current="page"` overrides, mobile `Sheet` dismissal via `renderLink`'s `onClick`, two-row `lg`–`xl` layout at 1024px,
 * and zero checkPage/watch/axe WCAG 2.2 AA violations across all four skins.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const LAPTOP = { viewport: { width: 1024, height: 768 } } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

type Viewport = typeof PHONE | typeof LAPTOP | typeof DESKTOP;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let fixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function openFixture(viewport: Viewport, query: string, track = false): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  const base = home();
  await page.route(
    (url) => url.pathname === "/__nav-header-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__nav-header-fixture",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>NavHeader fixture</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__nav-header-fixture.js"></script></body></html>`,
      }),
  );
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(`${base}__nav-header-fixture?${query}`, { waitUntil: "networkidle" });
  await page.locator("header nav").waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return page;
}

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

/* oxlint-disable unicorn/consistent-function-scoping */
const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const places = () => JSON.stringify([...document.querySelectorAll("[role=dialog]")].map((el) => el.getBoundingClientRect()));
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let [last, still] = ["", 0];
    for (let frames = 0; frames < 240 && still < 5; frames += 1) {
      await frame();
      const now = places();
      still =
        now === last &&
        document
          .getAnimations()
          .every(
            ({ playState, effect, timeline }) =>
              playState !== "running" || timeline !== document.timeline || effect?.getTiming().iterations === Number.POSITIVE_INFINITY,
          )
          ? still + 1
          : 0;
      last = now;
    }
  });
/* oxlint-enable unicorn/consistent-function-scoping */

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

type Found = Partial<Record<SkinName, string[]>>;

async function auditAllSkins(page: Page): Promise<Found> {
  const found: Found = {};
  const worn = (await page.evaluate(() => document.documentElement.dataset["skin"] as SkinName | undefined)) ?? SKIN_NAMES[0];
  for (const skin of SKIN_NAMES) {
    await wear(page, skin);
    const defects = [...(await checkPage(page, CORNERS)), ...(await axeDefects(page))];
    if (defects.length > 0) found[skin] = defects;
  }
  await wear(page, worn);
  return found;
}

/** Resolves a CSS custom property on `el` through Chrome's own computed style engine so rgb/rgba formats match exactly. */
const linkStyle = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`missing element for ${sel}`);
    const probe = document.createElement("span");
    probe.style.display = "none";
    el.append(probe);
    const resolveColor = (token: string): string => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    const style = getComputedStyle(el);
    const result = {
      color: style.color,
      fontWeight: style.fontWeight,
      borderBottomColor: style.borderBottomColor,
      borderLeftColor: style.borderLeftColor,
      ariaCurrent: el.getAttribute("aria-current"),
      routerAttr: el.dataset["routerLink"] ?? null,
      ink: resolveColor("--color-ink"),
      ink2: resolveColor("--color-ink-2"),
      ink3: resolveColor("--color-ink-3"),
      accent: resolveColor("--color-accent"),
    };
    probe.remove();
    return result;
  }, selector);

describe.skipIf(browser === undefined)("NavHeader renderLink and quiet in Chrome", () => {
  beforeAll(async () => {
    const entry = join(import.meta.dir, "nav-header-fixture.tsx");
    const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle nav-header-fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: Tailwind v4 cascade (.type-ui vs font-normal vs aria-[current=page]:font-semibold, text-ink-3 vs hover:text-ink), client-side TanStack Router navigation without reload, two-row 1024px layout, and painted WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("renderLink integrates TanStack Router Link, styles quiet links with ink-3/400 and restores ink/hover/current across all four skins at desktop and laptop widths", async () => {
    const page = await openFixture(DESKTOP, "mode=tanstack&current=/");
    await page.evaluate(() => {
      document.documentElement.dataset["navMarker"] = "same-document";
    });

    // Primary link is current (`/`), quiet link is idle (`/graph-lab`); both come from TanStack Router `<Link>`.
    const overview = page.locator("header nav a", { hasText: "Overview" });
    const architecture = page.locator("header nav a", { hasText: "Architecture" });
    expect(await overview.getAttribute("data-router-link")).toBe("tanstack");
    expect(await architecture.getAttribute("data-router-link")).toBe("tanstack");

    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      await page.mouse.move(0, 0);
      await settle(page);

      const quietIdle = await linkStyle(page, 'header nav a[href="/graph-lab"]');
      expect(quietIdle.ariaCurrent).toBeNull();
      expect(quietIdle.color).toBe(quietIdle.ink3);
      expect(quietIdle.color).not.toBe(quietIdle.ink2);
      expect(quietIdle.fontWeight).toBe("400");

      const primaryCurrent = await linkStyle(page, 'header nav a[href="/"]');
      expect(primaryCurrent.ariaCurrent).toBe("page");
      expect(primaryCurrent.color).toBe(primaryCurrent.ink);
      expect(primaryCurrent.fontWeight).toBe("600");
      expect(primaryCurrent.borderBottomColor).toBe(primaryCurrent.accent);

      // Hovering a quiet link raises its foreground to full ink while keeping weight 400.
      await architecture.hover();
      await settle(page);
      const quietHovered = await linkStyle(page, 'header nav a[href="/graph-lab"]');
      expect(quietHovered.color).toBe(quietHovered.ink);
      expect(quietHovered.fontWeight).toBe("400");
      expect(await axeDefects(page)).toEqual([]);
    }

    // Clicking the TanStack Router link navigates client-side without full page reload and makes the quiet link active.
    await architecture.click();
    await page.locator('[data-route="/graph-lab"]').waitFor({ state: "visible" });
    expect(await page.evaluate(() => document.documentElement.dataset["navMarker"])).toBe("same-document");

    for (const skin of SKIN_NAMES) {
      await wear(page, skin);
      await page.mouse.move(0, 0);
      await settle(page);

      const quietActive = await linkStyle(page, 'header nav a[href="/graph-lab"]');
      expect(quietActive.ariaCurrent).toBe("page");
      expect(quietActive.color).toBe(quietActive.ink);
      expect(quietActive.fontWeight).toBe("600");
      expect(quietActive.borderBottomColor).toBe(quietActive.accent);

      const primaryIdle = await linkStyle(page, 'header nav a[href="/"]');
      expect(primaryIdle.ariaCurrent).toBeNull();
      expect(primaryIdle.color).toBe(primaryIdle.ink2);
      expect(primaryIdle.fontWeight).toBe("500");
    }
    expect(await auditAllSkins(page)).toEqual({});
    await close(page);

    // At 1024px (`lg` to `xl`) six links (3 primary + 3 quiet) + preferences keep the two-row layout with zero overflow or contrast issues.
    const laptop = await openFixture(LAPTOP, "mode=custom&current=%23departures", true);
    const navRect = await laptop.locator("header nav").boundingBox();
    const brandRect = await laptop.locator("header p").boundingBox();
    expect(navRect).not.toBeNull();
    expect(brandRect).not.toBeNull();
    expect((navRect?.y ?? 0) >= (brandRect?.y ?? 0) + (brandRect?.height ?? 0) - 1).toBe(true);
    expect(await laptop.locator('header nav a[data-router-link="custom"]').count()).toBe(6);

    const laptopQuiet = await linkStyle(laptop, 'header nav a[href="#proofs"]');
    const laptopNormal = await linkStyle(laptop, 'header nav a[href="#fares"]');
    expect(laptopQuiet.color).toBe(laptopQuiet.ink3);
    expect(laptopQuiet.fontWeight).toBe("400");
    expect(laptopNormal.color).toBe(laptopNormal.ink2);
    expect(laptopNormal.fontWeight).toBe("500");
    expect(await auditAllSkins(laptop)).toEqual({});
    await close(laptop);
  }, SLOW);

  // admits: integration: omitting renderLink renders plain <a> links in desktop and mobile Sheet, while custom renderLink receives onClick to dismiss the mobile Sheet on tap and preserves quiet/active styling and watch/axe cleanliness across all 4 skins.
  test("mobile Sheet passes onClick through renderLink to close on navigation, styles quiet and active items, and preserves default plain anchor fallback across all four skins", async () => {
    const phone = await openFixture(PHONE, "mode=tanstack&current=/", true);
    const menuButton = phone.getByRole("button", { name: "Menu", exact: true });
    await menuButton.tap();
    const sheet = phone.getByRole("dialog", { name: "Menu" });
    await sheet.waitFor({ state: "visible" });
    await settle(phone);

    expect(await sheet.locator('a[data-router-link="tanstack"]').count()).toBe(2);
    for (const skin of SKIN_NAMES) {
      await wear(phone, skin);
      const quietInSheet = await linkStyle(phone, '[role="dialog"] a[href="/graph-lab"]');
      expect(quietInSheet.ariaCurrent).toBeNull();
      expect(quietInSheet.color).toBe(quietInSheet.ink3);
      expect(quietInSheet.fontWeight).toBe("400");
    }
    await wear(phone, SKIN_NAMES[0]);
    expect(await auditAllSkins(phone)).toEqual({});

    // Tapping a renderLink item inside the mobile Sheet navigates client-side AND triggers onClick to close the Sheet.
    await sheet.getByRole("link", { name: "Architecture" }).tap();
    await sheet.waitFor({ state: "hidden" });
    await phone.locator('[data-route="/graph-lab"]').waitFor({ state: "visible" });

    // Re-opening the Sheet confirms the now-current quiet link switches to full ink, weight 600, and left accent border.
    await menuButton.tap();
    await sheet.waitFor({ state: "visible" });
    await settle(phone);
    for (const skin of SKIN_NAMES) {
      await wear(phone, skin);
      const quietCurrentInSheet = await linkStyle(phone, '[role="dialog"] a[href="/graph-lab"]');
      expect(quietCurrentInSheet.ariaCurrent).toBe("page");
      expect(quietCurrentInSheet.color).toBe(quietCurrentInSheet.ink);
      expect(quietCurrentInSheet.fontWeight).toBe("600");
      expect(quietCurrentInSheet.borderLeftColor).toBe(quietCurrentInSheet.accent);
    }
    await wear(phone, SKIN_NAMES[0]);
    expect(await auditAllSkins(phone)).toEqual({});
    await phone.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    await close(phone);

    // Default fallback (renderLink omitted): renders plain <a> elements with no custom router marker, quiet styling intact, and mobile Sheet dismissal intact.
    const fallbackDesktop = await openFixture(DESKTOP, "mode=default&current=%23departures");
    expect(await fallbackDesktop.locator("header nav a").count()).toBe(6);
    expect(await fallbackDesktop.locator("header nav a[data-router-link]").count()).toBe(0);
    const fallbackQuiet = await linkStyle(fallbackDesktop, 'header nav a[href="#docs"]');
    expect(fallbackQuiet.color).toBe(fallbackQuiet.ink3);
    expect(fallbackQuiet.fontWeight).toBe("400");
    expect(await auditAllSkins(fallbackDesktop)).toEqual({});
    await close(fallbackDesktop);

    const fallbackPhone = await openFixture(PHONE, "mode=default&current=%23departures", true);
    await fallbackPhone.getByRole("button", { name: "Menu", exact: true }).tap();
    const fallbackSheet = fallbackPhone.getByRole("dialog", { name: "Menu" });
    await fallbackSheet.waitFor({ state: "visible" });
    await settle(fallbackPhone);
    expect(await fallbackSheet.locator("a").count()).toBe(6);
    expect(await fallbackSheet.locator("a[data-router-link]").count()).toBe(0);
    await fallbackSheet.getByRole("link", { name: "Docs" }).tap();
    await fallbackSheet.waitFor({ state: "hidden" });
    await close(fallbackPhone);
  }, SLOW);
});

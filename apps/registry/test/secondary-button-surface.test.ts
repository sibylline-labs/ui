/**
 * Browser regression suite for secondary `Button` (`bg-action-2`, `border-action-line`) surface separation and
 * WCAG 2.2 AA label contrast across `bg-ground`, `bg-panel`, `bg-raised`, and `bg-sunken` in all four skins
 * (`sibylline`, `fluid`, `gbr`, `govuk`), light and dark (`data-theme="dark"`) themes, and all five registers.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { AA, contrast, REGISTER_NAMES, SECONDARY_SURFACE, SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Locator, Page } from "playwright-core";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;
const THEMES = ["light", "dark"] as const;
type ThemeMode = (typeof THEMES)[number];

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let fixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

/* oxlint-disable unicorn/consistent-function-scoping */
const settle = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    let still = 0;
    for (let frames = 0; frames < 120 && still < 4; frames += 1) {
      await frame();
      still = document
        .getAnimations()
        .every(
          ({ playState, effect, timeline }) =>
            playState !== "running" || timeline !== document.timeline || effect?.getTiming().iterations === Number.POSITIVE_INFINITY,
        )
        ? still + 1
        : 0;
    }
  });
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

async function close(page: Page): Promise<void> {
  const watched = journeys.get(page);
  if (watched) expect(await watched.found()).toEqual([]);
  await page.context().close();
}

/** Converts a browser `rgb(r, g, b)` / `rgba(r, g, b, a)` string into the `rgb(r g b / a)` format `contrast()` parses. */
function toTokenRgb(cssColor: string): string {
  const comma = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(cssColor.trim());
  if (comma) {
    const [, r, g, b, a] = comma;
    return a === undefined || Number(a) === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
  }
  const space = /^rgba?\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(cssColor.trim());
  if (space) {
    const [, r, g, b, a] = space;
    return a === undefined || Number(a) === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
  }
  throw new Error(`unexpected computed CSS color: ${cssColor}`);
}

interface ButtonSurfaceReading {
  readonly backgroundColor: string;
  readonly borderTopColor: string;
  readonly borderTopWidthPx: number;
  readonly color: string;
  readonly surfaceBg: string;
}

/** Reads a button's painted background, border, text colour, and the nearest opaque ancestor surface colour. */
async function readButtonSurface(locator: Locator): Promise<ButtonSurfaceReading> {
  return locator.evaluate((el) => {
    let surfaceBg = getComputedStyle(document.body).backgroundColor;
    for (let at: Element | null = el.parentElement; at; at = at.parentElement) {
      const bg = getComputedStyle(at).backgroundColor;
      if (bg !== "transparent" && !/^rgba\([^)]*,\s*0\s*\)$/.test(bg)) {
        surfaceBg = bg;
        break;
      }
    }
    const cs = getComputedStyle(el);
    return {
      backgroundColor: cs.backgroundColor,
      borderTopColor: cs.borderTopColor,
      borderTopWidthPx: Number.parseFloat(cs.borderTopWidth),
      color: cs.color,
      surfaceBg,
    };
  });
}

function assertSecondaryButtonDistinct(reading: ButtonSurfaceReading, label: string): { readonly separation: number; readonly inkRatio: number } {
  const surface = toTokenRgb(reading.surfaceBg);
  const fill = toTokenRgb(reading.backgroundColor);
  const border = reading.borderTopWidthPx > 0 ? toTokenRgb(reading.borderTopColor) : "rgb(0 0 0 / 0)";
  const ink = toTokenRgb(reading.color);

  const fillRatio = contrast(fill, surface);
  const borderRatio = contrast(border, surface);
  const separation = Math.max(fillRatio, borderRatio);
  const inkRatio = contrast(ink, fill, surface);

  expect(
    separation,
    `${label}: secondary button surface/border separation (${separation.toFixed(2)}:1; fill=${fill}, border=${border}, surface=${surface}) >= ${SECONDARY_SURFACE}:1`,
  ).toBeGreaterThanOrEqual(SECONDARY_SURFACE);
  expect(
    inkRatio,
    `${label}: secondary button ink contrast (${inkRatio.toFixed(2)}:1; ink=${ink}, fill=${fill}, surface=${surface}) >= ${AA.text}:1`,
  ).toBeGreaterThanOrEqual(AA.text);

  return { separation, inkRatio };
}

const FIXTURE_SOURCE = `
import { createRoot } from "react-dom/client";
import { Button, Card, Field, FieldAction, FieldRow, Input } from "@sibylline-labs/ui";
import { REGISTER_NAMES } from "@sibylline-labs/ui/tokens";

const REGISTER_LABELS = {
  paper: "Paper register",
  bone: "Bone register",
  band: "Band register",
  night: "Night register",
  masthead: "Masthead register",
} as const;

function SurfaceMatrix() {
  return (
    <main className="mx-auto grid max-w-site gap-6 px-4 py-6 sm:px-6">
      <header className="grid gap-1">
        <h1 className="type-h2">Manage your booking</h1>
        <p className="type-lead text-ink-2">Confirm passenger reference and review available actions across surfaces.</p>
      </header>

      <div data-surface="ground" className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="primary">Continue</Button>
        <Button type="button" variant="secondary" data-probe="ground">Check status</Button>
      </div>

      <section data-surface="panel" className="grid gap-5 rounded-sheet border border-hairline-strong bg-panel p-5">
        <FieldRow className="sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Contact email" description="Where we send delay alerts.">
            <Input type="email" defaultValue="rider@example.com" />
          </Field>
          <Field label="Booking reference" description="Eight letters or numbers.">
            <Input defaultValue="7QX294LM" />
          </Field>
          <FieldAction>
            <Button type="button" variant="secondary" data-probe="panel-form">Find booking</Button>
          </FieldAction>
        </FieldRow>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" data-probe="panel-secondary">Go back</Button>
            <Button type="button" variant="secondary" disabled data-probe="panel-disabled">Print copy</Button>
          </div>
          <Button type="button" variant="primary">Save changes</Button>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Card tone="sunken" className="grid gap-3">
          <p className="type-h3">Sunken summary</p>
          <p className="type-ui text-ink-2">Receipt details stored on this device.</p>
          <div>
            <Button type="button" variant="secondary" data-probe="sunken">Download receipt</Button>
          </div>
        </Card>
        <Card tone="raised" className="grid gap-3">
          <p className="type-h3">Raised confirmation</p>
          <p className="type-ui text-ink-2">Confirm before updating the seat reservation.</p>
          <div>
            <Button type="button" variant="secondary" data-probe="raised">Keep booking</Button>
          </div>
        </Card>
      </div>

      <section aria-label="Registers" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {REGISTER_NAMES.map((reg) => (
          <article key={reg} className={\`reg-\${reg} grid content-start gap-3 rounded-sheet border border-hairline-strong p-4\`}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="type-h3">{REGISTER_LABELS[reg]}</h2>
              <code className="type-code text-ink-3">reg-{reg}</code>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="primary" size="sm">Confirm</Button>
              <Button type="button" variant="secondary" size="sm" data-probe={\`reg-\${reg}-ground\`}>On ground</Button>
            </div>
            <div className="rounded-md border border-hairline-strong bg-panel p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="type-ui text-ink-2">Panel card</span>
                <Button type="button" variant="secondary" size="sm" data-probe={\`reg-\${reg}-panel\`}>On panel</Button>
              </div>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<SurfaceMatrix />);
`;

async function mountFixture(
  viewport: typeof PHONE | typeof DESKTOP,
  {
    skin = SKIN_NAMES[0],
    theme = "light",
    track = false,
  }: {
    readonly skin?: SkinName;
    readonly theme?: ThemeMode;
    readonly track?: boolean;
  } = {},
): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.route(
    (url) => url.pathname === "/__secondary-button-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__secondary-button-fixture",
    (route) => {
      const parsed = new URL(route.request().url());
      const reqSkin = parsed.searchParams.get("skin") ?? SKIN_NAMES[0];
      const reqTheme = parsed.searchParams.get("theme");
      const themeAttr = reqTheme === "dark" ? ' data-theme="dark"' : "";
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${reqSkin}"${themeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Manage your booking</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__secondary-button-fixture.js"></script></body></html>`,
      });
    },
  );
  await page.goto(`${home()}__secondary-button-fixture?skin=${skin}&theme=${theme}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return page;
}

describe.skipIf(browser === undefined)("Secondary Button surface separation across skins and registers", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__secondary-button-fixture__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle secondary-button fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: CSS custom property cascade across [data-skin], [data-theme="dark"], .reg-*, alpha compositing in Chrome, watch frame capture, checkPage, and axe-core WCAG 2.2 AA exist only in a real browser.
  test("secondary Button separates cleanly from ground, panel, raised, and sunken surfaces across all four skins and registers", async () => {
    const probes = [
      "ground",
      "panel-form",
      "panel-secondary",
      "sunken",
      "raised",
      ...REGISTER_NAMES.flatMap((reg) => [`reg-${reg}-ground`, `reg-${reg}-panel`]),
    ] as const;

    for (const viewport of [DESKTOP, PHONE] as const) {
      const widthLabel = "hasTouch" in viewport ? "phone" : "desktop";
      const page = await mountFixture(viewport, { skin: SKIN_NAMES[0], theme: "light", track: true });

      for (const [skinIndex, skin] of SKIN_NAMES.entries()) {
        for (const [themeIndex, theme] of THEMES.entries()) {
          if (skinIndex > 0 || themeIndex > 0) {
            await page.goto(`${home()}__secondary-button-fixture?skin=${skin}&theme=${theme}`, { waitUntil: "networkidle" });
            await page.evaluate(() => document.fonts.ready);
            await settle(page);
          }

          for (const probe of probes) {
            const reading = await readButtonSurface(page.locator(`[data-probe="${probe}"]`));
            assertSecondaryButtonDistinct(reading, `${skin}/${theme}/${widthLabel}/${probe}`);

            if (skin === "govuk" && (probe === "panel-form" || probe === "reg-bone-panel" || probe === "reg-night-panel")) {
              // Explicitly confirm govuk secondary button on white panel is never white-on-white.
              expect(toTokenRgb(reading.backgroundColor), `${skin}/${theme}/${probe}: must not match white panel`).not.toBe(
                toTokenRgb(reading.surfaceBg),
              );
            }
          }

          if (widthLabel === "desktop" && skin === "govuk" && theme === "dark") {
            // Confirm hover state switches to solid ink fill with high-contrast label, and disabled drops fill.
            const formBtn = page.locator('[data-probe="panel-form"]');
            await formBtn.hover();
            await settle(page);
            const hovered = await readButtonSurface(formBtn);
            expect(contrast(toTokenRgb(hovered.color), toTokenRgb(hovered.backgroundColor))).toBeGreaterThanOrEqual(AA.text);
            await page.mouse.move(0, 0);
            await settle(page);

            const disabledBtn = page.locator('[data-probe="panel-disabled"]');
            const disabledReading = await readButtonSurface(disabledBtn);
            expect(toTokenRgb(disabledReading.backgroundColor)).toBe("rgb(0 0 0 / 0)");
            expect(contrast(toTokenRgb(disabledReading.color), toTokenRgb(disabledReading.surfaceBg))).toBeGreaterThanOrEqual(AA.text);
          }

          expect(await checkPage(page, CORNERS), `${skin} ${theme} ${widthLabel} checkPage`).toEqual([]);
          expect(await axeDefects(page), `${skin} ${theme} ${widthLabel} axe`).toEqual([]);
        }
      }

      await close(page);
    }
  }, SLOW);

  // admits: integration: verifies the built showcase bundle and Worker stylesheet render distinct secondary button fills in #registers, #actions (armed-interlock), and #fields in Chrome.
  test("live showcase secondary Buttons maintain surface and label contrast in light and dark registers across all four skins", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    journeys.set(page, await watch(page, CORNERS));
    await page.goto(`${home()}?skin=govuk`, { waitUntil: "networkidle" });
    await waitForHydration(page);
    await page.evaluate(() => document.fonts.ready);

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await page.evaluate(
          ({ nextSkin, nextTheme }) => {
            document.documentElement.dataset["skin"] = nextSkin;
            if (nextTheme === "dark") document.documentElement.dataset["theme"] = "dark";
            else document.documentElement.removeAttribute("data-theme");
          },
          { nextSkin: skin, nextTheme: theme },
        );
        await settle(page);

        const showcaseTargets: readonly (readonly [string, Locator])[] = [
          ["#actions button Go back", page.locator("[data-specimen=button]").getByRole("button", { name: "Go back", exact: true }).first()],
          ["#actions armed-interlock Lift the cover", page.locator("[data-specimen=armed-interlock]").getByRole("button", { name: "Lift the cover", exact: true })],
          ["#fields Find booking", page.locator("[data-specimen=field]").getByRole("button", { name: "Find booking", exact: true })],
          ...REGISTER_NAMES.map((reg) => [`#registers .reg-${reg} Go back`, page.locator(`#registers .reg-${reg}`).getByRole("button", { name: "Go back", exact: true })] as const),
        ];

        for (const [label, locator] of showcaseTargets) {
          const reading = await readButtonSurface(locator);
          assertSecondaryButtonDistinct(reading, `showcase/${skin}/${theme}/${label}`);
        }

        expect(await checkPage(page, CORNERS), `showcase ${skin} ${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `showcase ${skin} ${theme} axe`).toEqual([]);
      }
    }

    await close(page);
  }, SLOW);
});

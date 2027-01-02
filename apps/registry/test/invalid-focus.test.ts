/**
 * Browser regression suite for focused invalid controls (`CONTROL` + `base.css`): verifies that every control using
 * `CONTROL` (`Input`, `Textarea`, `Select`, `Combobox` desktop & mobile) and standalone `aria-invalid="true"` /
 * `data-invalid` fields show unmistakable danger focus rings, danger borders, danger carets, and focus border
 * reinforcement while holding WCAG 2.4.13 focus-indicator contrast (>= 2px width, >= 3:1 against surrounding surface)
 * and passing `checkPage`, `watch`, and `axe-core` WCAG 2.2 AA across all four skins in both light and dark registers.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { contrast, SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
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

/** Converts a browser `rgb(r, g, b)` or `rgba(r, g, b, a)` string into the `rgb(r g b / a)` format `contrast()` parses. */
function toTokenRgb(cssColor: string): string {
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/.exec(cssColor.trim());
  if (!match) throw new Error(`unexpected computed CSS color: ${cssColor}`);
  const [, r, g, b, a] = match;
  return a === undefined || Number(a) === 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${a})`;
}

interface ControlStyleReading {
  readonly active: boolean;
  readonly focusVisible: boolean;
  readonly borderColor: string;
  readonly outlineColor: string;
  readonly outlineStyle: string;
  readonly outlineWidthPx: number;
  readonly caretColor: string;
  readonly boxShadow: string;
  readonly surroundingBg: string;
  readonly dangerToken: string;
  readonly focusToken: string;
  readonly focusInkToken: string;
  readonly accentToken: string;
}

/** Reads computed styles of a control alongside resolved register token colours from the same DOM context. */
async function readControlStyle(locator: Locator): Promise<ControlStyleReading> {
  return locator.evaluate((el) => {
    const resolveToken = (token: string): string => {
      const probe = document.createElement("span");
      probe.style.color = `var(${token})`;
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      (el.parentElement ?? document.body).appendChild(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    let surroundingBg = getComputedStyle(document.body).backgroundColor;
    for (let at: Element | null = el.parentElement; at; at = at.parentElement) {
      const bg = getComputedStyle(at).backgroundColor;
      if (bg !== "transparent" && !/^rgba\([^)]*,\s*0\s*\)$/.test(bg)) {
        surroundingBg = bg;
        break;
      }
    }
    const cs = getComputedStyle(el);
    return {
      active: el === document.activeElement,
      focusVisible: el.matches(":focus-visible"),
      borderColor: cs.borderTopColor,
      outlineColor: cs.outlineColor,
      outlineStyle: cs.outlineStyle,
      outlineWidthPx: Number.parseFloat(cs.outlineWidth),
      caretColor: cs.caretColor,
      boxShadow: cs.boxShadow,
      surroundingBg,
      dangerToken: resolveToken("--color-danger"),
      focusToken: resolveToken("--color-focus"),
      focusInkToken: resolveToken("--color-focus-ink"),
      accentToken: resolveToken("--color-accent"),
    };
  });
}

/** Moves keyboard focus directly onto `target` via real `Tab` so `:focus-visible` matches on buttons and inputs alike. */
async function tabFocus(page: Page, target: Locator): Promise<void> {
  const previous = page.locator("[data-focus-anchor]").first();
  await previous.evaluate((anchor, el) => {
    if (el instanceof HTMLElement) {
      el.before(anchor);
      (anchor as HTMLElement).focus({ preventScroll: true });
    }
  }, await target.elementHandle());
  await page.keyboard.press("Tab");
  await settle(page);
}

const FIXTURE_SOURCE = `
import { type FormEvent, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Combobox, Field, Input, Select, Textarea } from "@sibylline-labs/ui";

const CLASSES = [
  { value: "standard", label: "Standard" },
  { value: "first", label: "First", hint: "+£34.00" },
  { value: "sleeper", label: "Sleeper", hint: "+£80.00" },
] as const;

const STATIONS = [
  { value: "KGX", label: "London King's Cross", hint: "KGX" },
  { value: "EDB", label: "Edinburgh Waverley", hint: "EDB" },
  { value: "YRK", label: "York", hint: "YRK" },
  { value: "LDS", label: "Leeds", hint: "LDS" },
] as const;

function BookingForm({ showStandalone }: { readonly showStandalone: boolean }) {
  const [dynamicError, setDynamicError] = useState<string | undefined>(undefined);
  const [refCode, setRefCode] = useState("7QX2");

  const onCheck = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setDynamicError(refCode.trim().length < 8 ? "Enter all 8 characters of your booking reference." : undefined);
  };

  return (
    <main className="mx-auto grid max-w-doc gap-4 px-6 py-5">
      <div className="grid gap-1">
        <h1 className="type-h2">Passenger details</h1>
        <p className="type-lead text-ink-2">Check the highlighted fields before continuing to payment.</p>
      </div>

      <span data-focus-anchor="" tabIndex={-1} className="sr-only" aria-hidden="true" />

      <section className="grid gap-4 rounded-sheet border border-hairline-strong bg-panel p-5">
        <Field label="Contact email" description="Where we send your ticket and platform updates.">
          <Input type="email" defaultValue="rider@example.com" />
        </Field>

        <Field label="Booking reference" error="Enter the 8-character booking reference from your confirmation email.">
          <Input defaultValue="7QX2" />
        </Field>

        <Field label="Travel class" error="Choose a travel class to continue.">
          <Select options={CLASSES} placeholder="Choose a class" />
        </Field>

        <Field label="Departure station" error="Choose a departure station from the list.">
          <Combobox options={STATIONS} placeholder="Edinburgh, or EDB" emptyLabel="No station matches" toggleLabel="Show departure stations" />
        </Field>

        <Field label="Assistance notes" error="Tell station staff which steps or platforms you need help with.">
          <Textarea defaultValue="Need help" />
        </Field>

        <div>
          <Button type="button" variant="primary">Continue</Button>
        </div>
      </section>

      {showStandalone && (
        <section className="grid gap-6 rounded-sheet border border-hairline-strong bg-panel p-6">
          <h2 className="type-h3">Standalone and dynamic validation</h2>

          <div className="grid gap-1.5">
            <label htmlFor="standalone-aria" className="font-sans text-ui font-semibold text-ink">Cardholder name</label>
            <Input id="standalone-aria" aria-invalid="true" defaultValue="A" />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="standalone-data" className="font-sans text-ui font-semibold text-ink">Railcard code</label>
            <Input id="standalone-data" data-invalid="" defaultValue="12" />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="explicit-valid-aria" className="font-sans text-ui font-semibold text-ink">Seat preference</label>
            <Input id="explicit-valid-aria" aria-invalid="false" defaultValue="Window" />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="explicit-valid-raw" className="font-sans text-ui font-semibold text-ink">Coach code</label>
            <input
              id="explicit-valid-raw"
              data-invalid="false"
              defaultValue="Coach C"
              className="h-11 w-full min-w-0 rounded-sm border-(length:--control-width) border-control-line bg-panel px-3 font-sans text-body text-ink sm:text-row"
            />
          </div>

          <form noValidate onSubmit={onCheck} className="grid gap-4">
            <Field label="Voucher code" error={dynamicError}>
              <Input value={refCode} onValueChange={setRefCode} />
            </Field>
            <div className="flex flex-wrap gap-3">
              <Button type="button" variant="secondary" onClick={() => setDynamicError("Enter all 8 characters of your voucher code.")}>
                Refuse voucher
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDynamicError(undefined)}>
                Accept voucher
              </Button>
            </div>
          </form>

          <div className="reg-masthead grid gap-4 rounded-md p-4">
            <Field label="Masthead reference" error="Reference not found.">
              <Input defaultValue="0000" />
            </Field>
          </div>
        </section>
      )}
    </main>
  );
}

const params = new URLSearchParams(location.search);
const showStandalone = params.get("mode") !== "film";
createRoot(document.getElementById("root")!).render(<BookingForm showStandalone={showStandalone} />);
`;

async function mountFixture(
  viewport: typeof PHONE | typeof DESKTOP,
  { skin = SKIN_NAMES[0], theme = "light", mode = "full", track = false }: {
    readonly skin?: SkinName;
    readonly theme?: ThemeMode;
    readonly mode?: "full" | "film";
    readonly track?: boolean;
  } = {},
): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.route(
    (url) => url.pathname === "/__invalid-focus-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__invalid-focus-fixture",
    (route) => {
      const parsed = new URL(route.request().url());
      const reqSkin = parsed.searchParams.get("skin") ?? SKIN_NAMES[0];
      const reqTheme = parsed.searchParams.get("theme");
      const themeAttr = reqTheme === "dark" ? ' data-theme="dark"' : "";
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${reqSkin}"${themeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Passenger details</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__invalid-focus-fixture.js?mode=${parsed.searchParams.get("mode") ?? "full"}"></script></body></html>`,
      });
    },
  );
  await page.goto(`${home()}__invalid-focus-fixture?skin=${skin}&theme=${theme}&mode=${mode}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return page;
}

async function applySkinTheme(page: Page, skin: SkinName, theme: ThemeMode): Promise<void> {
  await page.evaluate(({ nextSkin, nextTheme }) => {
    document.documentElement.dataset["skin"] = nextSkin;
    if (nextTheme === "dark") document.documentElement.dataset["theme"] = "dark";
    else document.documentElement.removeAttribute("data-theme");
  }, { nextSkin: skin, nextTheme: theme });
  await settle(page);
}

function assertInvalidFocusReading(reading: ControlStyleReading, skin: SkinName, label: string): void {
  expect(reading.active, `${skin} ${label}: focused`).toBe(true);
  expect(reading.focusVisible, `${skin} ${label}: :focus-visible`).toBe(true);
  expect(reading.outlineStyle, `${skin} ${label}: solid outline`).toBe("solid");
  expect(reading.outlineWidthPx, `${skin} ${label}: WCAG 2.4.13 >= 2px perimeter`).toBeGreaterThanOrEqual(2);
  expect(reading.outlineColor, `${skin} ${label}: danger outline`).toBe(reading.dangerToken);
  expect(reading.outlineColor, `${skin} ${label}: never accent focus ring`).not.toBe(reading.focusToken);
  expect(reading.borderColor, `${skin} ${label}: danger border`).toBe(reading.dangerToken);
  expect(reading.caretColor, `${skin} ${label}: danger caret`).toBe(reading.dangerToken);
  const expectedShadowToken = skin === "govuk" ? reading.focusInkToken : reading.dangerToken;
  expect(reading.boxShadow, `${skin} ${label}: inset focus reinforcement`).toContain(expectedShadowToken);
  const ratio = contrast(toTokenRgb(reading.outlineColor), toTokenRgb(reading.surroundingBg));
  expect(ratio, `${skin} ${label}: WCAG 2.4.13 focus contrast >= 3:1`).toBeGreaterThanOrEqual(3);
}

describe.skipIf(browser === undefined)("Focused invalid fields in Chrome", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__invalid-focus-fixture__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle invalid-focus fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: CSS cascade, :focus-visible vs :focus, unlayered govuk inset shadow precedence, hover precedence, computed WCAG 2.4.13 outline width/contrast, checkPage, and axe-core across all 4 skins light & dark exist only in a real browser.
  test("focused invalid CONTROL fields show danger focus ring, danger caret, focus border reinforcement, and WCAG 2.4.13 contrast across all four skins in light and dark registers", async () => {
    const page = await mountFixture(DESKTOP);

    const invalidControls: readonly (readonly [string, Locator])[] = [
      ["Input", page.getByLabel("Booking reference")],
      ["Select", page.getByRole("combobox", { name: "Travel class" })],
      ["Combobox", page.getByRole("combobox", { name: "Departure station" })],
      ["Textarea", page.getByLabel("Assistance notes")],
      ["Standalone aria-invalid", page.getByLabel("Cardholder name")],
      ["Standalone data-invalid", page.getByLabel("Railcard code")],
      ["Masthead Input", page.getByLabel("Masthead reference")],
    ];

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await applySkinTheme(page, skin, theme);

        for (const [name, locator] of invalidControls) {
          await tabFocus(page, locator);
          const reading = await readControlStyle(locator);
          assertInvalidFocusReading(reading, skin, `${theme}/${name}`);

          // Hovering an invalid focused control keeps its danger border rather than reverting to border-ink.
          await locator.hover();
          await settle(page);
          const hoveredBorder = await locator.evaluate((el) => getComputedStyle(el).borderTopColor);
          expect(hoveredBorder, `${skin} ${theme}/${name}: hover preserves danger border`).toBe(reading.dangerToken);
        }

        // Pointer focus on an invalid Select button (matching :focus even without :focus-visible) still reinforces its border.
        const selectTrigger = page.getByRole("combobox", { name: "Travel class" });
        await selectTrigger.click();
        await page.keyboard.press("Escape");
        await settle(page);
        const pointerReading = await readControlStyle(selectTrigger);
        expect(pointerReading.active).toBe(true);
        expect(pointerReading.borderColor).toBe(pointerReading.dangerToken);
        expect(pointerReading.boxShadow).toContain(skin === "govuk" && pointerReading.focusVisible ? pointerReading.focusInkToken : pointerReading.dangerToken);

        await page.mouse.move(0, 0);
        expect(await checkPage(page, CORNERS), `${skin} ${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `${skin} ${theme} axe`).toEqual([]);
      }
    }

    await close(page);
  }, SLOW);

  // admits: integration: selector specificity between valid (unmarked, aria-invalid="false", data-invalid="false") and invalid controls plus live DOM validation state toggles under :focus-visible exist only in a real browser.
  test("valid controls keep the normal focus ring and dynamic validation toggles update focus styling live", async () => {
    const page = await mountFixture(DESKTOP);

    const validEmail = page.getByLabel("Contact email");
    const explicitValidAria = page.getByLabel("Seat preference");
    const explicitValidRaw = page.getByLabel("Coach code");
    const voucherInput = page.getByLabel("Voucher code");

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await applySkinTheme(page, skin, theme);

        for (const [name, locator] of [
          ["Valid Input", validEmail],
          ["aria-invalid=false", explicitValidAria],
          ["raw data-invalid=false", explicitValidRaw],
        ] as const) {
          await tabFocus(page, locator);
          const reading = await readControlStyle(locator);
          expect(reading.focusVisible, `${skin} ${theme}/${name}`).toBe(true);
          expect(reading.outlineColor, `${skin} ${theme}/${name}: normal focus ring`).toBe(reading.focusToken);
          expect(reading.caretColor, `${skin} ${theme}/${name}: normal caret`).toBe(reading.accentToken);
          expect(reading.borderColor, `${skin} ${theme}/${name}: not danger border`).not.toBe(reading.dangerToken);
        }
      }
    }

    // Dynamic valid -> invalid -> valid transition while the control stays focused.
    await applySkinTheme(page, "fluid", "dark");
    await tabFocus(page, voucherInput);
    const beforeRefusal = await readControlStyle(voucherInput);
    expect(beforeRefusal.outlineColor).toBe(beforeRefusal.focusToken);

    await page.getByRole("button", { name: "Refuse voucher", exact: true }).evaluate((btn) => (btn as HTMLButtonElement).click());
    await settle(page);
    const whileRefused = await readControlStyle(voucherInput);
    assertInvalidFocusReading(whileRefused, "fluid", "dark/dynamic-refused");

    await page.getByRole("button", { name: "Accept voucher", exact: true }).evaluate((btn) => (btn as HTMLButtonElement).click());
    await settle(page);
    const afterAccept = await readControlStyle(voucherInput);
    expect(afterAccept.outlineColor).toBe(afterAccept.focusToken);
    expect(afterAccept.caretColor).toBe(afterAccept.accentToken);

    await close(page);
  }, SLOW);

  // admits: integration: small-touch Combobox button trigger invalid forwarding, watch frame capture across all 4 skins light & dark at phone and desktop widths, and the live showcase invalid field exist only in a real browser.
  test("mobile Combobox invalid button trigger and focused invalid forms stand clean under watch across all four skins in light and dark registers", async () => {
    for (const viewport of [DESKTOP, PHONE] as const) {
      const isPhone = "hasTouch" in viewport;
      const page = await mountFixture(viewport, { skin: SKIN_NAMES[0], theme: "light", mode: "film", track: true });

      for (const [skinIndex, skin] of SKIN_NAMES.entries()) {
        for (const [themeIndex, theme] of THEMES.entries()) {
          if (skinIndex > 0 || themeIndex > 0) {
            await page.goto(`${home()}__invalid-focus-fixture?skin=${skin}&theme=${theme}&mode=film`, { waitUntil: "networkidle" });
            await page.evaluate(() => document.fonts.ready);
            await settle(page);
          }

          if (isPhone) {
            const comboButton = page.locator("button[aria-haspopup=dialog][aria-invalid=true]");
            expect(await comboButton.count(), `${skin} ${theme}: mobile Combobox invalid button`).toBe(1);
            await tabFocus(page, comboButton);
            const comboReading = await readControlStyle(comboButton);
            assertInvalidFocusReading(comboReading, skin, `${theme}/mobile-Combobox`);
          }

          const refInput = page.getByLabel("Booking reference");
          await tabFocus(page, refInput);
          const refReading = await readControlStyle(refInput);
          assertInvalidFocusReading(refReading, skin, `${theme}/film-Booking-reference`);
          expect(await axeDefects(page), `${skin} ${theme} ${isPhone ? "phone" : "desktop"} axe`).toEqual([]);
        }
      }

      await close(page);
    }

    // Also verify the live showcase's invalid "Booking reference" field on `/` across all 4 skins light & dark.
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(home(), { waitUntil: "networkidle" });
    await waitForHydration(page);
    const showcaseRef = page.getByLabel("Booking reference");
    await showcaseRef.scrollIntoViewIfNeeded();
    await page.getByLabel("Email").focus();
    await page.keyboard.press("Tab");
    await settle(page);

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await applySkinTheme(page, skin, theme);
        const reading = await readControlStyle(showcaseRef);
        assertInvalidFocusReading(reading, skin, `showcase/${theme}/Booking-reference`);
        expect(await checkPage(page, CORNERS), `showcase ${skin} ${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `showcase ${skin} ${theme} axe`).toEqual([]);
      }
    }

    await context.close();
  }, SLOW);
});

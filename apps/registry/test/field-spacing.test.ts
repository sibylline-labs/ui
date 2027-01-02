/**
 * Browser regression suite for `Field`, `FieldRow`, and `FieldAction` vertical spacing: verifies that a focused
 * control inside a `Field` with a `description` leaves a clear gap between the help text and the outer edge of the
 * focus ring across all four skins (light and dark), while sibling `Field` controls and `FieldAction` buttons stay
 * level inside `FieldRow` and pass `checkPage`, `watch`, and `axe-core` WCAG 2.2 AA.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Locator, Page } from "playwright-core";
import { launch } from "./browser.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;
const THEMES = ["light", "dark"] as const;
type ThemeMode = (typeof THEMES)[number];

/** Minimum clear gap (px) between `FieldDescription`'s box bottom and the outer top edge of the focus ring. */
const MIN_DESC_TO_RING_PX = 6;
/** Minimum clear gap (px) between `FieldDescription`'s rendered text line bottom and the outer top edge of the focus ring. */
const MIN_DESC_TEXT_TO_RING_PX = 7;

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

interface FieldSpacingReading {
  readonly active: boolean;
  readonly focusVisible: boolean;
  readonly outlineWidthPx: number;
  readonly outlineOffsetPx: number;
  readonly ringOutwardPx: number;
  readonly gapLabelToDescPx: number | null;
  readonly gapDescBoxToCtrlPx: number | null;
  readonly gapDescBoxToRingPx: number | null;
  readonly gapDescTextToRingPx: number | null;
  readonly gapLabelToRingPx: number | null;
  readonly gapRingToErrPx: number | null;
}

interface RowAlignmentReading {
  readonly labelDeltaPx: number;
  readonly controlDeltaPx: number;
  readonly actionCenterDeltaPx: number | null;
}

/** Moves keyboard focus onto `target` via real `Tab` from an out-of-flow `sr-only` anchor so layout gaps stay untouched. */
async function tabFocus(page: Page, target: Locator): Promise<void> {
  const handle = await target.elementHandle();
  if (!handle) throw new Error("focus target element not found");
  await page.evaluate((el) => {
    let anchor = document.querySelector<HTMLElement>("[data-focus-anchor]");
    if (!anchor) {
      anchor = document.createElement("span");
      anchor.dataset["focusAnchor"] = "";
      anchor.tabIndex = -1;
      anchor.className = "sr-only";
      anchor.setAttribute("aria-hidden", "true");
    }
    if (el instanceof HTMLElement) {
      el.before(anchor);
      anchor.focus({ preventScroll: true });
    }
  }, handle);
  await page.keyboard.press("Tab");
  await settle(page);
}

const roundPx = (value: number): number => Math.round(Math.abs(value) * 100) / 100;

/** Measures focus-ring outward reach and vertical clearances inside the enclosing `Field`. */
async function readFieldSpacing(locator: Locator): Promise<FieldSpacingReading> {
  return locator.evaluate((el) => {
    const field = el.closest("[data-slot=field]");
    if (!field) throw new Error("control is not inside a [data-slot=field]");
    const label = field.querySelector("label");
    const desc = field.querySelector("[data-slot=field-description]");
    const err = field.querySelector("[data-slot=field-error]");
    const cs = getComputedStyle(el);
    const outlineWidthPx = Number.parseFloat(cs.outlineWidth);
    const outlineOffsetPx = Number.parseFloat(cs.outlineOffset);
    const ringOutwardPx = outlineWidthPx + outlineOffsetPx;
    const ctrlRect = el.getBoundingClientRect();
    const labelRect = label?.getBoundingClientRect();
    const descRect = desc?.getBoundingClientRect();
    const errRect = err?.getBoundingClientRect();

    let descTextBottom: number | null = null;
    if (desc) {
      const range = document.createRange();
      range.selectNodeContents(desc);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0);
      if (rects.length > 0) descTextBottom = Math.max(...rects.map((rect) => rect.bottom));
    }

    return {
      active: el === document.activeElement,
      focusVisible: el.matches(":focus-visible"),
      outlineWidthPx,
      outlineOffsetPx,
      ringOutwardPx,
      gapLabelToDescPx: labelRect && descRect ? Math.round((descRect.top - labelRect.bottom) * 100) / 100 : null,
      gapDescBoxToCtrlPx: descRect ? Math.round((ctrlRect.top - descRect.bottom) * 100) / 100 : null,
      gapDescBoxToRingPx: descRect ? Math.round((ctrlRect.top - ringOutwardPx - descRect.bottom) * 100) / 100 : null,
      gapDescTextToRingPx: descTextBottom !== null ? Math.round((ctrlRect.top - ringOutwardPx - descTextBottom) * 100) / 100 : null,
      gapLabelToRingPx: labelRect && !descRect ? Math.round((ctrlRect.top - ringOutwardPx - labelRect.bottom) * 100) / 100 : null,
      gapRingToErrPx: errRect ? Math.round((errRect.top - (ctrlRect.bottom + ringOutwardPx)) * 100) / 100 : null,
    };
  });
}

/** Measures vertical top-edge alignment of two sibling `Field`s (and optional `FieldAction` button) in one `FieldRow`. */
async function readRowAlignment(
  firstControl: Locator,
  secondControl: Locator,
  actionButton?: Locator,
): Promise<RowAlignmentReading> {
  const [first, second, action] = await Promise.all([
    firstControl.evaluate((el) => {
      const field = el.closest("[data-slot=field]");
      const label = field?.querySelector("label")?.getBoundingClientRect();
      const ctrl = el.getBoundingClientRect();
      return { labelTop: label?.top ?? 0, ctrlTop: ctrl.top, ctrlMid: (ctrl.top + ctrl.bottom) / 2 };
    }),
    secondControl.evaluate((el) => {
      const field = el.closest("[data-slot=field]");
      const label = field?.querySelector("label")?.getBoundingClientRect();
      const ctrl = el.getBoundingClientRect();
      return { labelTop: label?.top ?? 0, ctrlTop: ctrl.top, ctrlMid: (ctrl.top + ctrl.bottom) / 2 };
    }),
    actionButton
      ? actionButton.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return (box.top + box.bottom) / 2;
        })
      : Promise.resolve(null),
  ]);
  return {
    labelDeltaPx: roundPx(first.labelTop - second.labelTop),
    controlDeltaPx: roundPx(first.ctrlTop - second.ctrlTop),
    actionCenterDeltaPx: action === null ? null : roundPx(action - first.ctrlMid),
  };
}

const FIXTURE_SOURCE = `
import { createRoot } from "react-dom/client";
import {
  Button,
  Combobox,
  Field,
  FieldAction,
  FieldRow,
  Input,
  RadioGroup,
  SegmentedControl,
  Select,
  Textarea,
} from "@sibylline-labs/ui";

const CLASSES = [
  { value: "standard", label: "Standard" },
  { value: "first", label: "First", hint: "+£34.00" },
  { value: "sleeper", label: "Sleeper", hint: "+£80.00" },
] as const;

const STATIONS = [
  { value: "KGX", label: "London King's Cross", hint: "KGX" },
  { value: "EDB", label: "Edinburgh Waverley", hint: "EDB" },
  { value: "YRK", label: "York", hint: "YRK" },
] as const;

const TICKET_TYPES = [
  { value: "single", label: "Single" },
  { value: "return", label: "Return" },
] as const;

const DELIVERY = [
  { value: "mobile", label: "Mobile ticket in the app", description: "Works offline at the barrier.", hint: "Free" },
  { value: "collect", label: "Collect at the station", description: "Print at any ticket machine.", hint: "Free" },
] as const;

function JourneyForm({ mode }: { readonly mode: "full" | "film" }) {
  return (
    <main className="mx-auto grid max-w-doc gap-6 px-6 py-6">
      <div className="grid gap-1">
        <h1 className="type-h2">Change your booking</h1>
        <p className="type-lead text-ink-2">Review passenger details and explain any special assistance before confirming.</p>
      </div>

      <span data-focus-anchor="" tabIndex={-1} className="sr-only" aria-hidden="true" />

      <section className="grid gap-5 rounded-sheet border border-hairline-strong bg-panel p-5">
        <FieldRow className="sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Contact email" description="Where we send your ticket, delay alerts, and platform updates.">
            <Input type="email" defaultValue="rider@example.com" />
          </Field>
          <Field label="Booking reference" error="Enter all 8 characters from your confirmation email.">
            <Input defaultValue="7QX2" />
          </Field>
          <FieldAction>
            <Button type="button" variant="secondary">Find booking</Button>
          </FieldAction>
        </FieldRow>

        <Field
          label="Reason for changing"
          description="Explain why this booking is being held or amended. Shown in the booking history and on the receipt."
        >
          <Textarea defaultValue="Moving to the 10:30 departure from platform 4." />
        </Field>

        <FieldRow className="sm:grid-cols-2">
          <Field label="Travel class" description="Applies to every passenger in this group.">
            <Select options={CLASSES} defaultValue="standard" />
          </Field>
          <Field label="Passenger name">
            <Input defaultValue="Ada Lovelace" />
          </Field>
          <Field label="Departure station" description="Choose a station name or its three-letter code.">
            <Combobox options={STATIONS} defaultValue="KGX" emptyLabel="No station matches" toggleLabel="Show departure stations" />
          </Field>
          <Field label="Railcard number">
            <Input defaultValue="RC-482190" />
          </Field>
        </FieldRow>

        {mode === "full" && (
          <div className="grid gap-5">
            <Field label="Journey type" description="Return tickets cover both outbound and inbound legs.">
              <SegmentedControl options={TICKET_TYPES} defaultValue="return" />
            </Field>
            <Field label="Ticket delivery" description="Choose how you prefer to carry your ticket.">
              <RadioGroup name="delivery" defaultValue="mobile" options={DELIVERY} />
            </Field>
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost">Cancel</Button>
          <Button type="button" variant="primary">Save changes</Button>
        </div>
      </section>
    </main>
  );
}

const params = new URLSearchParams(location.search);
const mode = params.get("mode") === "film" ? "film" : "full";
createRoot(document.getElementById("root")!).render(<JourneyForm mode={mode} />);
`;

async function mountFixture(
  viewport: typeof PHONE | typeof DESKTOP,
  {
    skin = SKIN_NAMES[0],
    theme = "light",
    mode = "full",
    track = false,
  }: {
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
    (url) => url.pathname === "/__field-spacing-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__field-spacing-fixture",
    (route) => {
      const parsed = new URL(route.request().url());
      const reqSkin = parsed.searchParams.get("skin") ?? SKIN_NAMES[0];
      const reqTheme = parsed.searchParams.get("theme");
      const themeAttr = reqTheme === "dark" ? ' data-theme="dark"' : "";
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${reqSkin}"${themeAttr}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Change your booking</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__field-spacing-fixture.js?mode=${parsed.searchParams.get("mode") ?? "full"}"></script></body></html>`,
      });
    },
  );
  await page.goto(`${home()}__field-spacing-fixture?skin=${skin}&theme=${theme}&mode=${mode}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  return page;
}

async function applySkinTheme(page: Page, skin: SkinName, theme: ThemeMode): Promise<void> {
  await page.evaluate(
    ({ nextSkin, nextTheme }) => {
      document.documentElement.dataset["skin"] = nextSkin;
      if (nextTheme === "dark") document.documentElement.dataset["theme"] = "dark";
      else document.documentElement.removeAttribute("data-theme");
    },
    { nextSkin: skin, nextTheme: theme },
  );
  await settle(page);
}

function assertDescribedFieldClearance(reading: FieldSpacingReading, label: string): void {
  expect(reading.active, `${label}: focused`).toBe(true);
  expect(reading.focusVisible, `${label}: :focus-visible`).toBe(true);
  expect(reading.ringOutwardPx, `${label}: focus ring extends outward`).toBeGreaterThanOrEqual(3);
  expect(reading.gapDescBoxToRingPx, `${label}: clear gap between description box and focus ring`).not.toBeNull();
  expect(reading.gapDescBoxToRingPx ?? 0, `${label}: desc box to focus ring >= ${MIN_DESC_TO_RING_PX}px`).toBeGreaterThanOrEqual(
    MIN_DESC_TO_RING_PX,
  );
  expect(reading.gapDescTextToRingPx ?? 0, `${label}: desc text to focus ring >= ${MIN_DESC_TEXT_TO_RING_PX}px`).toBeGreaterThanOrEqual(
    MIN_DESC_TEXT_TO_RING_PX,
  );
  expect(reading.gapLabelToDescPx ?? 0, `${label}: description stays closer to label than to focus ring`).toBeLessThan(
    reading.gapDescBoxToRingPx ?? 0,
  );
}

describe.skipIf(browser === undefined)("Field description focus-ring clearance and FieldRow alignment", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__field-spacing-fixture__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle field-spacing fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: CSS Grid track margins, skin --focus-width/--focus-offset tokens, :focus-visible outline geometry, and font descender line-boxes exist only in a real browser.
  test("focused Field controls clear help text above the focus ring across all four skins and registers", async () => {
    const page = await mountFixture(DESKTOP);

    const describedControls: readonly (readonly [string, Locator])[] = [
      ["Input (in FieldRow)", page.getByLabel("Contact email")],
      ["Textarea (multi-line desc)", page.getByLabel("Reason for changing")],
      ["Select", page.getByRole("combobox", { name: "Travel class" })],
      ["Combobox", page.getByRole("combobox", { name: "Departure station" })],
      ["SegmentedControl", page.getByRole("radio", { name: "Return", exact: true })],
      ["RadioGroup", page.getByRole("radio", { name: /Mobile ticket in the app/ })],
    ];
    const bareControl = page.getByLabel("Passenger name");
    const invalidControl = page.getByLabel("Booking reference");

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await applySkinTheme(page, skin, theme);

        for (const [name, locator] of describedControls) {
          await tabFocus(page, locator);
          const reading = await readFieldSpacing(locator);
          assertDescribedFieldClearance(reading, `${skin}/${theme}/${name}`);
        }

        await tabFocus(page, bareControl);
        const bareReading = await readFieldSpacing(bareControl);
        expect(bareReading.focusVisible, `${skin}/${theme}/bare: :focus-visible`).toBe(true);
        expect(bareReading.gapLabelToRingPx ?? 0, `${skin}/${theme}/bare: label clears focus ring`).toBeGreaterThanOrEqual(2);

        await tabFocus(page, invalidControl);
        const invalidReading = await readFieldSpacing(invalidControl);
        expect(invalidReading.focusVisible, `${skin}/${theme}/invalid: :focus-visible`).toBe(true);
        expect(invalidReading.gapRingToErrPx ?? 0, `${skin}/${theme}/invalid: error clears danger focus ring`).toBeGreaterThanOrEqual(2);

        expect(await checkPage(page, CORNERS), `${skin} ${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `${skin} ${theme} axe`).toEqual([]);
      }
    }

    await close(page);
  }, SLOW);

  // admits: integration: CSS grid-rows-subgrid alignment across heterogeneous Field/FieldAction siblings, watch filming, checkPage, and axe-core WCAG 2.2 AA exist only in a real browser.
  test("FieldRow keeps sibling labels, controls, and FieldAction level across mixed descriptions, errors, skins, and widths", async () => {
    for (const viewport of [DESKTOP, PHONE] as const) {
      const isPhone = "hasTouch" in viewport;
      const page = await mountFixture(viewport, { skin: SKIN_NAMES[0], theme: "light", mode: "film", track: true });

      for (const [skinIndex, skin] of SKIN_NAMES.entries()) {
        for (const [themeIndex, theme] of THEMES.entries()) {
          if (skinIndex > 0 || themeIndex > 0) {
            await page.goto(`${home()}__field-spacing-fixture?skin=${skin}&theme=${theme}&mode=film`, { waitUntil: "networkidle" });
            await page.evaluate(() => document.fonts.ready);
            await settle(page);
          }

          const reason = page.getByLabel("Reason for changing");
          await tabFocus(page, reason);
          assertDescribedFieldClearance(await readFieldSpacing(reason), `${skin}/${theme}/${isPhone ? "phone" : "desktop"}/Textarea`);

          if (!isPhone) {
            const topRow = await readRowAlignment(
              page.getByLabel("Contact email"),
              page.getByLabel("Booking reference"),
              page.getByRole("button", { name: "Find booking", exact: true }),
            );
            expect(topRow.labelDeltaPx, `${skin}/${theme}: top FieldRow labels level`).toBeLessThanOrEqual(1);
            expect(topRow.controlDeltaPx, `${skin}/${theme}: top FieldRow controls level`).toBeLessThanOrEqual(1);
            expect(topRow.actionCenterDeltaPx ?? 99, `${skin}/${theme}: FieldAction button level`).toBeLessThanOrEqual(1);

            const secondRowFirst = await readRowAlignment(
              page.getByRole("combobox", { name: "Travel class" }),
              page.getByLabel("Passenger name"),
            );
            expect(secondRowFirst.labelDeltaPx, `${skin}/${theme}: 2-col row 1 labels level`).toBeLessThanOrEqual(1);
            expect(secondRowFirst.controlDeltaPx, `${skin}/${theme}: 2-col row 1 controls level`).toBeLessThanOrEqual(1);

            const secondRowSecond = await readRowAlignment(
              page.getByRole("combobox", { name: "Departure station" }),
              page.getByLabel("Railcard number"),
            );
            expect(secondRowSecond.labelDeltaPx, `${skin}/${theme}: 2-col row 2 labels level`).toBeLessThanOrEqual(1);
            expect(secondRowSecond.controlDeltaPx, `${skin}/${theme}: 2-col row 2 controls level`).toBeLessThanOrEqual(1);
          } else {
            const comboButton = page.locator("button[aria-haspopup=dialog]").first();
            await tabFocus(page, comboButton);
            assertDescribedFieldClearance(await readFieldSpacing(comboButton), `${skin}/${theme}/phone/Combobox`);
          }

          expect(await axeDefects(page), `${skin} ${theme} ${isPhone ? "phone" : "desktop"} axe`).toEqual([]);
        }
      }

      await close(page);
    }
  }, SLOW);

  // admits: integration: verifies the built showcase bundle and registry CSS stylesheet render the spacing fix end-to-end in Chrome.
  test("live showcase Fields section satisfies help-text ring clearance and FieldRow alignment across all four skins", async () => {
    if (!browser) throw new Error("no browser");
    const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(home(), { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);

    const email = page.getByLabel("Email");
    const bookingRef = page.getByLabel("Booking reference");
    const findBtn = page.getByRole("button", { name: "Find booking", exact: true });
    const assistance = page.getByLabel("Assistance");
    const toStation = page.getByRole("combobox", { name: "To" });

    for (const skin of SKIN_NAMES) {
      for (const theme of THEMES) {
        await applySkinTheme(page, skin, theme);

        for (const [name, locator] of [
          ["Email", email],
          ["Assistance", assistance],
          ["To", toStation],
        ] as const) {
          await locator.scrollIntoViewIfNeeded();
          await tabFocus(page, locator);
          assertDescribedFieldClearance(await readFieldSpacing(locator), `showcase/${skin}/${theme}/${name}`);
        }

        const align = await readRowAlignment(email, bookingRef, findBtn);
        expect(align.labelDeltaPx, `showcase ${skin}/${theme}: FieldRow labels`).toBeLessThanOrEqual(1);
        expect(align.controlDeltaPx, `showcase ${skin}/${theme}: FieldRow controls`).toBeLessThanOrEqual(1);
        expect(align.actionCenterDeltaPx ?? 99, `showcase ${skin}/${theme}: FieldAction button`).toBeLessThanOrEqual(1);

        expect(await checkPage(page, CORNERS), `showcase ${skin} ${theme} checkPage`).toEqual([]);
        expect(await axeDefects(page), `showcase ${skin} ${theme} axe`).toEqual([]);
      }
    }

    await context.close();
  }, SLOW);
});

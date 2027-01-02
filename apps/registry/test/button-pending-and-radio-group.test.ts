/**
 * Browser regression suite for `Button` (`pending` prop + promise-driven pending) and `RadioGroup`
 * (options mode, custom `RadioGroupItem` rows, `<Field>` integration, keyboard roving tabindex, form
 * submission/validation/reset, `readOnly`, `disabled`, `createRadioGroupController`), verified with
 * `watch`, `checkPage`, and `axe-core` WCAG 2.2 AA across all four skins at phone and desktop widths.
 * `bun run build && bun run --cwd apps/registry build` first. Without Google Chrome it is skipped here and fails in CI.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkPage, watch, type Watched } from "@sibylline-labs/ui/testing";
import { SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";
import { waitForHydration } from "./hydrate.ts";
import { serve } from "./serve.ts";

const SLOW = 90_000;
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } as const;
const DESKTOP = { viewport: { width: 1280, height: 840 } } as const;
const CORNERS = { maxRadius: 10 } as const;

const browser = await launch();
let server: Awaited<ReturnType<typeof serve>> | undefined;
let fixtureJs = "";
let stylesheetHref = "";
const journeys = new WeakMap<Page, Watched>();

function home(): string {
  if (!server) throw new Error("preview server did not start");
  return server.home;
}

async function open(viewport: typeof PHONE | typeof DESKTOP, path = "", track = false): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...viewport, reducedMotion: "reduce" });
  const page = await context.newPage();
  if (track) journeys.set(page, await watch(page, CORNERS));
  await page.goto(home() + path, { waitUntil: "networkidle" });
  await waitForHydration(page);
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

const FIXTURE_SOURCE = `
import { type FormEvent, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Button,
  createRadioGroupController,
  Field,
  Input,
  RadioGroup,
  RadioGroupItem,
} from "@sibylline-labs/ui";

const PLANS = [
  { value: "standard", label: "Standard weekly pass", description: "Any off-peak service Monday to Friday.", hint: "£28.00" },
  { value: "anytime", label: "Anytime weekly pass", description: "Peak and off-peak services on every operator.", hint: "£46.00" },
  { value: "season", label: "Annual season pass", description: "Temporarily unavailable during timetable updates.", hint: "£1,480.00", disabled: true },
] as const;

const RELS = [
  { value: "confirm", from: "Offered" },
  { value: "cancel", from: "Offered" },
  { value: "send_all_money", from: "Made up" },
] as const;

function Harness() {
  const [submitting, setSubmitting] = useState(false);
  const [submits, setSubmits] = useState(0);
  const [secondaryClicks, setSecondaryClicks] = useState(0);
  const [asyncRuns, setAsyncRuns] = useState(0);
  const resolveAsync = useRef<(() => void) | null>(null);

  const [choice, setChoice] = useState("confirm");
  const [controller] = useState(() => createRadioGroupController<string>());
  const [submittedPlan, setSubmittedPlan] = useState("none");
  const [submittedReadOnly, setSubmittedReadOnly] = useState("none");
  const [planError, setPlanError] = useState<string | undefined>(undefined);

  const onApplySubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmits((count) => count + 1);
    setSubmitting(true);
  };

  const onPlanSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const plan = String(data.get("plan") ?? "");
    if (!plan) {
      setPlanError("Choose a pass before continuing.");
      return;
    }
    setPlanError(undefined);
    setSubmittedPlan(plan);
    setSubmittedReadOnly(String(data.get("readonly-plan") ?? ""));
  };

  return (
    <main className="mx-auto grid max-w-doc gap-10 px-6 py-10">
      <h1 className="type-h2">Button pending and RadioGroup harness</h1>

      <section className="grid gap-4 rounded-sheet border border-hairline-strong bg-panel p-6">
        <h2 className="type-h3">Form submit pending</h2>
        <form onSubmit={onApplySubmit} className="grid gap-4">
          <Field label="Email">
            <Input name="email" type="email" defaultValue="ada@example.com" />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" pending={submitting}>
              Apply to join
            </Button>
            <Button type="button" variant="secondary" pending={submitting} onClick={() => setSecondaryClicks((n) => n + 1)}>
              Secondary action
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() =>
                new Promise<void>((resolve) => {
                  setAsyncRuns((n) => n + 1);
                  resolveAsync.current = resolve;
                })
              }
            >
              Async press
            </Button>
          </div>
        </form>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="ghost" onClick={() => setSubmitting(false)}>
            Finish request
          </Button>
          <Button type="button" variant="ghost" onClick={() => resolveAsync.current?.()}>
            Resolve async
          </Button>
        </div>
        <p data-testid="submit-count" className="type-ui text-ink-2">
          Submits: {submits}; Secondary: {secondaryClicks}; Async: {asyncRuns}
        </p>
      </section>

      <section className="grid gap-6 rounded-sheet border border-hairline-strong bg-panel p-6">
        <h2 className="type-h3">RadioGroup form and custom rows</h2>
        <form noValidate onSubmit={onPlanSubmit} className="grid gap-5">
          <Field label="Pass type" description="Valid on all regional services." error={planError}>
            <RadioGroup name="plan" required options={PLANS} />
          </Field>
          <Field label="Locked tariff" description="Managed by your employer.">
            <RadioGroup name="readonly-plan" defaultValue="corporate" readOnly options={[
              { value: "corporate", label: "Corporate account" },
              { value: "personal", label: "Personal card" },
            ]} />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary">
              Save pass
            </Button>
            <Button type="reset" variant="secondary">
              Reset pass
            </Button>
          </div>
        </form>
        <p data-testid="plan-result" className="type-ui text-ink-2">
          Plan: {submittedPlan}; Locked: {submittedReadOnly}
        </p>

        <div className="grid gap-3">
          <Field label="Model response">
            <RadioGroup value={choice} onValueChange={setChoice} controller={controller}>
              {RELS.map(({ value, from }) => (
                <RadioGroupItem key={value} value={value}>
                  <span className="font-mono text-code [overflow-wrap:anywhere]">{value}</span>
                  <span className="ml-auto text-micro whitespace-nowrap text-ink-3">{from}</span>
                </RadioGroupItem>
              ))}
            </RadioGroup>
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" size="sm" onClick={() => controller.setValue("send_all_money")}>
              Pick via controller
            </Button>
            <span data-testid="custom-choice" className="type-code text-ink-2">
              {choice}
            </span>
          </div>
        </div>

        <Field label="Closed group">
          <RadioGroup
            disabled
            defaultValue="a"
            options={[
              { value: "a", label: "Option A" },
              { value: "b", label: "Option B" },
            ]}
          />
        </Field>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
`;

async function openFixture(): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ ...DESKTOP, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.route(
    (url) => url.pathname === "/__button-radio-fixture.js",
    (route) => route.fulfill({ contentType: "application/javascript; charset=utf-8", body: fixtureJs }),
  );
  await page.route(
    (url) => url.pathname === "/__button-radio-fixture",
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="en-GB" data-skin="${SKIN_NAMES[0]}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Button pending and RadioGroup</title><link rel="stylesheet" href="${stylesheetHref}"></head><body><div id="root"></div><script type="module" src="/__button-radio-fixture.js"></script></body></html>`,
      }),
  );
  await page.goto(`${home()}__button-radio-fixture`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

describe.skipIf(browser === undefined)("Button pending and RadioGroup in Chrome", () => {
  beforeAll(async () => {
    const virtualEntry = join(import.meta.dir, "__button-radio-fixture__.tsx");
    const built = await Bun.build({
      entrypoints: [virtualEntry],
      files: { [virtualEntry]: FIXTURE_SOURCE },
      target: "browser",
      format: "esm",
    });
    if (!built.success || !built.outputs[0]) {
      throw new Error(`failed to bundle button/radio fixture: ${built.logs.map((log) => log.message).join("; ")}`);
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

  // admits: integration: focus retention, native form submission and Enter-in-input implicit submit cancellation, not-data-pending CSS cascade, cursor:wait, and WCAG 2.2 AA contrast across all 4 skins exist only in a real browser.
  test("Button pending keeps focus, sets ARIA/data attrs without native disabled, blocks duplicate press and form submit, preserves colour strength, and keeps async onClick pending intact", async () => {
    const page = await openFixture();
    const submitBtn = page.getByRole("button", { name: "Apply to join", exact: true });
    const secondaryBtn = page.getByRole("button", { name: "Secondary action", exact: true });
    const asyncBtn = page.getByRole("button", { name: "Async press", exact: true });
    const emailInput = page.getByLabel("Email");
    const counts = page.getByTestId("submit-count");

    const idleStyle = await submitBtn.evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      color: getComputedStyle(el).color,
    }));

    // First click submits the form and enters controlled pending state.
    await submitBtn.click();
    await settle(page);
    expect(await counts.textContent()).toBe("Submits: 1; Secondary: 0; Async: 0");

    const pendingState = await submitBtn.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        focused: el === document.activeElement,
        hasNativeDisabled: el.hasAttribute("disabled"),
        ariaBusy: el.getAttribute("aria-busy"),
        ariaDisabled: el.getAttribute("aria-disabled"),
        dataPending: el.getAttribute("data-pending"),
        cursor: style.cursor,
        pointerEvents: style.pointerEvents,
        bg: style.backgroundColor,
        color: style.color,
      };
    });
    expect(pendingState).toEqual({
      focused: true,
      hasNativeDisabled: false,
      ariaBusy: "true",
      ariaDisabled: "true",
      dataPending: "",
      cursor: "wait",
      pointerEvents: "auto",
      bg: idleStyle.bg,
      color: idleStyle.color,
    });

    // Duplicate real mouse click, Space, Enter, and Enter-in-input implicit form submission are all refused.
    const submitBox = await submitBtn.boundingBox();
    if (!submitBox) throw new Error("missing submit button bounding box");
    await page.mouse.click(submitBox.x + submitBox.width / 2, submitBox.y + submitBox.height / 2);
    await page.keyboard.press("Space");
    await page.keyboard.press("Enter");
    expect(await submitBtn.evaluate((el) => el === document.activeElement)).toBe(true);
    await emailInput.focus();
    await page.keyboard.press("Enter");
    const secondaryBox = await secondaryBtn.boundingBox();
    if (!secondaryBox) throw new Error("missing secondary button bounding box");
    await page.mouse.click(secondaryBox.x + secondaryBox.width / 2, secondaryBox.y + secondaryBox.height / 2);
    expect(await counts.textContent()).toBe("Submits: 1; Secondary: 0; Async: 0");

    // Zero checkPage + axe violations in all 4 skins while pending.
    expect(await auditAllSkins(page)).toEqual({});

    // Clearing pending removes busy/disabled attributes and re-enables submission while preserving focus.
    await submitBtn.focus();
    await page.getByRole("button", { name: "Finish request", exact: true }).evaluate((btn) => (btn as HTMLButtonElement).click());
    await settle(page);
    expect(
      await submitBtn.evaluate((el) => ({
        focused: el === document.activeElement,
        ariaBusy: el.getAttribute("aria-busy"),
        ariaDisabled: el.getAttribute("aria-disabled"),
        dataPending: el.getAttribute("data-pending"),
        dataDisabled: el.getAttribute("data-disabled"),
      })),
    ).toEqual({
      focused: true,
      ariaBusy: null,
      ariaDisabled: null,
      dataPending: null,
      dataDisabled: null,
    });

    await submitBtn.click();
    expect(await counts.textContent()).toBe("Submits: 2; Secondary: 0; Async: 0");

    // Promise-driven onClick pending still works identically when pending prop is omitted.
    await asyncBtn.click();
    await settle(page);
    expect(await asyncBtn.getAttribute("aria-busy")).toBe("true");
    expect(await asyncBtn.getAttribute("data-pending")).toBe("");
    const asyncBox = await asyncBtn.boundingBox();
    if (!asyncBox) throw new Error("missing async button bounding box");
    await page.mouse.click(asyncBox.x + asyncBox.width / 2, asyncBox.y + asyncBox.height / 2);
    expect(await counts.textContent()).toBe("Submits: 2; Secondary: 0; Async: 1");
    await page.getByRole("button", { name: "Resolve async", exact: true }).click();
    await settle(page);
    expect(await asyncBtn.getAttribute("aria-busy")).toBeNull();
    expect(await asyncBtn.getAttribute("data-pending")).toBeNull();

    await page.context().close();
  }, SLOW);

  // admits: integration: roving tabindex, Arrow key wrapping skipping disabled items, whole-row click, Field invalid/ARIA wiring, hidden native radio form submit/reset, readOnly, disabled, controller, and painted WCAG 2.2 AA contrast exist only in a real browser.
  test("RadioGroup supports options mode, custom RadioGroupItem rows, Field invalid wiring, keyboard navigation, form submit/reset, readOnly, disabled, and controller across all 4 skins", async () => {
    const page = await openFixture();

    const planGroup = page.getByRole("radiogroup", { name: "Pass type" });
    const standardRadio = planGroup.getByRole("radio", { name: "Standard weekly pass" });
    const anytimeRadio = planGroup.getByRole("radio", { name: "Anytime weekly pass" });
    const seasonRadio = planGroup.getByRole("radio", { name: "Annual season pass" });

    // Submitting with no choice marks the Field and RadioGroup invalid.
    await page.getByRole("button", { name: "Save pass", exact: true }).click();
    await settle(page);
    expect(await planGroup.getAttribute("aria-invalid")).toBe("true");
    expect(await planGroup.getAttribute("data-invalid")).toBe("");
    expect(await page.getByText("Choose a pass before continuing.").isVisible()).toBe(true);
    expect(await auditAllSkins(page)).toEqual({});

    // Clicking the description text of a row selects that radio and clears the error on submit.
    await planGroup.getByText("Peak and off-peak services on every operator.").click();
    expect(await anytimeRadio.getAttribute("aria-checked")).toBe("true");
    expect(await standardRadio.getAttribute("aria-checked")).toBe("false");

    // Disabled item cannot be checked; ArrowDown skips it and wraps back to Standard.
    await seasonRadio.click({ force: true });
    expect(await anytimeRadio.getAttribute("aria-checked")).toBe("true");
    await anytimeRadio.focus();
    await page.keyboard.press("ArrowDown");
    expect(await standardRadio.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await standardRadio.getAttribute("aria-checked")).toBe("true");

    // Enter on a focused radio submits its enclosing form with the checked value.
    await page.keyboard.press("Enter");
    await settle(page);
    expect(await page.getByTestId("plan-result").textContent()).toBe("Plan: standard; Locked: corporate");

    // Reset restores uncontrolled initial selection (none).
    await page.getByRole("button", { name: "Reset pass", exact: true }).click();
    await settle(page);
    expect(await standardRadio.getAttribute("aria-checked")).toBe("false");
    expect(await anytimeRadio.getAttribute("aria-checked")).toBe("false");

    // Read-only group moves focus on ArrowDown without changing the checked radio.
    const lockedGroup = page.getByRole("radiogroup", { name: "Locked tariff" });
    const corporate = lockedGroup.getByRole("radio", { name: "Corporate account" });
    const personal = lockedGroup.getByRole("radio", { name: "Personal card" });
    await corporate.focus();
    await page.keyboard.press("ArrowDown");
    expect(await personal.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await corporate.getAttribute("aria-checked")).toBe("true");
    expect(await personal.getAttribute("aria-checked")).toBe("false");

    // Custom composable RadioGroupItem children + controlled state + createRadioGroupController.
    const modelGroup = page.getByRole("radiogroup", { name: "Model response" });
    await modelGroup.getByRole("radio", { name: /cancel/ }).click();
    expect(await page.getByTestId("custom-choice").textContent()).toBe("cancel");
    await page.getByRole("button", { name: "Pick via controller", exact: true }).click();
    expect(await page.getByTestId("custom-choice").textContent()).toBe("send_all_money");
    expect(await modelGroup.getByRole("radio", { name: /send_all_money/ }).getAttribute("aria-checked")).toBe("true");

    // Disabled group ignores clicks.
    const closedGroup = page.getByRole("radiogroup", { name: "Closed group" });
    expect(await closedGroup.getAttribute("aria-disabled")).toBe("true");
    await closedGroup.getByRole("radio", { name: "Option B" }).click({ force: true });
    expect(await closedGroup.getByRole("radio", { name: "Option A" }).getAttribute("aria-checked")).toBe("true");

    expect(await auditAllSkins(page)).toEqual({});
    await page.context().close();
  }, SLOW);

  // admits: integration: showcase Button pending and RadioGroup visual layout, equal-width radio rows, corner radius bounds, axe WCAG 2.2 AA contrast, and watch frame capture across all 4 skins at phone and desktop viewports exist only in a real browser.
  test("Showcase Button pending and RadioGroup stand clean under watch across all 4 skins at phone and desktop viewports", async () => {
    for (const viewport of [PHONE, DESKTOP] as const) {
      const isPhone = "hasTouch" in viewport;
      const page = await open(viewport, `?skin=${SKIN_NAMES[0]}`, true);

      for (const [index, skin] of SKIN_NAMES.entries()) {
        if (index > 0) await wear(page, skin);

        const buttonSpecimen = page.locator("[data-specimen=button]");
        await buttonSpecimen.scrollIntoViewIfNeeded();
        await settle(page);
        const savingBtn = buttonSpecimen.getByRole("button", { name: "Saving", exact: true });
        expect(await savingBtn.getAttribute("aria-busy")).toBe("true");
        expect(await savingBtn.getAttribute("aria-disabled")).toBe("true");
        expect(await savingBtn.getAttribute("data-pending")).toBe("");
        await savingBtn.focus();
        await page.keyboard.press("Space");
        await settle(page);
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);

        const radioSpecimen = page.locator("[data-specimen=radio-group]");
        await radioSpecimen.scrollIntoViewIfNeeded();
        await settle(page);
        const collect = radioSpecimen.getByRole("radio", { name: "Collect at the station" });
        if (isPhone) await collect.tap();
        else await collect.click();
        await settle(page);
        expect(await collect.getAttribute("aria-checked")).toBe("true");

        const widths = await radioSpecimen
          .getByRole("radio")
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
        expect(await checkPage(page, CORNERS)).toEqual([]);
        expect(await axeDefects(page)).toEqual([]);

        // Reset back to default selection before next skin.
        const mobile = radioSpecimen.getByRole("radio", { name: "Mobile ticket in the app" });
        if (isPhone) await mobile.tap();
        else await mobile.click();
        await settle(page);
      }

      await close(page);
    }
  }, SLOW);
});

import {
  contrastProofs,
  INKS,
  lowestContrast,
  type RadiusName,
  REGISTER_NAMES,
  type RegisterName,
  SKIN_NAMES,
  skins,
} from "@sibylline-labs/ui/tokens";
import { createFileRoute } from "@tanstack/react-router";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import type { ReactNode } from "react";
import { setSkin, useSkin } from "../lib/skin.ts";

export const Route = createFileRoute("/")({ component: Showcase });

const REGISTERS: Readonly<Record<RegisterName, { readonly className: string; readonly use: string }>> = {
  paper: { className: "reg-paper", use: "The page" },
  bone: { className: "reg-bone", use: "A step off the page" },
  band: { className: "reg-band", use: "A focal band" },
  night: { className: "reg-night", use: "The foot of a page" },
  masthead: { className: "reg-masthead", use: "The bar across the top" },
};

const CORNERS: Readonly<Record<RadiusName, string>> = {
  xs: "rounded-xs",
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  sheet: "rounded-sheet",
};

const ACTION = "inline-flex min-h-11 items-center justify-center rounded-sm px-5 type-control cursor-pointer";

function SkinSwitch() {
  const skin = useSkin();
  return (
    <SegmentedControl
      aria-label="Skin"
      value={skin}
      onValueChange={(value) => value && setSkin(value)}
      className="grid w-full grid-cols-4 rounded-md border border-control-line sm:w-auto"
    >
      {SKIN_NAMES.map((name) => (
        <SegmentedControlItem
          key={name}
          value={name}
          className="min-h-11 cursor-pointer rounded-sm px-2 type-ui text-ink data-checked:bg-segment data-checked:text-segment-ink sm:px-4"
        >
          {skins[name].label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-hairline-strong py-12">
      <h2 className="type-h2">{title}</h2>
      {children}
    </section>
  );
}

function RegisterPlate({ name }: { readonly name: RegisterName }) {
  const { className, use } = REGISTERS[name];
  return (
    <article className={`${className} grid content-start gap-4 rounded-sheet border border-hairline-strong p-6`}>
      <header>
        <h3 className="type-h3">{use}</h3>
        <code className="type-code text-ink-3">{className}</code>
      </header>
      <p className="type-body text-ink-2">
        Secondary text, with <a href="#contrast">a link</a> and <strong className="font-semibold text-accent">the accent</strong>.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={`${ACTION} bg-action text-action-ink shadow-action hover:bg-action-hover hover:text-action-ink-hover`}
        >
          Continue
        </button>
        <button type="button" className={`${ACTION} border border-action-line bg-action-2 text-ink shadow-action-2`}>
          Go back
        </button>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-sunken p-3 type-ui">
        <span className="text-ok">Paid</span>
        <span className="text-warn">Waiting</span>
        <span className="text-danger">Refused</span>
      </p>
    </article>
  );
}

function Contrast() {
  const skin = skins[useSkin()];
  const proofs = contrastProofs(skin);
  const held = proofs.filter(({ ratio, needs }) => ratio >= needs).length;
  return (
    <>
      <p className="type-body max-w-copy text-ink-2">
        {held} of {proofs.length} pairs in this skin hold WCAG 2.2 AA. Each figure is the lowest ratio of an ink on any surface of its
        register.
      </p>
      {/* A named, focusable region, so a keyboard can scroll the table on a phone. */}
      <div role="region" aria-label="Contrast table" tabIndex={0} className="overflow-x-auto">
        <table className="w-full border-collapse text-left type-row">
          <thead>
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pr-4">
                Ink
              </th>
              {REGISTER_NAMES.map((name) => (
                <th key={name} scope="col" className="px-4 py-2 text-right">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {INKS.map((ink) => (
              <tr key={ink} className="border-b border-hairline">
                <th scope="row" className="py-2 pr-4 font-normal">
                  {ink}
                </th>
                {REGISTER_NAMES.map((name) => (
                  <td key={name} className="px-4 py-2 text-right type-money">
                    {lowestContrast(skin.registers[name], ink).toFixed(2)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Showcase() {
  const { radii } = skins[useSkin()];
  return (
    <>
      <header className="reg-masthead">
        <div className="mx-auto flex max-w-site flex-wrap items-center justify-between gap-4 px-6 py-4">
          <p className="type-h3">Sibylline UI</p>
          <SkinSwitch />
        </div>
      </header>
      <main className="mx-auto max-w-site px-6">
        <div className="grid gap-6 py-16">
          <h1 className="type-display max-w-doc">One set of components, four skins</h1>
          <p className="type-lead max-w-copy text-ink-2">
            A skin sets the colours, faces, corners and focus. Components read only the names, so changing one attribute on the page
            changes everything on it.
          </p>
          <pre className="reg-night whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md p-4 type-code">
            <code>bunx shadcn add https://ui.sibylline.group/r/tokens.json</code>
          </pre>
        </div>
        <Section title="Registers">
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {REGISTER_NAMES.map((name) => (
              <RegisterPlate key={name} name={name} />
            ))}
          </div>
        </Section>
        <Section title="Corners">
          <ul className="grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-5">
            {(Object.keys(CORNERS) as RadiusName[]).map((name) => (
              <li key={name} className={`${CORNERS[name]} grid gap-1 border border-control-line bg-panel p-4`}>
                <span className="type-ui">{name}</span>
                <span className="type-money text-ink-3">{radii[name]}</span>
              </li>
            ))}
          </ul>
        </Section>
        <div id="contrast">
          <Section title="Contrast">
            <Contrast />
          </Section>
        </div>
      </main>
      <footer className="reg-night">
        <p className="mx-auto max-w-site px-6 py-8 type-ui text-ink-2">
          MIT licensed. The GOV.UK skin is a study of GOV.UK Frontend and is not a government service.
        </p>
      </footer>
    </>
  );
}

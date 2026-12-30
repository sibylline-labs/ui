import {
  Button,
  contrastProofs,
  INKS,
  lowestContrast,
  type RadiusName,
  REGISTER_NAMES,
  type RegisterName,
  skins,
  useSkin,
} from "@sibylline-labs/ui";
import { Section } from "./specimen.tsx";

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
        <Button variant="primary">Continue</Button>
        <Button>Go back</Button>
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

export function Tokens() {
  const { radii } = skins[useSkin()];
  return (
    <>
      <Section id="registers" title="Registers">
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {REGISTER_NAMES.map((name) => (
            <RegisterPlate key={name} name={name} />
          ))}
        </div>
      </Section>
      <Section id="corners" title="Corners">
        <ul className="grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-5">
          {(Object.keys(CORNERS) as RadiusName[]).map((name) => (
            <li key={name} className={`${CORNERS[name]} grid gap-1 border border-control-line bg-panel p-4`}>
              <span className="type-ui">{name}</span>
              <span className="type-money text-ink-3">{radii[name]}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="contrast" title="Contrast">
        <Contrast />
      </Section>
    </>
  );
}

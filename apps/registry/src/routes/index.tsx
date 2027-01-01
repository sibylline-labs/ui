import { Badge, CommandPaletteTrigger, CopyButton, NavHeader, SkinSwitcher } from "@sibylline-labs/ui";
import { createFileRoute } from "@tanstack/react-router";
import { version } from "../../../../packages/ui/package.json" with { type: "json" };
import { Actions } from "../showcase/actions.tsx";
import { Fields } from "../showcase/fields.tsx";
import { ShowcasePalette } from "../showcase/palette.tsx";
import { Surfaces } from "../showcase/surfaces.tsx";
import { Tables } from "../showcase/tables.tsx";
import { Tokens } from "../showcase/tokens.tsx";

const PARTS = [
  { href: "#actions", label: "Actions" },
  { href: "#fields", label: "Fields" },
  { href: "#surfaces", label: "Surfaces" },
  { href: "#tables", label: "Tables" },
  { href: "#registers", label: "Registers" },
  { href: "#contrast", label: "Contrast" },
  { href: "#install", label: "Install" },
];

const INSTALL = "bunx shadcn add https://ui.sibylline.group/r/tokens.json";

const Showcase = () => (
  <>
    <div data-specimen="nav-header">
      <NavHeader
        brand={<p className="type-h3 whitespace-nowrap">Sibylline UI</p>}
        items={PARTS}
        actions={
          <>
            <Badge>{version}</Badge>
            <CommandPaletteTrigger compact label="Search this page" />
          </>
        }
        preferences={<SkinSwitcher label="Skin" inUrl className="lg:w-88" />}
      />
    </div>
    <main className="mx-auto max-w-site px-4 sm:px-6">
      <div className="grid gap-6 py-12 sm:py-16">
        <h1 className="type-display max-w-doc text-balance">One set of components, four skins</h1>
        <p className="type-lead max-w-copy text-ink-2">
          A skin sets the colours, faces, corners and focus. Components read only the names, so changing one attribute on the page changes
          everything on it.
        </p>
        <div data-specimen="skin-switcher" className="max-w-copy">
          <SkinSwitcher label="Skin of this page" inUrl />
        </div>
        <pre id="install" className="reg-night scroll-mt-24 whitespace-pre-wrap rounded-md p-4 type-code [overflow-wrap:anywhere]">
          <code>{INSTALL}</code>
        </pre>
        <div>
          <CopyButton text={INSTALL} aria-label="Copy install command">Copy</CopyButton>
        </div>
      </div>
      <Actions />
      <Fields />
      <Surfaces />
      <Tables />
      <Tokens />
    </main>
    <footer className="reg-night">
      <p className="mx-auto max-w-site px-4 py-8 type-ui text-ink-2 sm:px-6">
        MIT licensed. The GOV.UK skin is a study of GOV.UK Frontend and is not a government service.
      </p>
    </footer>
    <ShowcasePalette parts={PARTS} />
  </>
);

export const Route = createFileRoute("/")({ component: Showcase });

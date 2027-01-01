/**
 * Writes `src/registry.gen.json`: the shadcn items the Worker serves under `/r/`. Each component, and each file a component
 * shares, is one item. What an item depends on is read from its imports, so it cannot fall out of step with the source.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import manifest from "../../../packages/ui/package.json" with { type: "json" };
import { FACES } from "../../../packages/ui/src/fonts/index.ts";
import { SKIN_NAMES, skins, themeCss, tokensCss } from "../../../packages/ui/src/tokens/index.ts";

export const HOME = "https://ui.sibylline.group";
const SOURCE = resolve(import.meta.dir, "../../../packages/ui/src");
const OUT = resolve(import.meta.dir, "../src/registry.gen.json");
const TOKENS_CSS = "~/styles/sibylline-tokens.css";
const FONTS_CSS = "~/styles/sibylline-fonts.css";

export interface RegistryItem {
  readonly name: string;
  readonly type: "registry:ui" | "registry:lib" | "registry:file";
  readonly title: string;
  readonly description: string;
  readonly dependencies?: readonly string[];
  readonly registryDependencies?: readonly string[];
  readonly docs?: string;
  readonly files: readonly [{ readonly path: string; readonly type: string; readonly target?: string; readonly content: string }];
}

/** What a component is for. A component with no line here stops the build. */
export const COMPONENTS: Readonly<Record<string, string>> = {
  "armed-interlock": "Two presses, in two places, for something that cannot be undone.",
  badge: "A code, a count or a class, beside the thing it describes.",
  band: "One step of a page, edge to edge on its own register.",
  banner: "A line across the top of a page: a crimson demonstrator notice, or a service's phase.",
  button: "Primary, secondary, ghost and danger, with a pending state from a prop or a handler that returns a promise.",
  card: "A sheet on the page, on a panel or on any register.",
  checkbox: "Something to agree to or include, with its label and description.",
  combobox: "Autocomplete over thousands of options by name or code. A sheet on a small touch screen.",
  "command-palette": "Every command in the app, a few keys away: ranked by use, with pages, pins and an Action Panel.",
  "copy-button": "Copies text and says how it went, without changing size.",
  "data-table": "A list of records on TanStack Table: sorts, searches, filters, pages, selects and opens.",
  dialog: "A question the page waits on.",
  disclosure: "Detail most people can skip, which the browser's own find can still open.",
  field: "Names a control, describes it, and says what is wrong with it. Fields in a row share their lines.",
  input: "One line of text.",
  "ledger-row": "Rows of terms and money, with a total that rules off when it settles.",
  "metric-strip": "Figures side by side, on one baseline at every width.",
  "nav-header": "A masthead whose links move into a sheet below desktop width, with optional quiet items and a router link slot.",
  popover: "Rich interactive content in a floating panel anchored to its trigger or a custom target.",
  "radio-group": "One of a list of long-row choices, with optional descriptions and hints, or custom rows.",
  "row-menu": "What can be done to one row, behind one quiet button.",
  seal: "A rosette drawn from a receipt's id, to compare by eye.",
  "segmented-control": "One of a few options, in equal columns that never wrap.",
  select: "One of a short list.",
  sheet: "A panel from the right, the left or the bottom, modal over the page or non-modal beside it.",
  "skin-switcher": "Switches and saves the page's skin.",
  status: "Where something stands: a word, and a mark whose shape repeats it.",
  switch: "A setting that takes effect at once.",
  table: "Rows and columns on shared lines, which stack where there is no room for columns.",
  tabs: "Panels, one at a time.",
  textarea: "Several lines of text.",
  toaster: "Where toast() shows.",
  tooltip: "A short label or hint on hover and keyboard focus, grouped without a provider.",
};

/** Files that components share, by path. A shared file with no line here stops the build. */
const SHARED: Readonly<Record<string, readonly [name: string, description: string]>> = {
  "cn.ts": ["sibylline-cn", "Joins classes, knowing the theme's own names."],
  "command-store.ts": ["sibylline-command", "The one palette of an app: its commands, its pages, and how they are ranked, pinned and remembered."],
  "control.ts": ["sibylline-control", "The one look of a field, its list and its options."],
  "interlock.ts": ["sibylline-interlock", "The behaviour of the two-step guard."],
  "match.ts": ["sibylline-match", "Which options a query finds, best first."],
  "meta.ts": ["sibylline-meta", "The head of a page: its title, social card, canonical address, viewport and icons."],
  "seal.ts": ["sibylline-seal", "Draws a rosette or single band of lace from an id."],
  "skin.ts": ["sibylline-skin", "Reads, applies and saves the page's skin."],
  "small-touch.ts": ["sibylline-small-touch", "Whether this is a small touch screen, where a keyboard takes half the page."],
  "table-model.ts": ["sibylline-table-model", "What every data table shares: its features, its search and its column settings."],
  "tokens/scale.ts": ["sibylline-scale", "The names and values of the type, corner, shadow and time scales."],
  "tokens/skin.ts": ["sibylline-register", "The types of a skin and its registers."],
  "tokens/skins/names.ts": ["sibylline-skin-names", "The four skins by name."],
};

const url = (name: string): string => `${HOME}/r/${name}.json`;
const title = (name: string): string => name.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());

function known<T>(table: Readonly<Record<string, T>>, key: string): T {
  const found = table[key];
  if (found === undefined) throw new Error(`${key} is not described in apps/registry/scripts/registry.ts`);
  return found;
}

/** A source file's item name, and the folder of the reader's app it goes to. */
function place(path: string): { readonly name: string; readonly folder: "ui" | "lib"; readonly description: string } {
  if (path.startsWith("components/")) {
    const name = basename(path, ".tsx");
    return { name, folder: "ui", description: known(COMPONENTS, name) };
  }
  const [name, description] = known(SHARED, path);
  return { name, folder: "lib", description };
}

/** `@ui-sdk/react/button` is the package `@ui-sdk/react`, at the version this repo tests with. */
function npm(specifier: string): string[] {
  const name = specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
  if (name === "react") return [];
  const version = known<string>({ ...manifest.peerDependencies, ...manifest.dependencies }, name);
  // `@ui-sdk/react` has the core as a peer.
  return [`${name}@${version}`, ...(name === "@ui-sdk/react" ? [`@ui-sdk/core@${manifest.dependencies["@ui-sdk/core"]}`] : [])];
}

function sourceItem(path: string): RegistryItem {
  const { name, folder, description } = place(path);
  const packages = new Set<string>();
  const items = new Set<string>(folder === "ui" ? [url("tokens")] : []);
  // shadcn rewrites `@/registry/…/ui/` and `/lib/` to the aliases in the reader's components.json.
  const content = readFileSync(join(SOURCE, path), "utf8").replace(/(\bfrom )"([^"]+)"/g, (_, from: string, specifier: string) => {
    if (!specifier.startsWith(".")) {
      for (const one of npm(specifier)) packages.add(one);
      return `${from}"${specifier}"`;
    }
    const target = place(relative(SOURCE, resolve(SOURCE, dirname(path), specifier)));
    items.add(url(target.name));
    return `${from}"@/registry/sibylline/${target.folder}/${target.name}"`;
  });
  const type = `registry:${folder}` as const;
  return {
    name,
    type,
    title: title(name),
    description,
    dependencies: [...packages].toSorted(),
    registryDependencies: [...items].toSorted(),
    files: [{ path: `registry/sibylline/${folder}/${name}${path.endsWith(".tsx") ? ".tsx" : ".ts"}`, type, content }],
  };
}

const base = readFileSync(join(SOURCE, "styles/base.css"), "utf8");
const DOCS = `The tokens are in styles/sibylline-tokens.css, at the root of your project. In your stylesheet, before anything else:
  @import "@ui-sdk/core/layer.css";
  @import "tailwindcss";
  @import "<the way there>/styles/sibylline-tokens.css";
Then remove the :root, .dark and @theme inline blocks that shadcn wrote, because these tokens take their place.`;

const sheet = (name: string, heading: string, description: string, css: string): RegistryItem => ({
  name,
  type: "registry:file",
  title: heading,
  description,
  dependencies: [`@ui-sdk/core@${manifest.dependencies["@ui-sdk/core"]}`],
  docs: DOCS,
  files: [{ path: `registry/${name}.css`, type: "registry:file", target: TOKENS_CSS, content: css + themeCss() + base }],
});

const FONT_DOCS = `The faces are in styles/sibylline-fonts.css, with their bytes inside it, so nothing is fetched from another host.
In your stylesheet, after the tokens:
  @import "<the way there>/styles/sibylline-fonts.css";
A page whose Content-Security-Policy sets font-src 'self' without data: needs the files served from your own origin instead.`;

/** The three faces the tokens name, as one stylesheet with each file inside it, and each licence ahead of them. */
function fontsItem(): RegistryItem {
  const folder = join(SOURCE, "fonts");
  const licences = readdirSync(folder)
    .filter((file) => file.startsWith("OFL-"))
    .toSorted()
    .map((file) => readFileSync(join(folder, file), "utf8").trim())
    .join("\n\n");
  const faces = FACES.map(
    ({ family, file, weight, style }) =>
      `@font-face {\n  font-family: "${family}";\n  src: url("data:font/woff2;base64,${readFileSync(join(folder, file)).toString("base64")}") format("woff2");\n  font-weight: ${weight};\n  font-style: ${style};\n  font-display: swap;\n}\n`,
  );
  const css = [`/*\nDM Sans, Playfair Display and JetBrains Mono, under the SIL Open Font License 1.1.\n\n${licences}\n*/\n`, ...faces, readFileSync(join(folder, "fallback.css"), "utf8")].join("\n");
  return {
    name: "fonts",
    type: "registry:file",
    title: "Fonts",
    description: "DM Sans, Playfair Display and JetBrains Mono, self-hosted under the SIL Open Font License, with metric-matched fallbacks.",
    docs: FONT_DOCS,
    files: [{ path: "registry/fonts.css", type: "registry:file", target: FONTS_CSS, content: css }],
  };
}

export const registryItems = (): RegistryItem[] => [
  sheet(
    "tokens",
    "Tokens, every skin",
    "The registers, type roles and Tailwind v4 theme of all four skins, switched by data-skin on the html element.",
    tokensCss(),
  ),
  fontsItem(),
  ...SKIN_NAMES.map((name) =>
    sheet(
      `skin-${name}`,
      `${skins[name].label} skin`,
      `The ${skins[name].label} skin alone, applied with no attribute on the page.`,
      tokensCss({ root: name, include: [name] }),
    ),
  ),
  ...readdirSync(join(SOURCE, "components"))
    .filter((file) => file.endsWith(".tsx"))
    .toSorted()
    .map((file) => sourceItem(`components/${file}`)),
  ...Object.keys(SHARED).map(sourceItem),
];

if (import.meta.main) writeFileSync(OUT, `${JSON.stringify(registryItems(), null, 1)}\n`);

/** Turns the skins into CSS. `bun run build` writes both sheets, and a test fails when a committed one is stale. */
import { durations, easings, shadows, type TypeRole, typeRoles, widths } from "./scale.ts";
import { type Register, REGISTER_NAMES, type RegisterName, type Skin } from "./skin.ts";
import { DEFAULT_SKIN, SKIN_NAMES, type SkinName, skins } from "./skins/index.ts";

const HEADER = "/* Written by `bun run build` from src/tokens. Do not edit. */\n";

const declare = (prefix: string, values: object): string[] => Object.entries(values).map(([name, value]) => `--${prefix}${name}: ${value};`);

const block = (selector: string, lines: readonly string[]): string => `${selector} {\n${lines.map((line) => `  ${line}`).join("\n")}\n}\n`;

/** The class that puts an element on a register. `reg-teal` is the older name of the band, and stays valid. */
export const registerClasses = (name: RegisterName): string[] => (name === "band" ? [".reg-band", ".reg-teal"] : [`.reg-${name}`]);
const ALL_CLASSES = REGISTER_NAMES.flatMap(registerClasses);

const colours = ({ scheme, ...values }: Register): string[] => [`--scheme: ${scheme};`, ...declare("color-", values)];

const typeVars = (roles: Readonly<Record<string, Partial<TypeRole>>>): string[] =>
  Object.entries(roles).flatMap(([name, { size, leading, tracking, weight }]) => [
    ...(size === undefined ? [] : [`--text-${name}: ${size};`]),
    ...(leading === undefined ? [] : [`--text-${name}--line-height: ${leading};`]),
    ...(tracking === undefined ? [] : [`--text-${name}--letter-spacing: ${tracking};`]),
    ...(weight === undefined ? [] : [`--text-${name}--font-weight: ${weight};`]),
  ]);

const merged = (skin: Skin): Record<string, TypeRole> =>
  Object.fromEntries(Object.entries(typeRoles).map(([name, role]) => [name, { ...role, ...skin.type?.[name as keyof typeof typeRoles] }]));

/** What a skin sets once, on the root. Every skin sets all of it, so nothing is left over from the skin before. */
const constants = (skin: Skin): string[] => [
  ...declare("mark-", skin.marks),
  ...declare("font-", skin.fonts),
  ...declare("radius-", skin.radii),
  ...declare("", skin.shape),
  ...typeVars(merged(skin)),
];

/**
 * One skin's rules. `root` is the selector it answers to: `:root` for the skin a page starts in, and `:root[data-skin="…"]`
 * for one that is switched on. `data-theme` on the root element is for a person or a host that asks for dark: it is the
 * register the skin names as its `dark`.
 */
function skinCss(root: string, skin: Skin): string {
  const { registers } = skin;
  const dark = colours(registers[skin.dark]);
  const within = root === ":root" ? "" : `${root} `;
  return [
    block(root, constants(skin)),
    ...REGISTER_NAMES.map((name) =>
      block([...(name === "paper" ? [root] : []), ...registerClasses(name).map((one) => `${within}${one}`)].join(",\n"), colours(registers[name])),
    ),
    block(`${root}[data-theme="dark"]`, dark),
    `@media (prefers-color-scheme: dark) {\n${block(`${root}[data-theme="system"]`, dark)}}\n`,
    registers.paper.focus === registers.paper["focus-ink"]
      ? ""
      : // Outside any layer, or a button's own shadow utility would replace the half of the ring that holds 3:1.
        block(`${within}:focus-visible`, ["box-shadow: inset 0 0 0 2px var(--color-focus-ink);"]),
  ].join("");
}

const roleClass = ([name, { font }]: [string, TypeRole]): string =>
  block(`.type-${name}`, [
    `font-family: var(--font-${font});`,
    `font-size: var(--text-${name});`,
    `font-weight: var(--text-${name}--font-weight);`,
    `line-height: var(--text-${name}--line-height);`,
    `letter-spacing: var(--text-${name}--letter-spacing);`,
    ...(name === "eyebrow" ? ["text-transform: var(--eyebrow-case);"] : []),
  ]);

export interface TokensOptions {
  /** The skins the sheet can switch between. A card that is only ever one skin names that one. */
  readonly include?: readonly SkinName[];
  /** The skin of a page whose `<html>` names none. */
  readonly root?: SkinName;
}

/** The custom properties of each skin and register, and a class for each type role. */
export function tokensCss({ include = SKIN_NAMES, root = DEFAULT_SKIN }: TokensOptions = {}): string {
  return [
    HEADER,
    block(":root", [...declare("ease-", easings), ...declare("time-", durations), ...declare("container-", widths)]),
    skinCss(":root", skins[root]),
    ...include.filter((name) => name !== root).map((name) => skinCss(`:root[data-skin="${name}"]`, skins[name])),
    "/* A property resolves where it is declared, so each register resolves its own shadows. */\n",
    block([":root", ...ALL_CLASSES].join(",\n"), declare("elevation-", shadows)),
    block(ALL_CLASSES.join(",\n"), ["color-scheme: var(--scheme);"]),
    `@layer components {\n${Object.entries<TypeRole>(typeRoles).map(roleClass).join("")}}\n`,
  ].join("");
}

/** Colours a utility may use for anything. The rest are only ever read by a shadow or a ring. */
export const PRIVATE_REGISTER_TOKENS = ["scheme", "fall", "fall-near"] as const;
const PRIVATE_SET: ReadonlySet<string> = new Set(PRIVATE_REGISTER_TOKENS);

/** shadcn's names for the same colours, so a component it adds lands on the register it is placed in. */
export const SHADCN_ALIASES = {
  background: "ground",
  foreground: "ink",
  card: "panel",
  "card-foreground": "ink",
  popover: "raised",
  "popover-foreground": "ink",
  primary: "action",
  "primary-foreground": "action-ink",
  secondary: "sunken",
  "secondary-foreground": "ink",
  muted: "sunken",
  "muted-foreground": "ink-3",
  "accent-foreground": "ground",
  destructive: "danger",
  border: "hairline",
  input: "control-line",
  ring: "focus",
} as const;

/** What a mark may colour. Kept out of `--color-*`, so Tailwind makes `bg-mark-primary` and never `text-mark-primary`. */
export const MARK_FILL_PROPERTIES = ["background-color", "fill", "stroke", "border-color"] as const;

/** Tailwind's own values for these are gone, so a class outside the system styles nothing. */
export const CLEARED_NAMESPACES = ["color", "text", "font", "radius", "ease", "shadow", "inset-shadow", "drop-shadow", "text-shadow"] as const;

/** The widths a table can keep its columns from. In a narrower box its rows stack. */
const STACKS = { md: "28rem", "2xl": "42rem", "3xl": "48rem", "4xl": "56rem" } as const;

/** `columns:` styles a part of a table while its columns are side by side, by the width of the box around the table. */
const COLUMNS = [
  "@custom-variant columns {",
  ...Object.entries(STACKS).map(([name, width]) => `  @container (width >= ${width}) {\n    &:where([data-stack="${name}"] *) {\n      @slot;\n    }\n  }`),
  '  &:where([data-stack="never"] *) {\n    @slot;\n  }',
  "}\n",
].join("\n");

/**
 * The Tailwind theme. The plain block holds the default skin's values and compiles to `var(--name)`, which a skin or a
 * register then declares again. The inline block is for names that differ from the property they read, and for shadows,
 * whose value Tailwind would otherwise copy into the utility.
 */
export function themeCss(): string {
  const skin = skins[DEFAULT_SKIN];
  const usable = Object.fromEntries(Object.entries(skin.registers.paper).filter(([name]) => !PRIVATE_SET.has(name)));
  return [
    HEADER,
    block("@theme", [
      ...CLEARED_NAMESPACES.map((namespace) => `--${namespace}-*: initial;`),
      ...declare("color-", usable),
      ...declare("font-", skin.fonts),
      ...declare("radius-", skin.radii),
      ...declare("ease-", easings),
      ...declare("container-", widths),
      ...typeVars(merged(skin)),
    ]),
    block("@theme inline", [
      ...Object.entries(SHADCN_ALIASES).map(([name, token]) => `--color-${name}: var(--color-${token});`),
      ...MARK_FILL_PROPERTIES.flatMap((namespace) => Object.keys(skin.marks).map((name) => `--${namespace}-mark-${name}: var(--mark-${name});`)),
      ...Object.keys(shadows).map((name) => `--shadow-${name}: var(--elevation-${name});`),
      "--shadow-action: var(--action-shadow);",
      "--shadow-action-2: var(--action-2-shadow);",
    ]),
    COLUMNS,
  ].join("");
}

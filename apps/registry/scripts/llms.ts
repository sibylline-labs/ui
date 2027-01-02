/**
 * Writes `src/llms.gen.txt`: the machine-generated design-system contract served at `/llms.txt`.
 * Derived from typed token sources, `COMPONENTS`, package metadata, and `rules/*.yml`.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import manifest from "../../../packages/ui/package.json" with { type: "json" };
import {
  CLEARED_NAMESPACES,
  MARK_FILL_PROPERTIES,
  PRIVATE_REGISTER_TOKENS,
  registerClasses,
  SHADCN_ALIASES,
} from "../../../packages/ui/src/tokens/css.ts";
import { AA, contrastProofs, INKS, SECONDARY_SURFACE, SURFACES } from "../../../packages/ui/src/tokens/proofs.ts";
import { durations, easings, radii, shadows, type TypeRole, typeRoles, widths } from "../../../packages/ui/src/tokens/scale.ts";
import { REGISTER_NAMES } from "../../../packages/ui/src/tokens/skin.ts";
import { DEFAULT_SKIN, SKIN_LABELS, SKIN_NAMES, skins } from "../../../packages/ui/src/tokens/skins/index.ts";
import { COMPONENTS, HOME } from "./registry.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const COMPONENTS_DIR = join(ROOT, "packages/ui/src/components");
const RULES_DIR = join(ROOT, "rules");

export const LLMS_OUT = resolve(import.meta.dir, "../src/llms.gen.txt");

interface ParsedRuleDoc {
  readonly id?: unknown;
  readonly language?: unknown;
  readonly severity?: unknown;
  readonly message?: unknown;
  readonly note?: unknown;
}

interface RuleSummary {
  readonly id: string;
  readonly languages: string[];
  readonly message: string;
  note: string | undefined;
}

const asciiSort = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const code = (value: string): string => `\`${value}\``;
const codeList = (values: readonly string[]): string => values.map(code).join(", ");

function componentEntries(): readonly (readonly [string, string])[] {
  const files = readdirSync(COMPONENTS_DIR)
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => basename(file, ".tsx"))
    .toSorted(asciiSort);
  const fileSet = new Set(files);
  const orphan = Object.keys(COMPONENTS)
    .filter((name) => !fileSet.has(name))
    .toSorted(asciiSort);
  if (orphan.length > 0) {
    throw new Error(`COMPONENTS entries without source files: ${orphan.join(", ")}`);
  }
  return files.map((name) => {
    const description = COMPONENTS[name];
    if (description === undefined) {
      throw new Error(`${name} is not described in apps/registry/scripts/registry.ts`);
    }
    return [name, description] as const;
  });
}

function readRuleSummaries(): readonly RuleSummary[] {
  const files = readdirSync(RULES_DIR)
    .filter((file) => /\.ya?ml$/i.test(file))
    .toSorted(asciiSort);
  const grouped = new Map<string, RuleSummary>();
  for (const file of files) {
    const parsed = Bun.YAML.parse(readFileSync(join(RULES_DIR, file), "utf8")) as ParsedRuleDoc | ParsedRuleDoc[] | null;
    const docs = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    for (const doc of docs) {
      if (typeof doc.id !== "string" || typeof doc.language !== "string" || typeof doc.message !== "string") continue;
      const baseId = doc.id.replace(/-(ts|css)$/, "");
      const key = `${baseId}\0${doc.message}`;
      const note = typeof doc.note === "string" && doc.note.trim() !== "" ? doc.note.trim() : undefined;
      const existing = grouped.get(key);
      if (existing) {
        if (!existing.languages.includes(doc.language)) existing.languages.push(doc.language);
        if (existing.note === undefined && note !== undefined) existing.note = note;
      } else {
        grouped.set(key, { id: doc.id, languages: [doc.language], message: doc.message.trim(), note });
      }
    }
  }
  return [...grouped.values()];
}

export function llmsTxt(): string {
  const scope = manifest.name.split("/")[0] ?? manifest.name;
  const defaultSkin = skins[DEFAULT_SKIN];
  const excludedTokens = new Set<string>([...PRIVATE_REGISTER_TOKENS, ...SURFACES, ...INKS]);
  const otherRegisterTokens = Object.keys(defaultSkin.registers.paper).filter((token) => !excludedTokens.has(token));
  const markTokens = Object.keys(defaultSkin.marks).map((name) => `mark-${name}`);
  const fontNames = Object.keys(defaultSkin.fonts);
  const actionShadows = Object.keys(defaultSkin.shape)
    .filter((key) => key.endsWith("-shadow"))
    .map((key) => key.slice(0, -"-shadow".length));
  const shadowNames = [...Object.keys(shadows), ...actionShadows];
  const proofCounts = SKIN_NAMES.map((name) => `${name}=${contrastProofs(skins[name]).length}`).join(", ");
  const components = componentEntries();
  const rules = readRuleSummaries();

  const lines: string[] = [
    `# ${manifest.name}`,
    "",
    `> ${manifest.description}`,
    "",
    `- Homepage: ${manifest.homepage}`,
    `- Registry index: ${HOME}/r/registry.json`,
    `- Registry item: ${HOME}/r/{name}.json`,
    `- Install tokens: \`bunx shadcn add ${HOME}/r/tokens.json\``,
    `- Install fonts: \`bunx shadcn add ${HOME}/r/fonts.json\``,
    `- Install component: \`bunx shadcn add ${scope}/{name}\``,
    "",
    "## Skins (`data-skin`)",
    "",
    ...SKIN_NAMES.map((name) => {
      const def = name === DEFAULT_SKIN ? ", default" : "";
      return `- ${code(name)} (${SKIN_LABELS[name]}${def}; \`dark\`: ${code(skins[name].dark)}; item: ${code(`${HOME}/r/skin-${name}.json`)})`;
    }),
    "",
    "## Registers",
    "",
    ...REGISTER_NAMES.map((name) => {
      const classNames = codeList(registerClasses(name));
      const schemes = SKIN_NAMES.map((skin) => `${skin}=${skins[skin].registers[name].scheme}`).join(", ");
      return `- ${code(name)} (${classNames}): ${schemes}`;
    }),
    "",
    "## Semantic Tokens",
    "",
    `- Surfaces (\`bg-*\`, \`--color-*\`): ${codeList(SURFACES)}`,
    `- Inks (\`text-*\`, \`--color-*\`): ${codeList(INKS)}`,
    `- Lines, actions & states (\`--color-*\`): ${codeList(otherRegisterTokens)}`,
    `- Brand marks (\`--mark-*\`; ${codeList(MARK_FILL_PROPERTIES)}): ${codeList(markTokens)}`,
    `- shadcn aliases (\`--color-*\`): ${Object.entries(SHADCN_ALIASES)
      .map(([alias, token]) => code(`${alias}=${token}`))
      .join(", ")}`,
    `- Contrast proofs (WCAG 2.2 AA): text >= ${code(`${AA.text}:1`)}, edge >= ${code(`${AA.edge}:1`)}, secondary surface >= ${code(`${SECONDARY_SURFACE}:1`)} (${proofCounts})`,
    "",
    "## Typography",
    "",
    `- Fonts (\`font-*\`, \`--font-*\`): ${codeList(fontNames)}`,
    ...(Object.entries(typeRoles) as [string, TypeRole][]).map(
      ([name, role]) =>
        `- ${code(name)} (${code(`.type-${name}`)}, ${code(`text-${name}`)}): font=${code(role.font)}, size=${code(role.size)}, leading=${code(String(role.leading))}, tracking=${code(role.tracking)}, weight=${code(String(role.weight))}`,
    ),
    "",
    "## Scales",
    "",
    `- Radii (\`rounded-*\`, \`--radius-*\`): ${Object.entries(radii)
      .map(([name, value]) => `${code(name)} (${code(value)})`)
      .join(", ")}`,
    `- Shadows (\`shadow-*\`): ${codeList(shadowNames)}`,
    `- Easings (\`ease-*\`, \`--ease-*\`): ${Object.entries(easings)
      .map(([name, value]) => `${code(name)} (${code(value)})`)
      .join(", ")}`,
    `- Durations (\`--time-*\`): ${Object.entries(durations)
      .map(([name, value]) => `${code(name)} (${code(value)})`)
      .join(", ")}`,
    `- Container widths (\`max-w-*\`, \`--container-*\`): ${Object.entries(widths)
      .map(([name, value]) => `${code(name)} (${code(value)})`)
      .join(", ")}`,
    "",
    "## Components",
    "",
    ...components.map(([name, description]) => `- ${code(name)}: ${description} (${code(`${HOME}/r/${name}.json`)})`),
    "",
    "## Forbidden Patterns",
    "",
    `- Cleared Tailwind v4 namespaces (\`--*-*: initial\`): ${codeList(CLEARED_NAMESPACES)}`,
    ...rules.map((rule) => {
      const langs = codeList(rule.languages);
      const suffix = rule.note ? ` ${rule.note}` : "";
      return `- ${code(rule.id)} (${langs}): ${rule.message}${suffix}`;
    }),
    "",
  ];

  return lines.join("\n");
}

if (import.meta.main) writeFileSync(LLMS_OUT, llmsTxt());

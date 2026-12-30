import { expect, test } from "bun:test";
import { basename, dirname, join } from "node:path";
import { compile } from "tailwindcss";
import { generated } from "../scripts/build.ts";
import { cn } from "../src/index.ts";

const SRC = join(import.meta.dir, "../src");

// admits: integration: the sheets are committed, and go stale when a token changes and `bun run build` is not run.
test("the committed sheets are what the tokens build", async () => {
  for (const [path, css] of Object.entries(generated())) {
    expect({ file: basename(path), fresh: (await Bun.file(path).text()) === css }).toEqual({ file: basename(path), fresh: true });
  }
});

/** Reads what `tailwind.css` imports, as Tailwind's Vite plugin does. */
async function loadStylesheet(id: string, base: string) {
  const path = id.startsWith(".") ? join(base, id) : Bun.resolveSync(id === "tailwindcss" ? "tailwindcss/index.css" : id, SRC);
  return { path, base: dirname(path), content: await Bun.file(path).text() };
}

async function makes(utility: string): Promise<string> {
  const { build } = await compile('@import "./tailwind.css";', { base: SRC, loadStylesheet });
  const before = build([]);
  const after = build([utility]);
  return before === after ? "" : after;
}

const OUTSIDE = ["bg-blue-500", "text-sm", "shadow-lg", "rounded-xl", "rounded-3xl", "font-serif", "text-mark-primary"];

// admits: integration: how Tailwind treats a cleared namespace is its own behaviour, and an upgrade can change it.
test.each(OUTSIDE)("%s styles nothing", async (utility) => expect(await makes(utility)).toBe(""));

const FOLLOWS = [
  ["bg-ground", "background-color: var(--color-ground)"],
  ["text-ink-2", "color: var(--color-ink-2)"],
  ["bg-primary", "background-color: var(--color-action)"],
  ["bg-mark-primary", "background-color: var(--mark-primary)"],
  ["rounded-sm", "border-radius: var(--radius-sm)"],
  ["rounded-sheet", "border-radius: var(--radius-sheet)"],
  ["font-display", "font-family: var(--font-display)"],
  ["text-h2", "font-size: var(--text-h2)"],
  ["shadow-action", "--tw-shadow: var(--action-shadow)"],
  ["max-w-site", "max-width: var(--container-site)"],
] as const;

// admits: integration: a utility that Tailwind compiled to a copied value would ignore the skin switch.
test.each(FOLLOWS)("%s reads the skin's property", async (utility, declaration) => expect(await makes(utility)).toContain(declaration));

// admits: integration: tailwind-merge takes a `text-` name it does not know for a colour, and drops the size beside it.
test("cn keeps a role beside a colour, and the last of two that clash", () => {
  expect(cn("text-ui text-ink", "text-accent")).toBe("text-ui text-accent");
  expect(cn("text-ui", "text-lead")).toBe("text-lead");
  expect(cn("shadow-panel rounded-lg", "shadow-action rounded-sheet")).toBe("shadow-action rounded-sheet");
});

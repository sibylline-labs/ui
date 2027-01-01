/** `bun run build`: writes the generated sheets, then `dist/`, which mirrors `src/` with the TypeScript compiled and ships the exported `ast-grep` rules. */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { themeCss, tokensCss } from "../src/tokens/css.ts";

const ROOT = join(import.meta.dir, "..");
const REPO_ROOT = join(ROOT, "../..");
const TOKENS = join(ROOT, "src/tokens");

/** Static `ast-grep` rule files shipped under `dist/rules/`. */
export const RULE_FILES = ["no-pill-controls.yml", "no-off-system-styles.yml"] as const;

/** Each generated file and what it should hold. */
export const generated = (): Readonly<Record<string, string>> => ({
  [join(TOKENS, "tokens.gen.css")]: tokensCss(),
  [join(TOKENS, "theme.gen.css")]: themeCss(),
});

if (import.meta.main) {
  await Promise.all(Object.entries(generated()).map(([path, css]) => Bun.write(path, css)));
  rmSync(join(ROOT, "dist"), { recursive: true, force: true });
  const { status } = spawnSync("bunx", ["tsc", "-p", "tsconfig.build.json"], { cwd: ROOT, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
  cpSync(join(ROOT, "src"), join(ROOT, "dist"), { recursive: true, filter: (path) => !/\.tsx?$/.test(path) });
  mkdirSync(join(ROOT, "dist/rules"), { recursive: true });
  for (const file of RULE_FILES) {
    cpSync(join(REPO_ROOT, "rules", file), join(ROOT, "dist/rules", file));
  }
}

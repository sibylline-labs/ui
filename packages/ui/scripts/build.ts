/** `bun run build`: writes the generated sheets, then `dist/`, which mirrors `src/` with the TypeScript compiled. */
import { spawnSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { themeCss, tokensCss } from "../src/tokens/css.ts";

const ROOT = join(import.meta.dir, "..");
const TOKENS = join(ROOT, "src/tokens");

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
}

/** `bun run ci`: every gate a change must pass, in order, stopping at the first that fails. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const ROOT = `${import.meta.dir}/..`;

const RETIRED = /(^|\/)(wrangler\.(toml|jsonc?)|eris\.(ya?ml|config\.ts)|pragma(\.boundaries)?\.ya?ml)$|(^|\/)\.wrangler/i;
const PRIVATE_PATH = /(^|\/)thoughts\//;
/** Written in parts, so this file passes its own scan. */
const PRIVATE_TEXT: readonly (readonly [string, RegExp])[] = [
  ["tracker key", new RegExp(`\\b(${["SKW", "FLUID", "ENG", "HYP", "SDK"].join("|")})-\\d+\\b`)],
  ["planning path", new RegExp(["thoughts", "shared"].join("/"))],
  ["Cloudflare account id", /account_?id\W{1,5}[0-9a-f]{32}\b/i],
  ["home directory", new RegExp(`/${"Users"}/[a-z]`)],
];

/** Every file git tracks or would track, so an ignored build output is never scanned. */
function files(): string[] {
  const { stdout, status } = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
  if (status !== 0) throw new Error("git ls-files failed, so the public scrub cannot run");
  return stdout.split("\0").filter((path) => path !== "" && existsSync(`${ROOT}/${path}`));
}

function scrub(): string[] {
  return files().flatMap((path) => {
    const named = [
      ...(RETIRED.test(path) ? [`${path}: retired config (use pragma.ts and cloudflare.config.ts)`] : []),
      ...(PRIVATE_PATH.test(path) ? [`${path}: private planning directory`] : []),
    ];
    if (path.endsWith(".woff2") || path === "bun.lock") return named;
    const text = readFileSync(`${ROOT}/${path}`, "utf8");
    return [...named, ...PRIVATE_TEXT.filter(([, pattern]) => pattern.test(text)).map(([what]) => `${path}: ${what}`)];
  });
}

function step(name: string, ...command: [string, ...string[]]): void {
  console.log(`==> ${name}`);
  const { status } = spawnSync(command[0], command.slice(1), { stdio: "inherit", cwd: ROOT });
  if (status !== 0) {
    console.error(`FAIL: ${name} exited ${status ?? "on a signal"}`);
    process.exit(status ?? 1);
  }
}

console.log("==> public-scrub");
const leaks = scrub();
if (leaks.length > 0) {
  for (const leak of leaks) console.error(`  FAIL: ${leak}`);
  process.exit(1);
}

step("ast-grep", "ast-grep", "scan");
step("ast-grep-tests", "ast-grep", "test", "--skip-snapshot-tests");
step("oxlint", "bunx", "oxlint", "--deny-warnings");
step("pragma-lint", "bunx", "pragma", "lint", ".", "--strict");
// Before the build, which would rewrite a stale sheet and hide it.
step("generated-sheets", "bun", "test", "packages/ui/test/tokens.test.ts");
step("build", "bun", "run", "build");
step("cf-build", "bun", "run", "--cwd", "apps/registry", "build");
step("typecheck", "bunx", "tsc", "--noEmit");
// With a browser, so no more pages at once than a small runner can hold.
step("test", "bun", "test", "--max-concurrency", "3", "packages", "apps");
console.log("ALL CI GATES PASSED");

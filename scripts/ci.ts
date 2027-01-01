/**
 * Unified CI pipeline: `bun scripts/ci.ts [--all | --only <gate,...> | --skip <gate,...> | --list | --help]`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Env = Record<string, string | undefined>;

export interface GateOutput {
  readonly exitCode: number;
  readonly text: string;
}

interface Context {
  readonly root: string;
  readonly env: Env;
}

const RETIRED = /(^|\/)(wrangler\.(toml|jsonc?)|eris\.(ya?ml|config\.ts)|pragma(\.boundaries)?\.ya?ml)$|(^|\/)\.wrangler/i;
const PRIVATE_PATH = /(^|\/)thoughts\//;
/** Written in parts so this file passes its own scan. */
const PRIVATE_TEXT: readonly (readonly [string, RegExp])[] = [
  ["tracker key", new RegExp(`\\b(${["SKW", "FLUID", "ENG", "HYP", "SDK"].join("|")})-\\d+\\b`)],
  ["planning path", new RegExp(["thoughts", "shared"].join("/"))],
  ["Cloudflare account id", /account_?id\W{1,5}[0-9a-f]{32}\b/i],
  ["home directory", new RegExp(`/${"Users"}/[a-z]`)],
];

const bin = (name: string, dir: string): string => join(dir, "node_modules", ".bin", name);

async function run({ root, env }: Context, cmd: readonly string[], cwd = root): Promise<GateOutput> {
  try {
    const proc = Bun.spawn([...cmd], { cwd, env: { ...env, NO_COLOR: "1" }, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { exitCode, text: stdout + stderr };
  } catch (error) {
    return { exitCode: 127, text: `${cmd[0]}: not runnable (${error instanceof Error ? error.message : String(error)})\n` };
  }
}

/** Every file git tracks or would track, so an ignored build output is never scanned. */
function files(root: string): string[] {
  const { stdout, status } = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error("git ls-files failed, so the public scrub cannot run");
  return stdout.split("\0").filter((path) => path !== "" && existsSync(join(root, path)));
}

function checkPublicScrub(root: string): GateOutput {
  const leaks = files(root).flatMap((path) => {
    const named = [
      ...(RETIRED.test(path) ? [`${path}: retired config (use pragma.ts and cloudflare.config.ts)`] : []),
      ...(PRIVATE_PATH.test(path) ? [`${path}: private planning directory`] : []),
    ];
    if (path.endsWith(".woff2") || path === "bun.lock") return named;
    const text = readFileSync(join(root, path), "utf8");
    return [...named, ...PRIVATE_TEXT.filter(([, pattern]) => pattern.test(text)).map(([what]) => `${path}: ${what}`)];
  });
  if (leaks.length > 0) {
    return { exitCode: 1, text: `${leaks.map((leak) => `  FAIL: ${leak}`).join("\n")}\n` };
  }
  return { exitCode: 0, text: "  OK: public-scrub\n" };
}

/** Reads top-level `id:` declarations from YAML files under `dir` (including multi-document `---` rule files). */
function yamlIds(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => /\.ya?ml$/i.test(file))
    .flatMap((file) => [...readFileSync(join(dir, file), "utf8").matchAll(/^id:\s*([^\s#]+)/gm)].map((match) => (match[1] ?? "").replace(/^["']|["']$/g, "")))
    .filter((id) => id !== "");
}

/** `ast-grep test` exits 0 when a rule-test names a missing rule or when a rule has no test, so CI checks both. */
export async function runAstGrepGate(root: string, env: Env): Promise<GateOutput> {
  const ctx = { root, env };
  const tested = new Set(yamlIds(join(root, "rule-tests")));
  const untested = yamlIds(join(root, "rules")).filter((id) => !tested.has(id));
  const test = await run(ctx, ["ast-grep", "test", "-c", "sgconfig.yml", "--skip-snapshot-tests"]);
  const orphan = test.text.includes("Configuration not found!");
  const scan = await run(ctx, ["ast-grep", "scan", "-c", "sgconfig.yml"]);
  const missing = untested.length > 0 ? `${untested.map((id) => `  FAIL: ast-grep rule '${id}' has no fixture test in rule-tests/`).join("\n")}\n` : "";
  return { exitCode: test.exitCode || (orphan || untested.length > 0 ? 1 : scan.exitCode), text: test.text + scan.text + missing };
}

const GATES = {
  "public-scrub": async (ctx) => checkPublicScrub(ctx.root),
  "ast-grep": (ctx) => runAstGrepGate(ctx.root, ctx.env),
  oxlint: (ctx) => run(ctx, [bin("oxlint", ctx.root), "--deny-warnings"]),
  "pragma-lint": (ctx) => run(ctx, [bin("pragma", ctx.root), "lint", ".", "--strict"]),
  // Runs in the light phase so it finishes before `build`, which would rewrite a stale sheet and hide it.
  "generated-sheets": (ctx) => run(ctx, [process.execPath, "test", "packages/ui/test/tokens.test.ts", "apps/registry/test/llms.test.ts"]),
  build: (ctx) => run(ctx, [process.execPath, "run", "build"]),
  "cf-build": (ctx) => run(ctx, [process.execPath, "run", "--cwd", "apps/registry", "build"]),
  typecheck: (ctx) => run(ctx, [bin("tsc", ctx.root), "--noEmit"]),
  // With a browser, so no more pages at once than a small runner can hold.
  test: (ctx) => run(ctx, [process.execPath, "test", "--max-concurrency", "3", "packages", "apps"]),
} satisfies Record<string, (ctx: Context) => Promise<GateOutput>>;

export type CiGateName = keyof typeof GATES;
export const ALL_CI_GATES = Object.keys(GATES) as readonly CiGateName[];
/** Build, typecheck, and browser test steps run one at a time in order after the parallel light gates. */
const SERIAL: readonly CiGateName[] = ["build", "cf-build", "typecheck", "test"];

export type ParsedCiArgs =
  | { readonly ok: true; readonly mode: "all" | "only" | "skip"; readonly gates: readonly CiGateName[] }
  | { readonly ok: true; readonly mode: "list" }
  | { readonly ok: true; readonly mode: "help" }
  | { readonly ok: false; readonly error: string };

const USAGE = "usage: bun scripts/ci.ts [--all | --only <gate,...> | --skip <gate,...> | --list | --help]";

export function parseCiArgs(argv: readonly string[]): ParsedCiArgs {
  if (argv.length === 0 || (argv.length === 1 && argv[0] === "--all")) {
    return { ok: true, mode: "all", gates: ALL_CI_GATES };
  }
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h")) {
    return { ok: true, mode: "help" };
  }
  if (argv.length === 1 && argv[0] === "--list") {
    return { ok: true, mode: "list" };
  }
  const [flag, value, ...rest] = argv.length === 1 ? (argv[0] ?? "").split(/=(.*)/s, 2) : argv;
  if ((flag !== "--only" && flag !== "--skip") || !value || rest.length > 0) {
    return { ok: false, error: USAGE };
  }
  const names = value.split(",").map((name) => name.trim());
  const unknown = names.filter((name) => !(ALL_CI_GATES as readonly string[]).includes(name));
  if (unknown.length > 0) {
    return { ok: false, error: `unknown gate ${unknown.map((name) => `'${name}'`).join(", ")} (expected: ${ALL_CI_GATES.join(", ")})` };
  }
  const mode = flag === "--only" ? "only" : "skip";
  const gates = ALL_CI_GATES.filter((gate) => names.includes(gate) === (mode === "only"));
  return gates.length > 0 ? { ok: true, mode, gates } : { ok: false, error: "no gate left to run" };
}

const gitStatus = (root: string): string =>
  spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: root, encoding: "utf8" }).stdout;

const seconds = (since: number): string => `${((performance.now() - since) / 1000).toFixed(2)}s`;

async function runPipeline(gates: readonly CiGateName[], ctx: Context): Promise<number> {
  const before = gitStatus(ctx.root);
  const started = performance.now();
  const failed: CiGateName[] = [];
  const runGate = async (gate: CiGateName): Promise<void> => {
    const start = performance.now();
    const { exitCode, text } = await GATES[gate](ctx);
    if (exitCode !== 0) failed.push(gate);
    console.log(`\n━━━ ${gate} (${exitCode === 0 ? "pass" : `FAIL exit=${exitCode}`}, ${seconds(start)})\n${text.trimEnd()}`);
  };
  await Promise.all(gates.filter((name) => !SERIAL.includes(name)).map(runGate));
  for (const gate of gates.filter((name) => SERIAL.includes(name))) await runGate(gate);

  const dirtied = gitStatus(ctx.root) !== before;
  if (dirtied) console.log("\nci: a gate changed the working tree");
  const notRun = ALL_CI_GATES.filter((gate) => !gates.includes(gate));
  if (notRun.length > 0) console.log(`\nci: not run: ${notRun.join(", ")}`);
  const ok = failed.length === 0 && !dirtied;
  console.log(`\nci: ${ok ? "PASSED" : "FAILED"} (${gates.length} gate(s) in ${seconds(started)}${failed.length > 0 ? `; failed: ${failed.join(", ")}` : ""})`);
  return ok ? 0 : 1;
}

async function main(argv: readonly string[]): Promise<number> {
  const parsed = parseCiArgs(argv);
  if (!parsed.ok) {
    console.error(`ci: ${parsed.error}`);
    return 2;
  }
  if (parsed.mode === "help" || parsed.mode === "list") {
    console.log(
      parsed.mode === "help"
        ? `${USAGE}\n\ngates:\n${ALL_CI_GATES.map((gate) => `  ${gate}${SERIAL.includes(gate) ? " (serial)" : ""}`).join("\n")}`
        : ALL_CI_GATES.join("\n"),
    );
    return 0;
  }
  return runPipeline(parsed.gates, { root: join(import.meta.dir, ".."), env: process.env });
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RULE_FILES } from "../scripts/build.ts";

const PACKAGE = join(import.meta.dir, "..");
const REPO_ROOT = join(PACKAGE, "../..");
const SCRATCH = join(REPO_ROOT, "data/scratch");

interface ScanFinding {
  readonly file: string;
  readonly ruleId: string;
}

let room = "";
let unpacked = "";

function run(cwd: string, ...command: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, stdin: "ignore" });
  if (exitCode !== 0) throw new Error(`${command.join(" ")} exited ${exitCode}: ${stderr.toString()}`);
  return stdout.toString();
}

function createConsumer(name: string): string {
  const dir = join(room, name);
  const pkgDest = join(dir, "node_modules/@sibylline-labs/ui");
  mkdirSync(pkgDest, { recursive: true });
  cpSync(unpacked, pkgDest, { recursive: true });
  run(dir, "git", "init", "-q");
  writeFileSync(join(dir, ".gitignore"), "node_modules/\ndist/\n");
  writeFileSync(join(dir, "sgconfig.yml"), "ruleDirs:\n  - node_modules/@sibylline-labs/ui/dist/rules\n");
  return dir;
}

function scan(cwd: string, extraArgs: readonly string[] = []): { readonly exitCode: number; readonly findings: readonly ScanFinding[] } {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["ast-grep", "scan", ...extraArgs, "--json"], { cwd, stdin: "ignore" });
  const text = stdout.toString().trim();
  if (exitCode !== 0 && exitCode !== 1) throw new Error(`ast-grep scan failed (${exitCode}): ${stderr.toString()}`);
  const findings = text ? (JSON.parse(text) as readonly ScanFinding[]) : [];
  return { exitCode, findings };
}

beforeAll(() => {
  mkdirSync(SCRATCH, { recursive: true });
  room = mkdtempSync(join(SCRATCH, "rules-"));
  run(PACKAGE, "bun", "pm", "pack", "--ignore-scripts", "--destination", room);
  const tarball = [...new Bun.Glob("*.tgz").scanSync(room)][0];
  if (!tarball) throw new Error(`bun pm pack produced no .tgz in ${room}`);
  const extractDir = join(room, "extract");
  mkdirSync(extractDir, { recursive: true });
  run(room, "tar", "-xzf", tarball, "-C", extractDir);
  unpacked = join(extractDir, "package");
});

afterAll(() => rmSync(room, { recursive: true, force: true }));

// admits: boundary-io: bun pm pack, tar extraction, and Node package.json exports resolution cross process and filesystem boundaries that tsc and ast-grep test cannot observe.
test("packed tarball ships the ast-grep rule files and resolves both package exports under Node", () => {
  const consumer = createConsumer("resolve-consumer");
  for (const file of RULE_FILES) {
    const packagedPath = join(unpacked, "dist/rules", file);
    expect(existsSync(packagedPath)).toBe(true);
    expect(readFileSync(packagedPath, "utf8")).toBe(readFileSync(join(REPO_ROOT, "rules", file), "utf8"));
  }

  const script = `
    import { fileURLToPath } from "node:url";
    const resolved = [
      fileURLToPath(import.meta.resolve("@sibylline-labs/ui/rules/no-pill-controls.yml")),
      fileURLToPath(import.meta.resolve("@sibylline-labs/ui/rules/no-off-system-styles.yml")),
    ];
    console.log(JSON.stringify(resolved));
  `;
  const resolved = JSON.parse(run(consumer, "node", "--input-type=module", "-e", script)) as readonly string[];
  expect(resolved).toEqual(RULE_FILES.map((file) => join(consumer, "node_modules/@sibylline-labs/ui/dist/rules", file)));
});

// admits: boundary-io: ast-grep test ignores files/ignores globs and never exercises sgconfig.yml ruleDirs resolution inside node_modules.
test("a consumer sgconfig.yml referencing node_modules/@sibylline-labs/ui/dist/rules flags all nine rule ids across src and apps while ignoring node_modules and tests", () => {
  const consumer = createConsumer("violating-consumer");
  mkdirSync(join(consumer, "src"), { recursive: true });
  mkdirSync(join(consumer, "apps/web/src"), { recursive: true });
  mkdirSync(join(consumer, "apps/web/node_modules/third-party"), { recursive: true });

  writeFileSync(
    join(consumer, "src/Bad.tsx"),
    [
      "export function Bad() {",
      '  return <button className="rounded-full dark:bg-black bg-blue-500" style={{ color: "#123456" }}>Buy</button>;',
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(consumer, "src/bad.ts"),
    [
      'export const pill = "rounded-full";',
      'export const size = "text-sm";',
      'export const raw = "#ff00aa";',
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(consumer, "src/bad.css"),
    [
      ".pill { border-radius: 9999px; }",
      ".dark { opacity: 1; }",
      ".raw { color: #ff0000; }",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(consumer, "apps/web/src/MonoBad.tsx"),
    'export function MonoBad() { return <button className="rounded-full bg-red-500">Go</button>; }\n',
  );
  writeFileSync(
    join(consumer, "apps/web/node_modules/third-party/Ignored.tsx"),
    'export const Ignored = <button className="rounded-full bg-red-500" />;\n',
  );
  writeFileSync(
    join(consumer, "src/Bad.test.tsx"),
    'export const fixture = <button className="rounded-full bg-blue-500" />;\n',
  );

  const expectedRules = [
    "no-off-system-styles",
    "no-off-system-styles-css",
    "no-off-system-styles-ts",
    "no-pill-controls",
    "no-pill-controls-css",
    "no-pill-controls-ts",
    "no-raw-colors",
    "no-raw-colors-css",
    "no-raw-colors-ts",
  ];

  for (const args of [[], ["--no-ignore", "vcs"]] as const) {
    const result = scan(consumer, args);
    expect(result.exitCode).toBe(1);
    const rulesHit = [...new Set(result.findings.map((finding) => finding.ruleId))].toSorted();
    expect(rulesHit).toEqual(expectedRules);
    const filesHit = [...new Set(result.findings.map((finding) => finding.file))].toSorted();
    expect(filesHit).toEqual(["apps/web/src/MonoBad.tsx", "src/Bad.tsx", "src/bad.css", "src/bad.ts"]);
  }
});

// admits: boundary-io: proves the packaged rules produce zero false positives on compliant consumer TSX, TS, and CSS through the real ast-grep binary.
test("a consumer using semantic design-system tokens passes ast-grep scan against the packaged rules", () => {
  const consumer = createConsumer("clean-consumer");
  mkdirSync(join(consumer, "src"), { recursive: true });

  writeFileSync(
    join(consumer, "src/Good.tsx"),
    [
      "export function Good() {",
      "  return (",
      '    <div className="reg-paper bg-panel text-ink">',
      '      <span className="size-2 rounded-[50%] bg-mark-primary" />',
      '      <button type="button" className="rounded-sm bg-action text-action-ink text-ui">Save</button>',
      "    </div>",
      "  );",
      "}",
      "",
    ].join("\n"),
  );
  writeFileSync(join(consumer, "src/good.ts"), 'export const classes = "rounded-md bg-panel text-ink text-ui";\n');
  writeFileSync(join(consumer, "src/good.css"), ".panel {\n  border-radius: var(--radius-md);\n  color: var(--color-ink);\n}\n");

  const result = scan(consumer);
  expect(result.exitCode).toBe(0);
  expect(result.findings).toEqual([]);
});

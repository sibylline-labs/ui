import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_CI_GATES,
  buildTestCommand,
  discoverTestFiles,
  estimateTestWeight,
  parseCiArgs,
  partitionTestShards,
} from "./ci.ts";

const REPO_ROOT = join(import.meta.dir, "..");

describe("CI runner sharding and CLI parsing", () => {
  // admits: algorithmic: CLI flag grammar (--shard 1/4, --shard=2/4, --parallel, invalid bounds 0/4 and 5/4, conflicting --only/--skip, duplicate flags) cannot be enforced by types or lint.
  test("parseCiArgs parses --shard and --parallel flags and rejects invalid, conflicting, or duplicate inputs", () => {
    expect(parseCiArgs([])).toEqual({ ok: true, mode: "all", gates: ALL_CI_GATES, shard: undefined, parallel: 2 });
    expect(parseCiArgs(["--only", "build,cf-build,test", "--shard", "2/4", "--parallel=3"])).toEqual({
      ok: true,
      mode: "only",
      gates: ["build", "cf-build", "test"],
      shard: { index: 2, total: 4 },
      parallel: 3,
    });
    expect(parseCiArgs(["--skip=test", "--shard=1/4"])).toEqual({
      ok: true,
      mode: "skip",
      gates: ALL_CI_GATES.filter((gate) => gate !== "test"),
      shard: { index: 1, total: 4 },
      parallel: 2,
    });
    expect(parseCiArgs(["--shard", "1/4"])).toEqual({
      ok: true,
      mode: "all",
      gates: ALL_CI_GATES,
      shard: { index: 1, total: 4 },
      parallel: 2,
    });
    expect(parseCiArgs(["--list"])).toEqual({ ok: true, mode: "list" });
    expect(parseCiArgs(["--help"])).toEqual({ ok: true, mode: "help" });

    for (const bad of [
      ["--shard", "0/4"],
      ["--shard", "5/4"],
      ["--shard", "1/0"],
      ["--shard", "abc"],
      ["--shard"],
      ["--shard", "1/4", "--shard", "2/4"],
      ["--parallel", "0"],
      ["--parallel", "-2"],
      ["--parallel", "1.5"],
      ["--parallel", "2", "--parallel", "3"],
      ["--only", "test", "--skip", "build"],
      ["--all", "--only", "test"],
      ["--help", "--shard", "1/4"],
      ["--unknown"],
    ]) {
      expect(parseCiArgs(bad).ok).toBe(false);
    }

    // Single-file shards omit --parallel to avoid IPC overhead; multi-file shards cap workers at file count.
    expect(buildTestCommand(["apps/registry/test/layout.test.ts"], 2)).not.toContain("--parallel=2");
    expect(buildTestCommand(["a.test.ts", "b.test.ts", "c.test.ts"], 2)).toContain("--parallel=2");
    expect(buildTestCommand(["a.test.ts", "b.test.ts"], 4)).toContain("--parallel=2");
    expect(buildTestCommand(["a.test.ts", "b.test.ts"], 1)).not.toContain("--parallel=1");
  });

  // admits: algorithmic: LPT greedy bin-packing must produce an exact disjoint partition of every discovered test file, stay locale-independent, and isolate the heaviest browser suite onto its own shard.
  test("estimateTestWeight and partitionTestShards produce an exact deterministic disjoint partition that isolates the heaviest browser suite", () => {
    const discovered = discoverTestFiles(REPO_ROOT);
    const weighted = discovered.map((path) => ({
      path,
      weight: estimateTestWeight(readFileSync(join(REPO_ROOT, path), "utf8")),
    }));

    const shards = partitionTestShards(weighted, 4);
    expect(shards).toHaveLength(4);
    expect(shards.every((shard) => shard.length > 0)).toBe(true);

    const flat = shards.flat();
    expect(flat).toHaveLength(discovered.length);
    expect(new Set(flat).size).toBe(discovered.length);
    expect(flat.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(discovered);

    // Deterministic regardless of input ordering.
    const reversed = partitionTestShards(weighted.toReversed(), 4);
    expect(reversed).toEqual(shards);

    // The heaviest browser showcase suite (layout.test.ts) leads shard 0: it either stays isolated on its
    // own shard or balances within one non-layout suite weight once the remaining suites exceed its load.
    const weightByPath = new Map(weighted.map((entry) => [entry.path, entry.weight]));
    const loads = shards.map((shard) => shard.reduce((sum, path) => sum + (weightByPath.get(path) ?? 0), 0));
    const maxNonLayout = Math.max(
      ...weighted.filter((entry) => entry.path !== "apps/registry/test/layout.test.ts").map((entry) => entry.weight),
    );
    expect(shards[0]?.[0]).toBe("apps/registry/test/layout.test.ts");
    if ((shards[0]?.length ?? 0) > 1) {
      expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(maxNonLayout);
    }

    // When one suite outweighs the remaining files' per-shard load, LPT isolates it onto its own dedicated shard.
    const isolated = partitionTestShards(
      [
        { path: "heavy.test.ts", weight: 500 },
        { path: "a.test.ts", weight: 100 },
        { path: "b.test.ts", weight: 100 },
        { path: "c.test.ts", weight: 100 },
        { path: "d.test.ts", weight: 50 },
      ],
      4,
    );
    expect(isolated[0]).toEqual(["heavy.test.ts"]);

    // Structural weights order browser+axe+skin suites above serve-only and unit suites.
    expect(estimateTestWeight("launch(); serve(); axeDefects(); SKIN_NAMES; test('a', ()=>{});")).toBeGreaterThan(
      estimateTestWeight("serve(); test('a', ()=>{});"),
    );
    expect(estimateTestWeight("serve(); test('a', ()=>{});")).toBeGreaterThan(estimateTestWeight("test('a', ()=>{});"));
  });

  // admits: boundary-io: git ls-files discovery across packages/, apps/, and scripts/ crosses process and filesystem boundaries to verify real test files are found and gitignored build outputs are excluded.
  test("discoverTestFiles enumerates every committed test file under packages, apps, and scripts without ignored build outputs", () => {
    const discovered = discoverTestFiles(REPO_ROOT);
    expect(discovered.length).toBeGreaterThanOrEqual(45);
    expect(discovered).toContain("apps/registry/test/layout.test.ts");
    expect(discovered).toContain("packages/ui/test/tokens.test.ts");
    expect(discovered).toContain("scripts/ci.test.ts");
    expect(discovered.every((path) => !path.includes("node_modules/") && !path.includes("/dist/") && !path.includes(".cloudflare/"))).toBe(true);
  });
});

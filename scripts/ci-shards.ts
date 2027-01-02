/** Pure test-file sharding and `bun test` command builder used by `scripts/ci.ts`. */

export interface TestShard {
  readonly index: number;
  readonly total: number;
}

export interface WeightedTestFile {
  readonly path: string;
  readonly weight: number;
}

export const TEST_FILE_RE = /^(?:packages|apps|scripts)\/.*[._](?:test|spec)\.[cm]?[jt]sx?$/;
export const DEFAULT_TEST_PARALLEL = 2;
export const DEFAULT_TEST_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_CONCURRENCY = 3;

const compareAscii = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Parses `<index>/<total>` with 1-based bounds (`1 <= index <= total`). */
export function parseShardValue(raw: string): TestShard | undefined {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(raw);
  if (!match) return undefined;
  const index = Number(match[1]);
  const total = Number(match[2]);
  return index <= total ? { index, total } : undefined;
}

/** Filters repo file paths to test files under `packages/`, `apps/`, and `scripts/`, sorted locale-independently. */
export function filterTestFiles(repoFiles: readonly string[]): string[] {
  return repoFiles.filter((path) => TEST_FILE_RE.test(path)).toSorted(compareAscii);
}

/** Pure structural weight estimate so shard balancing isolates heavy browser suites without hardcoded filenames. */
export function estimateTestWeight(source: string): number {
  const usesBrowser = /\blaunch\s*\(/.test(source);
  const usesServe = /\bserve\s*\(/.test(source);
  if (!usesBrowser) return usesServe ? 3 : 1;
  const tests = Math.max(1, [...source.matchAll(/\btest(?:\.concurrent)?\s*\(/g)].length);
  const usesAxe = /\b(?:axeDefects|axe\.run)\s*\(/.test(source);
  const usesSkins = /\bSKIN_NAMES\b/.test(source);
  const perTest = 10 * (usesAxe ? 2 : 1) * (usesSkins ? 2 : 1);
  return 10 + (usesServe ? 10 : 0) + tests * perTest;
}

/** Deterministic Longest-Processing-Time-first bin packing across `total` shards. */
export function partitionTestShards(entries: readonly WeightedTestFile[], total: number): readonly (readonly string[])[] {
  if (!Number.isInteger(total) || total < 1) {
    throw new RangeError(`shard total must be a positive integer, got ${total}`);
  }
  const ranked = entries.toSorted((a, b) => b.weight - a.weight || compareAscii(a.path, b.path));
  const bins: string[][] = Array.from({ length: total }, () => []);
  const loads = Array.from({ length: total }, () => 0);
  for (const entry of ranked) {
    let target = 0;
    for (let i = 1; i < total; i += 1) {
      if ((loads[i] ?? 0) < (loads[target] ?? 0)) target = i;
    }
    bins[target]?.push(entry.path);
    loads[target] = (loads[target] ?? 0) + entry.weight;
  }
  return bins;
}

/** Builds the `bun test` invocation with bounded worker parallelism and safe default timeout. */
export function buildTestCommand(testFiles: readonly string[], parallel: number): string[] {
  const workers = testFiles.length > 1 ? Math.min(parallel, testFiles.length) : 1;
  return [
    process.execPath,
    "test",
    "--max-concurrency",
    String(DEFAULT_MAX_CONCURRENCY),
    "--timeout",
    String(DEFAULT_TEST_TIMEOUT_MS),
    ...(workers > 1 ? [`--parallel=${workers}`] : []),
    ...testFiles,
  ];
}

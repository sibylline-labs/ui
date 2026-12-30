/**
 * Deploys the registry Worker (`apps/registry`: the showcase at `/` and the shadcn registry under
 * `/r/`) to Cloudflare with the GA `cf` CLI and `cloudflare.config.ts`, then smoke-tests the live
 * HTTPS domain.
 *
 * The account is chosen at runtime by `CLOUDFLARE_ACCOUNT_ID`. Never commit an account id.
 *
 * Usage:
 *   CLOUDFLARE_ACCOUNT_ID=<32-hex-id> bun scripts/deploy.ts [--dry-run] [--skip-smoke]
 *   bun scripts/deploy.ts --smoke-only [--domain ui.sibylline.group]
 */
import { spawnSync } from "node:child_process";
import { Resolver } from "node:dns/promises";
import { existsSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join, resolve } from "node:path";

export interface DeployOptions {
  readonly dryRun: boolean;
  readonly skipSmoke: boolean;
  readonly smokeOnly: boolean;
  readonly domain: string;
  readonly help: boolean;
}

export const DEFAULT_DOMAIN = "ui.sibylline.group";
const APP_DIR = "apps/registry";
const ACCOUNT_ID_RE = /^[0-9a-f]{32}$/i;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const ROOT = resolve(import.meta.dir, "..");
const CF_BIN = join(ROOT, "node_modules", ".bin", "cf");

export function validateAccountId(raw: string | undefined): string {
  const id = raw?.trim() ?? "";
  if (!ACCOUNT_ID_RE.test(id)) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID must be set at runtime to a 32-character hex account id (never committed).");
  }
  return id;
}

export function parseDeployArgs(argv: readonly string[]): DeployOptions {
  let dryRun = false;
  let skipSmoke = false;
  let smokeOnly = false;
  let help = false;
  let domain = DEFAULT_DOMAIN;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--skip-smoke") skipSmoke = true;
    else if (arg === "--smoke-only") smokeOnly = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg === "--domain" || arg.startsWith("--domain=")) {
      const value = arg === "--domain" ? argv[(i += 1)] : arg.slice("--domain=".length);
      if (!value || !HOSTNAME_RE.test(value)) throw new Error(`--domain needs a valid hostname (got ${JSON.stringify(value ?? "")})`);
      domain = value;
    } else throw new Error(`Unknown flag: ${arg}. Run with --help for usage.`);
  }
  return { dryRun, skipSmoke, smokeOnly, domain, help };
}

function run(command: string, args: readonly string[], cwd: string, accountId?: string): void {
  const env = { ...process.env, CI: "true", ...(accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {}) };
  const res = spawnSync(command, [...args], { cwd, env, stdio: "inherit" });
  if (res.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (exit ${res.status ?? "signal"})`);
}

function deploy(accountId: string, dryRun: boolean): void {
  const cf = existsSync(CF_BIN) ? CF_BIN : "cf";
  console.log("==> Building the registry Worker");
  run("bun", ["run", "build"], ROOT);
  run("bun", ["run", "build"], resolve(ROOT, APP_DIR));
  console.log(dryRun ? "==> cf deploy --dry-run" : "==> cf deploy");
  run(cf, dryRun ? ["deploy", "--prebuilt", "--dry-run"] : ["deploy", "--prebuilt", "--force"], resolve(ROOT, APP_DIR), accountId);
}

/** Public DNS answers before the local resolver's negative cache of a brand-new name expires. */
async function publicIp(host: string): Promise<string | undefined> {
  const resolver = new Resolver();
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  return (await resolver.resolve4(host).catch(() => []))[0];
}

/** One request over full TLS with SNI, connecting to a chosen address. */
function requestViaIp(url: string, ip: string, init?: RequestInit): Promise<Response> {
  const { hostname, pathname, search } = new URL(url);
  const headers: Record<string, string> = {};
  new Headers(init?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  return new Promise((done, fail) => {
    const req = httpsRequest(
      { hostname, path: `${pathname}${search}`, method: init?.method ?? "GET", servername: hostname, headers, lookup: (_h, opts, cb) => (opts.all ? (cb as (e: null, l: { address: string; family: number }[]) => void)(null, [{ address: ip, family: 4 }]) : (cb as (e: null, a: string, f: number) => void)(null, ip, 4)) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", fail);
        res.on("end", () => {
          const out = new Headers();
          for (const [key, value] of Object.entries(res.headers)) for (const v of [value ?? []].flat()) out.append(key, v);
          const status = res.statusCode ?? 500;
          done(new Response(status === 204 || status === 304 ? null : Buffer.concat(chunks), { status, headers: out }));
        });
      },
    );
    req.on("error", fail);
    req.end();
  });
}

async function get(url: string, init?: RequestInit): Promise<Response> {
  let last: unknown;
  for (let attempt = 1; attempt <= 18; attempt += 1) {
    try {
      const ip = await publicIp(new URL(url).hostname);
      const res = ip ? await requestViaIp(url, ip, init) : await fetch(url, init);
      if (![522, 525, 526, 530].includes(res.status)) return res;
      last = new Error(`transient edge status ${res.status}`);
    } catch (err) {
      last = err;
    }
    console.log(`  waiting for edge routing on ${url} (attempt ${attempt}/18)`);
    await Bun.sleep(5_000);
  }
  throw new Error(`${url} unreachable: ${last instanceof Error ? last.message : String(last)}`);
}

function expect(ok: boolean, message: string): void {
  if (!ok) throw new Error(message);
}

export async function runLiveSmoke(domain: string): Promise<void> {
  const base = `https://${domain}`;
  console.log(`==> Live HTTPS smoke against ${base}`);

  const home = await get(`${base}/`, { headers: { accept: "text/html" } });
  const html = await home.text();
  expect(home.status === 200, `GET / expected 200, got ${home.status}`);
  expect((home.headers.get("content-type") ?? "").includes("text/html"), "GET / is not text/html");
  expect(/sibylline/i.test(html), "GET / does not look like the showcase");
  console.log(`  OK: GET / -> 200 text/html (${html.length} chars)`);

  const indexRes = await get(`${base}/r/registry.json`);
  expect(indexRes.status === 200, `GET /r/registry.json expected 200, got ${indexRes.status}`);
  const index = (await indexRes.json()) as { items?: readonly { name: string }[] };
  const names = (index.items ?? []).map((item) => item.name);
  expect(names.includes("segmented-control"), "registry.json does not list segmented-control");
  expect(indexRes.headers.get("access-control-allow-origin") === "*", "registry.json is missing CORS allow-origin *");
  console.log(`  OK: GET /r/registry.json -> 200, ${names.length} items, CORS open`);

  const itemRes = await get(`${base}/r/segmented-control.json`);
  expect(itemRes.status === 200, `GET /r/segmented-control.json expected 200, got ${itemRes.status}`);
  const item = (await itemRes.json()) as { name?: string; files?: readonly { content?: string }[] };
  expect(item.name === "segmented-control", "segmented-control.json has the wrong name");
  expect((item.files ?? []).length > 0 && item.files!.every((file) => (file.content ?? "").length > 0), "segmented-control.json has no file contents");
  expect(itemRes.headers.get("access-control-allow-origin") === "*", "segmented-control.json is missing CORS allow-origin *");
  console.log("  OK: GET /r/segmented-control.json -> 200 with file contents, CORS open");

  const preflight = await get(`${base}/r/segmented-control.json`, {
    method: "OPTIONS",
    headers: { origin: "https://example.com", "access-control-request-method": "GET" },
  });
  expect(preflight.status === 204, `OPTIONS expected 204, got ${preflight.status}`);
  expect(preflight.headers.get("access-control-allow-origin") === "*", "preflight is missing CORS allow-origin *");
  console.log("  OK: OPTIONS /r/segmented-control.json -> 204, CORS open");

  const missing = await get(`${base}/r/no-such-item.json`);
  expect(missing.status === 404, `unknown item expected 404, got ${missing.status}`);
  console.log("  OK: unknown item fails closed (404)");
}

function usage(): void {
  console.log(`Usage: CLOUDFLARE_ACCOUNT_ID=<32-hex-id> bun scripts/deploy.ts [options]

  --dry-run        Build and validate the deploy without uploading
  --skip-smoke     Skip the live HTTPS smoke
  --smoke-only     Run the smoke only (needs no account id)
  --domain <host>  Host to smoke (default: ${DEFAULT_DOMAIN})
  -h, --help       Show this help`);
}

async function main(): Promise<void> {
  const options = parseDeployArgs(process.argv.slice(2));
  if (options.help) return usage();
  if (options.smokeOnly) return runLiveSmoke(options.domain);
  deploy(validateAccountId(process.env.CLOUDFLARE_ACCOUNT_ID), options.dryRun);
  if (!options.dryRun && !options.skipSmoke) await runLiveSmoke(options.domain);
  console.log(options.dryRun ? "DRY RUN COMPLETE" : `DEPLOYED: https://${options.domain}`);
}

if (import.meta.main) {
  await main().catch((err: unknown) => {
    console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

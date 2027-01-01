/** Serves the built Worker on a free loopback port, for the tests that ask it for pages. Run `cf build` in `apps/registry` first. */
import { join } from "node:path";

const STARTUP_TIMEOUT_MS = 30_000;
const POLL_MS = 250;
const STDERR_FLUSH_MS = 200;
const MAX_STDERR_CHARS = 8_192;
const LOCAL_URL = /Local:\s+(https?:\/\/[^\s]+)/;

export interface PreviewServer {
  readonly home: string;
  readonly stop: () => Promise<void>;
}

function exitError(code: number, stderr: string): Error {
  const detail = stderr.trim();
  const suffix = detail ? `\n${detail}` : " Run `cf build` in apps/registry first.";
  return new Error(`the built Worker preview server exited before becoming ready (code ${code}).${suffix}`);
}

function timeoutError(stderr: string): Error {
  const detail = stderr.trim();
  const suffix = detail ? `\n${detail}` : "";
  return new Error(`the built Worker did not start. Run \`cf build\` in apps/registry first.${suffix}`);
}

export async function serve(port = 0): Promise<PreviewServer> {
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new RangeError(`preview port must be an integer between 0 and 65535, got ${port}`);
  }
  const vite = join(import.meta.dir, "../node_modules/.bin/vite");
  const config = join(import.meta.dir, "preview.config.ts");
  const server = Bun.spawn([vite, "preview", "--config", config, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: join(import.meta.dir, ".."),
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, NO_COLOR: "1" },
  });

  const stop = async (): Promise<void> => {
    if (server.exitCode === null) server.kill();
    await server.exited;
  };

  let stderr = "";
  let captureStderr = true;
  const stderrDone = (async () => {
    const decoder = new TextDecoder();
    const reader = server.stderr.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (captureStderr && stderr.length < MAX_STDERR_CHARS) {
          stderr += decoder.decode(value, { stream: true });
        }
      }
    } finally {
      reader.releaseLock();
    }
  })();

  const exited = server.exited.then(async (code) => {
    await Promise.race([stderrDone, Bun.sleep(STDERR_FLUSH_MS)]);
    return code;
  });

  type HomeOutcome =
    | { readonly kind: "home"; readonly home: string }
    | { readonly kind: "invalid"; readonly message: string }
    | { readonly kind: "exited"; readonly code: number };

  let resolveHome!: (outcome: HomeOutcome) => void;
  const homePromise = new Promise<HomeOutcome>((resolve) => {
    resolveHome = resolve;
  });
  let homeSettled = false;
  const settleHome = (outcome: HomeOutcome): void => {
    if (homeSettled) return;
    homeSettled = true;
    resolveHome(outcome);
  };

  void (async () => {
    const decoder = new TextDecoder();
    const reader = server.stdout.getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (homeSettled) continue;
        buffer += decoder.decode(value, { stream: true });
        const match = Bun.stripANSI(buffer).match(LOCAL_URL);
        if (match?.[1]) {
          const parsed = new URL(match[1]);
          if (parsed.port === "" || parsed.port === "0") {
            settleHome({ kind: "invalid", message: `preview server reported an invalid listening URL: ${match[1]}` });
            continue;
          }
          settleHome({ kind: "home", home: parsed.href });
        }
      }
      if (!homeSettled) {
        settleHome({ kind: "exited", code: await exited });
      }
    } catch (error) {
      settleHome({ kind: "invalid", message: error instanceof Error ? error.message : String(error) });
    } finally {
      reader.releaseLock();
    }
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const deadline = performance.now() + STARTUP_TIMEOUT_MS;
  try {
    const timeout = new Promise<{ readonly kind: "timeout" }>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve({ kind: "timeout" });
      }, STARTUP_TIMEOUT_MS);
    });
    const exitedEvent = exited.then((code) => {
      controller.abort();
      return { kind: "exited" as const, code };
    });

    const started = await Promise.race([homePromise, exitedEvent, timeout]);
    if (started.kind === "exited") throw exitError(started.code, stderr);
    if (started.kind === "timeout") throw timeoutError(stderr);
    if (started.kind === "invalid") throw new Error(started.message);
    const { home } = started;

    while (performance.now() < deadline) {
      if (server.exitCode !== null) throw exitError(await exited, stderr);
      const probe = await Promise.race([
        fetch(home, { signal: controller.signal }).then(
          (reply) => ({ kind: "fetch" as const, ok: reply.ok }),
          () => ({ kind: "fetch" as const, ok: false }),
        ),
        exitedEvent,
        timeout,
      ]);
      if (probe.kind === "exited") throw exitError(probe.code, stderr);
      if (probe.kind === "timeout") throw timeoutError(stderr);
      if (server.exitCode !== null) throw exitError(await exited, stderr);
      if (probe.ok) {
        captureStderr = false;
        return { home, stop };
      }
      const wait = await Promise.race([
        Bun.sleep(POLL_MS).then(() => ({ kind: "poll" as const })),
        exitedEvent,
        timeout,
      ]);
      if (wait.kind === "exited") throw exitError(wait.code, stderr);
      if (wait.kind === "timeout") throw timeoutError(stderr);
    }
    throw timeoutError(stderr);
  } catch (error) {
    controller.abort();
    await stop();
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

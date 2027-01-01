/** Regression checks for the preview server helper: ephemeral port isolation and fail-fast child exit handling. */
import { expect, test } from "bun:test";
import { serve } from "./serve.ts";

const STARTUP_BUDGET_MS = 30_000;

// admits: boundary-io: OS ephemeral port allocation, Vite stdout URL parsing, and concurrent workerd startup only exist across real child processes and loopback sockets.
test("two concurrent preview servers bind distinct ephemeral ports and serve the showcase", async () => {
  const [first, second] = await Promise.all([serve(), serve()]);
  try {
    const firstUrl = new URL(first.home);
    const secondUrl = new URL(second.home);
    expect(firstUrl.hostname).toBe("127.0.0.1");
    expect(secondUrl.hostname).toBe("127.0.0.1");
    expect(Number(firstUrl.port)).toBeGreaterThan(0);
    expect(Number(secondUrl.port)).toBeGreaterThan(0);
    expect(firstUrl.port).not.toBe(secondUrl.port);
    expect([firstUrl.port, secondUrl.port]).not.toContain("4187");
    expect([firstUrl.port, secondUrl.port]).not.toContain("4188");

    const [firstReply, secondReply] = await Promise.all([fetch(first.home), fetch(second.home)]);
    expect(firstReply.status).toBe(200);
    expect(secondReply.status).toBe(200);
    expect(await firstReply.text()).toContain("Sibylline UI");
    expect(await secondReply.text()).toContain("Sibylline UI");
  } finally {
    await Promise.all([first.stop(), second.stop()]);
  }
}, STARTUP_BUDGET_MS);

// admits: boundary-io: a real Vite EADDRINUSE exit racing against another HTTP 200 listener on the same loopback port cannot be held by types, lint, or schemas.
test("a preview server whose child exits before ready fails fast instead of connecting to another server", async () => {
  const decoy = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("decoy server"),
  });
  const busyPort = decoy.port;
  if (busyPort === undefined) throw new Error("decoy server did not bind a port");

  const started = performance.now();
  try {
    await expect(serve(busyPort)).rejects.toThrow(/exited before becoming ready \(code \d+\)/);
    expect(performance.now() - started).toBeLessThan(15_000);
    // Confirm the decoy was still serving 200 OK on that port the entire time.
    const reply = await fetch(decoy.url);
    expect(reply.status).toBe(200);
    expect(await reply.text()).toBe("decoy server");
  } finally {
    await decoy.stop(true);
  }
}, STARTUP_BUDGET_MS);

/** Serves the built Worker, for the tests that ask it for pages. Run `cf build` in `apps/registry` first. */
import { join } from "node:path";

export async function serve(port: number): Promise<{ readonly home: string; readonly stop: () => void }> {
  const home = `http://localhost:${port}/`;
  const vite = join(import.meta.dir, "../node_modules/.bin/vite");
  const server = Bun.spawn([vite, "preview", "--port", String(port), "--strictPort"], { cwd: join(import.meta.dir, ".."), stdout: "ignore", stderr: "inherit" });
  for (let tries = 0; tries < 120; tries += 1) {
    if (await fetch(home).then((reply) => reply.ok, () => false)) return { home, stop: () => server.kill() };
    await Bun.sleep(250);
  }
  server.kill();
  throw new Error("the built Worker did not start. Run `cf build` in apps/registry first.");
}

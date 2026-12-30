import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium } from "playwright-core";

function cachedChromiumShell(): string | undefined {
  const roots = [
    process.env["PLAYWRIGHT_BROWSERS_PATH"],
    join(homedir(), ".cache", "ms-playwright"),
    join(homedir(), "Library", "Caches", "ms-playwright"),
  ].filter((dir): dir is string => typeof dir === "string" && dir.length > 0 && existsSync(dir));
  for (const root of roots) {
    const dirs = readdirSync(root).filter((name) => name.startsWith("chromium_headless_shell-")).toSorted().toReversed();
    for (const dir of dirs) {
      for (const sub of [
        "chrome-headless-shell-linux64/chrome-headless-shell",
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
        "chrome-headless-shell-mac-x64/chrome-headless-shell",
      ]) {
        const candidate = join(root, dir, sub);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

/** Chrome, or the nearest thing installed. Without one the browser tests are skipped here and fail in CI. Each file closes its own. */
export const launch = (): Promise<Browser | undefined> =>
  chromium
    .launch({ channel: "chrome" })
    .catch(() => chromium.launch())
    .catch((error: unknown) => {
      const executablePath = cachedChromiumShell();
      if (executablePath) return chromium.launch({ executablePath });
      if (process.env["CI"]) throw error;
      console.warn("The browser gate is skipped: Google Chrome is not installed.");
      return undefined;
    });

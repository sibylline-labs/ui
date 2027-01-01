/** Preview-only Vite config for tests: disables disk state persistence so concurrent preview servers never lock each other's SQLite files. */
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare({ viteEnvironment: { name: "ssr" }, inspectorPort: false, types: { generate: false }, persistState: false })],
});

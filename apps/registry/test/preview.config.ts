/** Preview-only Vite config for tests: disables disk state persistence and Vite's preview CORS shim so requests reach the built Worker directly. */
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  preview: { cors: false },
  plugins: [cloudflare({ viteEnvironment: { name: "ssr" }, inspectorPort: false, types: { generate: false }, persistState: false })],
});

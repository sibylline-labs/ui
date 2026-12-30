import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "sibylline-ui-registry",
    compatibilityDate: "2026-07-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/server.ts",
    domains: ["ui.sibylline.group"],
    workersDev: false,
    previewUrls: false,
  },
});

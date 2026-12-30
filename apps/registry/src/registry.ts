/** The shadcn registry: `/r/registry.json` lists the items, and `/r/<name>.json` is one with its files' contents. */
import type { RegistryItem } from "../scripts/registry.ts";
import built from "./registry.gen.json" with { type: "json" };

export const ITEMS = built as unknown as readonly RegistryItem[];

const HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

const INDEX = {
  $schema: "https://ui.shadcn.com/schema/registry.json",
  name: "sibylline-labs",
  homepage: "https://ui.sibylline.group",
  items: ITEMS.map((item) => ({ ...item, files: item.files.map((file) => ({ ...file, content: undefined })) })),
};

/** The reply to a request under `/r/`, or `undefined` for one the showcase answers. */
export function registryResponse(request: Request): Response | undefined {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/r/")) return undefined;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...HEADERS, allow: "GET, HEAD, OPTIONS" } });
  }
  if (pathname === "/r/registry.json") return Response.json(INDEX, { headers: HEADERS });
  const item = ITEMS.find(({ name }) => pathname === `/r/${name}.json`);
  if (!item) return Response.json({ error: "No such item. See /r/registry.json." }, { status: 404, headers: HEADERS });
  return Response.json({ $schema: "https://ui.shadcn.com/schema/registry-item.json", ...item }, { headers: HEADERS });
}

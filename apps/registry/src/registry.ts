/** The shadcn registry: `/r/registry.json` lists the items, and `/r/<name>.json` is one with its files' contents. */
import { SKIN_NAMES, skins, themeCss, tokensCss } from "@sibylline-labs/ui/tokens";

interface RegistryItem {
  readonly name: string;
  readonly type: "registry:file";
  readonly title: string;
  readonly description: string;
  readonly target: string;
  readonly content: () => string;
}

const ITEMS: readonly RegistryItem[] = [
  {
    name: "tokens",
    type: "registry:file",
    title: "Tokens, every skin",
    description: "The registers, type roles and Tailwind v4 theme of all four skins, switched by data-skin on the html element.",
    target: "~/styles/sibylline-tokens.css",
    content: () => tokensCss() + themeCss(),
  },
  ...SKIN_NAMES.map(
    (name): RegistryItem => ({
      name: `skin-${name}`,
      type: "registry:file",
      title: `${skins[name].label} skin`,
      description: `The ${skins[name].label} skin alone, applied with no attribute on the page.`,
      target: "~/styles/sibylline-tokens.css",
      content: () => tokensCss({ root: name, include: [name] }) + themeCss(),
    }),
  ),
];

const describe = ({ name, type, title, description }: RegistryItem) => ({ name, type, title, description });
const file = ({ name, type, target }: RegistryItem) => ({ path: `registry/${name}.css`, type, target });

const HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "cache-control": "public, max-age=300",
};

/** The reply to a request under `/r/`, or `undefined` for one the showcase answers. */
export function registryResponse(request: Request): Response | undefined {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/r/")) return undefined;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: { ...HEADERS, allow: "GET, HEAD, OPTIONS" } });
  }
  if (pathname === "/r/registry.json") {
    return Response.json(
      {
        $schema: "https://ui.shadcn.com/schema/registry.json",
        name: "sibylline",
        homepage: "https://ui.sibylline.group",
        items: ITEMS.map((item) => ({ ...describe(item), files: [file(item)] })),
      },
      { headers: HEADERS },
    );
  }
  const item = ITEMS.find(({ name }) => pathname === `/r/${name}.json`);
  if (!item) return Response.json({ error: "No such item. See /r/registry.json." }, { status: 404, headers: HEADERS });
  return Response.json(
    { $schema: "https://ui.shadcn.com/schema/registry-item.json", ...describe(item), files: [{ ...file(item), content: item.content() }] },
    { headers: HEADERS },
  );
}

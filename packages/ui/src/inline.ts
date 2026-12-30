/**
 * `@sibylline-labs/ui/inline`: a skin's stylesheet and faces as text, for a build that writes a card to one self-contained
 * file. It needs only Node's own modules, and it runs at build time: a browser imports `@sibylline-labs/ui/fonts` instead.
 */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FACES } from "./fonts/index.ts";
import { type SkinName, skins, tokensCss } from "./tokens/index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

/** A stylesheet with every relative `@import "…";` replaced by the file it names. */
async function flatten(path: string): Promise<string> {
  const parts = (await readFile(path, "utf8")).split(/^@import "(\.[^"]+)";\n/m);
  return (await Promise.all(parts.map((part, i) => (i % 2 === 0 ? part : flatten(join(dirname(path), part)))))).join("");
}

/** Without comments, which are for a reader of the source, or the blank lines they leave. */
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n\s*(?=\n)/g, "").trimStart();

/** Throws when a sheet would still make a request, because a card's sandbox refuses it and the style never arrives. */
function sealed(css: string, source: string): string {
  const request = /@import[^;]*|url\((?!\s*["']?(?:data:|#))[^)]*\)/.exec(css);
  if (request) throw new Error(`${source} still loads ${request[0]}, so it cannot be inlined`);
  return css;
}

/** Your own stylesheet, flattened and stripped, for a card's one `<style>`. */
export const inlineCss = async (path: string): Promise<string> => sealed(strip(await flatten(path)), path);

/** The tokens, fallback faces and base rules of one skin. The card is that skin with no attribute on its root. */
export async function cardStyles(skin: SkinName = "fluid"): Promise<string> {
  const files = await Promise.all(["fonts/fallback.css", "styles/base.css"].map((file) => flatten(join(HERE, file))));
  return sealed(strip(["@layer theme, base, components, utilities;\n", tokensCss({ root: skin, include: [skin] }), ...files].join("")), skin);
}

/** The faces a skin uses as inert blocks, for a card's `<body>` ahead of the script that calls `loadFaces`. */
export async function faceBlocks(skin: SkinName = "fluid"): Promise<string> {
  const stacks = Object.values(skins[skin].fonts).join();
  const blocks = FACES.filter(({ family }) => stacks.includes(`"${family}"`)).map(async ({ family, file, weight, style }) => {
    const bytes = await readFile(join(HERE, "fonts", file), "base64");
    return `<script type="text/plain" data-face="${family}" data-weight="${weight}" data-style="${style}">${bytes}</script>`;
  });
  return (await Promise.all(blocks)).join("\n");
}

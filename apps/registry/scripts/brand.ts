/**
 * `bun scripts/brand.ts`: draws the site's icons and its social card into `public/`, from the skins' own tokens and faces.
 * The files are committed, so a build needs no browser. Run it again, and look at what it drew, when the mark, the headline
 * or a skin changes. It needs Google Chrome.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FACES } from "@sibylline-labs/ui/fonts";
import { SKIN_LABELS, SKIN_NAMES, type SkinName, skins } from "@sibylline-labs/ui/tokens";
import { chromium } from "playwright-core";

const OUT = resolve(import.meta.dir, "../public");
const FONTS = resolve(import.meta.dir, "../../../packages/ui/src/fonts");
const { paper, band } = skins.sibylline.registers;

/** One ribbed column of the wordmark, on a grid of 32, so that every edge lands on a pixel of the smallest icon. */
const column = (x: number, colour: string): string =>
  `<path fill="${colour}" d="M${x} 6h8v2h-8zM${x} 24h8v2h-8z${[0, 3, 6].map((rib) => `M${x + rib} 9h2v14h-2z`).join("")}"/>`;

/** `corner` is 0 where the system cuts the corners itself. */
const mark = (corner: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="${corner}" fill="${band.ground}"/>${column(7, band.ink)}${column(17, band.accent)}</svg>`;

const faces = FACES.map(
  ({ family, file, weight, style }) =>
    `@font-face{font-family:"${family}";src:url("data:font/woff2;base64,${readFileSync(join(FONTS, file)).toString("base64")}");font-weight:${weight};font-style:${style}}`,
).join("");

/** The same three parts in each skin: its masthead, a fare and the button. */
function tile(name: SkinName): string {
  const { registers, fonts, radii, shape } = skins[name];
  const { masthead, paper: page } = registers;
  return `<div class="tile" style='background:${page.ground};color:${page.ink}'>
    <p class="bar" style='background:${masthead.ground};color:${masthead.ink};font-family:${fonts.sans};border-color:${page.hairline}'>${SKIN_LABELS[name]}</p>
    <div class="fare"><b style='font-family:${fonts.display}'>York</b><span style='font-family:${fonts.mono};color:${page["ink-2"]}'>£42.50</span></div>
    <p class="button" style='background:${page.action};color:${page["action-ink"]};font-family:${fonts.sans};border-radius:${radii.sm};box-shadow:${shape["action-shadow"]}'>Find trains</p>
  </div>`;
}

const card = `<!doctype html><style>${faces}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;padding:56px 72px 48px;display:flex;flex-direction:column;background:${paper.ground};color:${paper.ink}}
body::before{content:"";position:fixed;inset:0;z-index:-1;opacity:.5;background:linear-gradient(${paper.hairline} 1px,transparent 1px),linear-gradient(90deg,${paper.hairline} 1px,transparent 1px);background-size:40px 40px}
.mono{font:500 17px/1.4 "JetBrains Mono";letter-spacing:.08em;text-transform:uppercase;color:${paper["ink-2"]}}
header,footer{display:flex;justify-content:space-between;align-items:center}
.brand{display:flex;align-items:center;gap:16px;font:500 30px/1 "Playfair Display";letter-spacing:-.012em}
.brand svg{width:48px;height:48px}
main{flex:1;display:flex;align-items:center;justify-content:space-between}
h1{font:500 84px/1.02 "Playfair Display";letter-spacing:-.03em}
.tiles{display:grid;grid-template-columns:repeat(2,236px);gap:1px;background:${paper["hairline-strong"]};border:1px solid ${paper["hairline-strong"]}}
.tile{height:182px;display:flex;flex-direction:column}
.bar{padding:9px 16px;font-size:15px;font-weight:600;line-height:20px;border-bottom:1px solid}
.fare{flex:1;display:flex;justify-content:space-between;align-items:center;padding:0 16px}
.fare b{font-size:29px;font-weight:500}.fare span{font-size:19px;font-weight:500}
.button{margin:0 16px 18px;padding:11px 0;text-align:center;font-size:17px;font-weight:600;line-height:22px}
footer{border-top:1px solid ${paper["hairline-strong"]};padding-top:22px}
</style>
<header><p class="brand">${mark(4)}Sibylline UI</p><p class="mono">ui.sibylline.group</p></header>
<main><h1>One set of<br>components,<br>four skins.</h1><div class="tiles">${SKIN_NAMES.map(tile).join("")}</div></main>
<footer class="mono"><p>React · Tailwind CSS v4 · shadcn</p><p>MIT licensed</p></footer>`;

const browser = await chromium.launch({ channel: "chrome" });

async function draw(file: string, width: number, height: number, html: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(OUT, file), omitBackground: true });
  await page.close();
}

const icon = (corner: number): string => `<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${mark(corner)}`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "icon.svg"), `${mark(4)}\n`);
await draw("favicon-32x32.png", 32, 32, icon(4));
await draw("apple-touch-icon.png", 180, 180, icon(0));
await draw("og-image.png", 1200, 630, card);
await browser.close();

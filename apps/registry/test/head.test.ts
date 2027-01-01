/** What a link crawler and a browser tab get from the built Worker. No script runs, as none does for a crawler. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { serve } from "./serve.ts";

const SITE = "https://ui.sibylline.group";
let site: Awaited<ReturnType<typeof serve>>;
const meta: Record<string, string[]> = {};
const links: Record<string, string | null>[] = [];

beforeAll(async () => {
  site = await serve();
  const page = new HTMLRewriter()
    .on("head meta", {
      element(tag) {
        const key = tag.getAttribute("name") ?? tag.getAttribute("property") ?? "charset";
        (meta[key] ??= []).push(tag.getAttribute("content") ?? tag.getAttribute("charset") ?? "");
      },
    })
    .on("head link", {
      element(tag) {
        links.push(Object.fromEntries(["rel", "href", "type", "sizes"].map((name) => [name, tag.getAttribute(name)])));
      },
    });
  await page.transform(await fetch(site.home, { headers: { "user-agent": "Twitterbot/1.0" } })).text();
}, 60_000);

afterAll(() => site?.stop());

/** The file at an address of the live site, from the build under test. */
const file = (address: string) => fetch(new URL(new URL(address, SITE).pathname, site.home));

/** The size in a PNG's own header, or nothing for a file that is not one. */
async function pngSize(reply: Response): Promise<string | undefined> {
  const bytes = Buffer.from(await reply.arrayBuffer());
  return bytes.toString("latin1", 1, 4) === "PNG" ? `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}` : undefined;
}

// admits: integration: the router merges and renders these tags, and a crawler that finds one missing or doubled says nothing.
test("the page a crawler gets has each social tag once", () => {
  const image = `${SITE}/og-image.png`;
  for (const [key, content] of Object.entries({
    charset: "utf-8",
    viewport: "width=device-width, initial-scale=1, interactive-widget=resizes-content",
    "theme-color": expect.stringMatching(/^#[0-9a-f]{6}$/),
    description: expect.stringMatching(/.{50,}/),
    "og:type": "website",
    "og:site_name": "Sibylline UI",
    "og:locale": "en_GB",
    "og:title": expect.stringContaining("Sibylline UI"),
    "og:description": expect.stringMatching(/.{50,}/),
    "og:url": `${SITE}/`,
    "og:image": image,
    "og:image:width": "1200",
    "og:image:height": "630",
    "og:image:alt": expect.stringMatching(/.{20,}/),
    "twitter:card": "summary_large_image",
    "twitter:title": expect.stringContaining("Sibylline UI"),
    "twitter:description": expect.stringMatching(/.{50,}/),
    "twitter:image": image,
    "twitter:image:alt": expect.stringMatching(/.{20,}/),
  })) {
    expect({ [key]: meta[key] }).toEqual({ [key]: [content] });
  }
  expect(links.filter(({ rel }) => rel === "canonical").map(({ href }) => href)).toEqual([`${SITE}/`]);
});

// admits: integration: the tags name files that the build copies and the asset layer serves, and a missing one is only a blank card or tab.
test("each image the head names is served, at the size it states", async () => {
  const card = await file(meta["og:image"]?.[0] ?? "");
  expect([card.status, card.headers.get("content-type"), await pngSize(card)]).toEqual([200, "image/png", "1200x630"]);

  const icons = links.filter(({ rel }) => rel?.includes("icon"));
  expect(icons.map(({ rel, type }) => `${rel} ${type}`)).toEqual(["icon image/png", "icon image/svg+xml", "apple-touch-icon null"]);
  for (const { href, type, sizes } of icons) {
    const reply = await file(href ?? "");
    expect([href, reply.status, reply.headers.get("content-type")]).toEqual([href, 200, type ?? "image/png"]);
    if (sizes) expect(await pngSize(reply)).toBe(sizes);
    else expect(await reply.text()).toMatch(/^<svg [^>]*viewBox[\s\S]*<path/);
  }
});

// admits: boundary-io: proves the built Cloudflare Worker routes /llms.txt through server.ts with UTF-8 plain text and open CORS rather than TanStack Start or static assets.
test("/llms.txt is served by the built Worker as plain text with open CORS", async () => {
  const get = await fetch(new URL("/llms.txt", site.home));
  expect(get.status).toBe(200);
  expect(get.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(get.headers.get("access-control-allow-origin")).toBe("*");
  expect(get.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");
  const body = await get.text();
  expect(body).toContain("# @sibylline-labs/ui");
  expect(body).toContain("## Registers");
  expect(body).toContain("## Components");

  const head = await fetch(new URL("/llms.txt", site.home), { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(head.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(head.headers.get("access-control-allow-origin")).toBe("*");
  expect(await head.text()).toBe("");

  const preflight = await fetch(new URL("/llms.txt", site.home), { method: "OPTIONS" });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
  expect(preflight.headers.get("access-control-allow-methods")).toBe("GET, HEAD, OPTIONS");

  const denied = await fetch(new URL("/llms.txt", site.home), { method: "POST" });
  expect(denied.status).toBe(405);
  expect(denied.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
});

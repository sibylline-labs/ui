import { expect, test } from "bun:test";
import { type DocumentMeta, documentMeta } from "../src/meta.ts";

const PAGE = {
  title: "Trains to York",
  description: "Every train, with its price.",
  url: "https://trains.test/york",
  image: "https://trains.test/og-image.png",
  imageAlt: "A departure board",
  siteName: "Trains",
} as const satisfies DocumentMeta;

/** Each tag as `key=content`, whichever attribute names it. */
const metaOf = (page: DocumentMeta) =>
  documentMeta(page).meta.map((tag) => {
    if ("charSet" in tag) return `charset=${tag.charSet}`;
    if ("title" in tag) return `title=${tag.title}`;
    return `${"name" in tag ? tag.name : tag.property}=${tag.content}`;
  });

// admits: algorithmic: optional tags are spliced in by condition, and one left in empty still renders and still type-checks.
test("a page that gives only what is required has every social tag, and none that is empty", () => {
  expect(metaOf(PAGE)).toEqual([
    "charset=utf-8",
    "viewport=width=device-width, initial-scale=1, interactive-widget=resizes-content",
    "title=Trains to York",
    "description=Every train, with its price.",
    "og:type=website",
    "og:site_name=Trains",
    "og:locale=en_GB",
    "og:title=Trains to York",
    "og:description=Every train, with its price.",
    "og:url=https://trains.test/york",
    "og:image=https://trains.test/og-image.png",
    "og:image:type=image/png",
    "og:image:width=1200",
    "og:image:height=630",
    "og:image:alt=A departure board",
    "twitter:card=summary_large_image",
    "twitter:title=Trains to York",
    "twitter:description=Every train, with its price.",
    "twitter:image=https://trains.test/og-image.png",
    "twitter:image:alt=A departure board",
  ]);
  expect(documentMeta(PAGE).links).toEqual([{ rel: "canonical", href: "https://trains.test/york" }]);
});

// admits: algorithmic: each option takes the place of a default or adds a tag, and one wired to its neighbour's tag still type-checks.
test("each option reaches its own tag", () => {
  const page = {
    ...PAGE,
    themeColor: "teal",
    locale: "cy_GB",
    type: "article",
    twitterCard: "summary",
    iconSvg: "/icon.svg",
    iconPng: "/icon.png",
    appleTouchIcon: "/touch.png",
    manifest: "/site.webmanifest",
  } as const satisfies DocumentMeta;
  expect(metaOf(page).filter((tag) => !metaOf(PAGE).includes(tag))).toEqual(["theme-color=teal", "og:type=article", "og:locale=cy_GB", "twitter:card=summary"]);
  expect(documentMeta(page).links.slice(1)).toEqual([
    { rel: "icon", type: "image/png", sizes: "32x32", href: "/icon.png" },
    { rel: "icon", type: "image/svg+xml", href: "/icon.svg" },
    { rel: "apple-touch-icon", sizes: "180x180", href: "/touch.png" },
    { rel: "manifest", href: "/site.webmanifest" },
  ]);
});

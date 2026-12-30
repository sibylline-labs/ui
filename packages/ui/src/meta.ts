/** The tags a page needs in its `<head>` to be found, shared and installed, for TanStack Start's `head()`. */

/** Link crawlers resolve nothing, so an address they read is absolute. */
export type HttpsUrl = `https://${string}`;

export interface DocumentMeta {
  readonly title: string;
  readonly description: string;
  /** The page's one address, without a query. */
  readonly url: HttpsUrl;
  /** A PNG of 1200 by 630, which is the size the tags state. */
  readonly image: HttpsUrl;
  readonly imageAlt: string;
  readonly siteName: string;
  /** The colour of the browser's own bars. */
  readonly themeColor?: string;
  /** Defaults to `en_GB`. */
  readonly locale?: string;
  /** Defaults to `website`. */
  readonly type?: "website" | "article" | "profile";
  /** Defaults to `summary_large_image`. */
  readonly twitterCard?: "summary" | "summary_large_image";
  readonly iconSvg?: string;
  /** 32 by 32, for a browser that takes no SVG icon. */
  readonly iconPng?: string;
  /** 180 by 180 and opaque. iOS rounds its corners. */
  readonly appleTouchIcon?: string;
  readonly manifest?: string;
}

export type MetaTag =
  | { charSet: "utf-8" }
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };

export interface LinkTag {
  rel: string;
  href: string;
  type?: string;
  sizes?: string;
}

export interface DocumentHead {
  meta: MetaTag[];
  links: LinkTag[];
}

/**
 * The `meta` and `links` of a page. The viewport lets the keyboard resize the page, so what is fixed to its foot stays above
 * the keys. TanStack Router lets a child route's `meta` replace its parent's but keeps the `links` of both, so call this in
 * one route of a page's chain, or the page has two canonical addresses.
 */
export function documentMeta({
  title,
  description,
  url,
  image,
  imageAlt,
  siteName,
  themeColor,
  locale = "en_GB",
  type = "website",
  twitterCard = "summary_large_image",
  iconSvg,
  iconPng,
  appleTouchIcon,
  manifest,
}: DocumentMeta): DocumentHead {
  return {
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, interactive-widget=resizes-content" },
      { title },
      { name: "description", content: description },
      ...(themeColor ? [{ name: "theme-color", content: themeColor }] : []),
      { property: "og:type", content: type },
      { property: "og:site_name", content: siteName },
      { property: "og:locale", content: locale },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: imageAlt },
      { name: "twitter:card", content: twitterCard },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt },
    ],
    links: [
      { rel: "canonical", href: url },
      ...(iconPng ? [{ rel: "icon", type: "image/png", sizes: "32x32", href: iconPng }] : []),
      ...(iconSvg ? [{ rel: "icon", type: "image/svg+xml", href: iconSvg }] : []),
      ...(appleTouchIcon ? [{ rel: "apple-touch-icon", sizes: "180x180", href: appleTouchIcon }] : []),
      ...(manifest ? [{ rel: "manifest", href: manifest }] : []),
    ],
  };
}

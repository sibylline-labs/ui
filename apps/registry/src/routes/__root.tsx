import { documentMeta, SKIN_BOOT_SCRIPT, skins } from "@sibylline-labs/ui";
import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import appCss from "../styles/app.css?url";

const page = documentMeta({
  title: "Sibylline UI: one set of components, four skins",
  description: "React components, design tokens and four switchable skins for Tailwind CSS v4 and @ui-sdk.",
  url: "https://ui.sibylline.group/",
  image: "https://ui.sibylline.group/og-image.png",
  imageAlt: "Sibylline UI. One set of components, four skins. The same fare and button drawn in each skin.",
  siteName: "Sibylline UI",
  themeColor: skins.sibylline.registers.masthead.ground,
  iconSvg: "/icon.svg",
  iconPng: "/favicon-32x32.png",
  appleTouchIcon: "/apple-touch-icon.png",
});

export const Route = createRootRoute({
  head: () => ({
    meta: page.meta,
    links: [{ rel: "stylesheet", href: appCss }, ...page.links],
    scripts: [{ children: SKIN_BOOT_SCRIPT }],
  }),
  shellComponent: RootDocument,
});

function RootDocument({ children }: { readonly children: ReactNode }) {
  return (
    // The boot script sets `data-skin` before React hydrates.
    <html lang="en-GB" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

import { SKIN_BOOT_SCRIPT } from "@sibylline-labs/ui";
import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import appCss from "../styles/app.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // The keyboard resizes the page, so what is fixed to its foot stays above the keys.
      { name: "viewport", content: "width=device-width, initial-scale=1, interactive-widget=resizes-content" },
      { title: "Sibylline UI" },
      { name: "description", content: "React components, design tokens and four switchable skins for Tailwind CSS v4 and @ui-sdk." },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "data:," },
    ],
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

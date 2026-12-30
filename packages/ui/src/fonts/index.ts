/** The self-hosted faces, and how a card that may load nothing gets them. */

export interface Face {
  readonly family: string;
  readonly file: string;
  readonly weight: string;
  readonly style: "normal" | "italic";
}

/** Playfair is offered at 500 alone. The file holds every weight, but text that asks for more is still set at 500. */
export const FACES = [
  { family: "Playfair Display", file: "playfair-display-latin.woff2", weight: "500", style: "normal" },
  { family: "Playfair Display", file: "playfair-display-latin-italic.woff2", weight: "500", style: "italic" },
  { family: "DM Sans", file: "dm-sans-latin-400-600.woff2", weight: "400 600", style: "normal" },
  { family: "JetBrains Mono", file: "jetbrains-mono-latin-400-500.woff2", weight: "400 500", style: "normal" },
] as const satisfies readonly Face[];

/**
 * Loads the faces a card's build embedded as inert `<script data-face>` blocks. A card often runs under `font-src 'self'`,
 * which refuses a `data:` URL in `@font-face`. A `FontFace` built from bytes has no URL to refuse. Where a face fails, the
 * metric-matched system face in the stack stays.
 */
export async function loadFaces(document: Document): Promise<void> {
  const blocks = [...document.querySelectorAll<HTMLScriptElement>("script[data-face]")];
  await Promise.allSettled(
    blocks.map(async ({ dataset, textContent }) => {
      const bytes = Uint8Array.from(atob(textContent ?? ""), (char) => char.charCodeAt(0));
      const face = new FontFace(dataset["face"] ?? "", bytes, {
        weight: dataset["weight"] ?? "400",
        style: dataset["style"] ?? "normal",
      });
      document.fonts.add(await face.load());
    }),
  );
}

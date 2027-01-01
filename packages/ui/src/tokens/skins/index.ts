import type { ColorPalette, Skin } from "../skin.ts";
import { fluid, palette as fluidPalette } from "./fluid.ts";
import { gbr, palette as gbrPalette } from "./gbr.ts";
import { govuk, palette as govukPalette } from "./govuk.ts";
import type { SkinName } from "./names.ts";
import { palette as sibyllinePalette, sibylline } from "./sibylline.ts";

export { DEFAULT_SKIN, isSkinName, SKIN_LABELS, SKIN_NAMES, type SkinName } from "./names.ts";

/** Each skin's named raw palette, for artwork and renderers that no CSS register reaches. */
export const palettes = {
  sibylline: sibyllinePalette,
  fluid: fluidPalette,
  gbr: gbrPalette,
  govuk: govukPalette,
} as const satisfies Readonly<Record<SkinName, ColorPalette>>;

export type SkinPalettes = typeof palettes;
export type SkinPalette<Name extends SkinName = SkinName> = SkinPalettes[Name];

export const skins = { sibylline, fluid, gbr, govuk } as const satisfies Readonly<Record<SkinName, Skin>>;

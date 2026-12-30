import type { Skin } from "../skin.ts";
import { fluid } from "./fluid.ts";
import { gbr } from "./gbr.ts";
import { govuk } from "./govuk.ts";
import type { SkinName } from "./names.ts";
import { sibylline } from "./sibylline.ts";

export { DEFAULT_SKIN, isSkinName, SKIN_LABELS, SKIN_NAMES, type SkinName } from "./names.ts";

export const skins: Readonly<Record<SkinName, Skin>> = { sibylline, fluid, gbr, govuk };

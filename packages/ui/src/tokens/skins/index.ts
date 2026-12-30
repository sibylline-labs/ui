import type { Skin } from "../skin.ts";
import { fluid } from "./fluid.ts";
import { gbr } from "./gbr.ts";
import { govuk } from "./govuk.ts";
import { sibylline } from "./sibylline.ts";

export const SKIN_NAMES = ["sibylline", "fluid", "gbr", "govuk"] as const;
export type SkinName = (typeof SKIN_NAMES)[number];

export const skins: Readonly<Record<SkinName, Skin>> = { sibylline, fluid, gbr, govuk };

/** The skin a page gets when `<html>` names none. */
export const DEFAULT_SKIN: SkinName = "sibylline";

export const isSkinName = (value: unknown): value is SkinName => SKIN_NAMES.some((name) => name === value);

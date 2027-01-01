/**
 * Fluid: the Sibylline palette with money at the centre. The masthead is the teal band, and the chosen item is the ledger's
 * forest. Everything else is the parent's, so the two cannot drift.
 */
import type { Skin } from "../skin.ts";
import { SKIN_LABELS } from "./names.ts";
import { palette, sibylline } from "./sibylline.ts";

export { palette };

const { paper, bone, band } = sibylline.registers;
const ledger = { segment: palette.forest, "segment-ink": palette.sheet } as const;

export const fluid = {
  ...sibylline,
  label: SKIN_LABELS.fluid,
  dark: "night",
  registers: {
    ...sibylline.registers,
    paper: { ...paper, ...ledger },
    bone: { ...bone, ...ledger },
    masthead: band,
  },
  shape: { ...sibylline.shape, stripe: `1px solid ${palette.lime}` },
} as const satisfies Skin;

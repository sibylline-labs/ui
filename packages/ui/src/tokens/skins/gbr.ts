/** British station signage after Kinneir and Calvert: cream, rail blue, flame red, and tight 2px corners. */
import type { Register, Skin } from "../skin.ts";
import { SKIN_LABELS } from "./names.ts";
import { sibylline } from "./sibylline.ts";

export const palette = {
  cream: "#f8f7f4",
  flame: "#e2231a",
  rail: "#003a70",
  /** Darker than flame, so a notice is not taken for the action. */
  crimson: "#9e1410",
  charcoal: "#161d26",
  white: "#ffffff",
  /** Departure-board figures. */
  amber: "#ffcf40",
} as const;

const light = {
  scheme: "light",
  ink: palette.charcoal,
  "ink-2": "rgb(22 29 38 / 0.78)",
  "ink-3": "rgb(22 29 38 / 0.68)",
  "control-line": "rgb(22 29 38 / 0.6)",
  rule: "rgb(22 29 38 / 0.34)",
  "hairline-strong": "rgb(22 29 38 / 0.22)",
  hairline: "rgb(22 29 38 / 0.12)",
  emboss: "rgb(255 255 255 / 0.8)",
  accent: palette.rail,
  "accent-strong": palette.charcoal,
  action: palette.flame,
  "action-ink": palette.white,
  "action-hover": palette.charcoal,
  "action-ink-hover": palette.white,
  "action-off": "#ecdedb",
  "action-2": "rgb(0 0 0 / 0)",
  "action-line": "rgb(22 29 38 / 0.34)",
  segment: palette.rail,
  "segment-ink": palette.white,
  ok: "#1a6b3c",
  warn: "#7a4f00",
  danger: "#b3160f",
  notice: palette.crimson,
  "notice-ink": palette.white,
  scrim: "rgb(22 29 38 / 0.6)",
  focus: palette.rail,
  "focus-ink": palette.rail,
  "fall-near": "rgb(22 29 38 / 0.08)",
  fall: "rgb(0 58 112 / 0.16)",
} as const;

const dark = {
  scheme: "dark",
  ink: palette.white,
  "ink-2": "rgb(255 255 255 / 0.86)",
  "ink-3": "rgb(255 255 255 / 0.74)",
  "control-line": "rgb(255 255 255 / 0.56)",
  rule: "rgb(255 255 255 / 0.36)",
  "hairline-strong": "rgb(255 255 255 / 0.28)",
  hairline: "rgb(255 255 255 / 0.16)",
  emboss: "rgb(0 0 0 / 0.32)",
  accent: palette.amber,
  "accent-strong": "#ffe08a",
  action: palette.flame,
  "action-ink": palette.white,
  "action-hover": palette.white,
  "action-ink-hover": palette.charcoal,
  "action-2": "rgb(0 0 0 / 0)",
  "action-line": "rgb(255 255 255 / 0.4)",
  segment: palette.white,
  "segment-ink": palette.rail,
  ok: "#a5e6b8",
  warn: palette.amber,
  danger: "#ffb4ab",
  notice: palette.crimson,
  "notice-ink": palette.white,
  scrim: "rgb(22 29 38 / 0.6)",
  focus: palette.amber,
  "focus-ink": palette.amber,
  "fall-near": "rgb(0 0 0 / 0.24)",
  fall: "rgb(0 0 0 / 0.34)",
} as const;

const band = {
  ...dark,
  ground: palette.rail,
  sunken: "#002d57",
  panel: "#0a467f",
  raised: "#0f4e8b",
  stub: "#002d57",
  "action-off": "#2b3f63",
} as const satisfies Register;

const heading = { weight: 600, tracking: "-0.03em" } as const;

export const gbr = {
  label: SKIN_LABELS.gbr,
  palette,
  marks: { primary: palette.flame, secondary: palette.rail, alert: palette.amber },
  dark: "night",
  registers: {
    paper: { ...light, ground: palette.cream, sunken: "#efede7", panel: palette.white, raised: palette.white, stub: "#e9edf2" },
    bone: { ...light, ground: "#e9edf2", sunken: "#dde4ec", panel: palette.white, raised: palette.white, stub: "#dde4ec" },
    band,
    night: { ...dark, ground: palette.charcoal, sunken: "#10161d", panel: "#1f2833", raised: "#283341", stub: palette.rail, "action-off": "#33303a" },
    masthead: { ...band, accent: palette.white, "accent-strong": palette.white },
  },
  fonts: { ...sibylline.fonts, display: sibylline.fonts.sans },
  radii: { xs: "2px", sm: "2px", md: "2px", lg: "2px", sheet: "2px" },
  shape: { ...sibylline.shape, stripe: `4px solid ${palette.flame}`, "eyebrow-case": "none" },
  type: {
    display: { ...heading, size: "clamp(2.5rem, 1.4rem + 4.2vw, 4.25rem)" },
    h2: { ...heading, size: "clamp(1.875rem, 1.35rem + 2vw, 3rem)" },
    h3: { weight: 600, tracking: "-0.02em" },
    eyebrow: { tracking: "0em", size: "0.75rem" },
  },
} as const satisfies Skin;

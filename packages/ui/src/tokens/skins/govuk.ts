/**
 * After GOV.UK Frontend: white, near-black, square corners, a green button standing on its own shadow, and a yellow focus
 * with a black line inside it. Only the masthead is dark. No crown, no crest and no GDS Transport: those belong to GOV.UK.
 */
import type { Register, Skin } from "../skin.ts";
import { SKIN_LABELS } from "./names.ts";
import { sibylline } from "./sibylline.ts";

export const palette = {
  white: "#ffffff",
  black: "#0b0c0c",
  blue: "#1d70b8",
  "blue-dark": "#003078",
  green: "#00703c",
  "green-dark": "#005a30",
  "green-shadow": "#002d18",
  yellow: "#ffdd00",
  grey: "#f3f2f1",
  "grey-mid": "#b1b4b6",
  "grey-shadow": "#929191",
  "text-2": "#505a5f",
  red: "#942514",
} as const;

const light = {
  scheme: "light",
  ink: palette.black,
  "ink-2": palette["text-2"],
  "ink-3": palette["text-2"],
  "control-line": palette.black,
  rule: palette.black,
  "hairline-strong": palette["grey-mid"],
  hairline: palette["grey-mid"],
  emboss: "rgb(0 0 0 / 0)",
  accent: palette.blue,
  "accent-strong": palette["blue-dark"],
  action: palette.green,
  "action-ink": palette.white,
  "action-hover": palette["green-dark"],
  "action-ink-hover": palette.white,
  "action-off": "#dde8e1",
  // A translucent ink tint steps off both white panels and `#f3f2f1` ground/sunken surfaces without adding a border.
  "action-2": "rgb(11 12 12 / 0.1)",
  "action-line": "rgb(0 0 0 / 0)",
  segment: palette.blue,
  "segment-ink": palette.white,
  ok: palette.green,
  warn: "#594d00",
  danger: palette.red,
  notice: palette.red,
  "notice-ink": palette.white,
  scrim: "rgb(11 12 12 / 0.6)",
  focus: palette.yellow,
  "focus-ink": palette.black,
  "fall-near": "rgb(0 0 0 / 0)",
  fall: "rgb(0 0 0 / 0)",
} as const;

const white = {
  ...light,
  ground: palette.white,
  sunken: palette.grey,
  panel: palette.white,
  raised: palette.white,
  stub: palette.grey,
} as const satisfies Register;

const grey = { ...white, ground: palette.grey, sunken: palette.white } as const satisfies Register;

const arial = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
const heading = { weight: 700, tracking: "0em" } as const;

export const govuk = {
  label: SKIN_LABELS.govuk,
  palette,
  marks: { primary: palette.blue, secondary: palette.green, alert: palette.red },
  dark: "night",
  registers: {
    paper: white,
    bone: grey,
    band: white,
    night: grey,
    masthead: {
      ...light,
      scheme: "dark",
      ground: palette.black,
      sunken: palette.black,
      panel: palette.black,
      raised: palette.black,
      stub: palette.black,
      ink: palette.white,
      "ink-2": palette.white,
      "ink-3": palette["grey-mid"],
      "control-line": palette.white,
      rule: palette.white,
      "hairline-strong": palette["text-2"],
      hairline: palette["text-2"],
      accent: palette.white,
      "accent-strong": palette.white,
      "action-2": palette.black,
      "action-line": palette.white,
      "action-off": "#2a2d2e",
      segment: palette.white,
      "segment-ink": palette.black,
      ok: palette.white,
      warn: palette.white,
      danger: palette.white,
    },
  },
  fonts: { ...sibylline.fonts, display: arial, sans: arial, mono: 'ui-monospace, Menlo, Consolas, monospace' },
  radii: { xs: "0px", sm: "0px", md: "0px", lg: "0px", sheet: "0px" },
  shape: {
    "action-shadow": `0 2px 0 ${palette["green-shadow"]}`,
    "action-2-shadow": `0 2px 0 ${palette["grey-shadow"]}`,
    "control-width": "2px",
    "focus-width": "3px",
    "focus-offset": "0px",
    stripe: `10px solid ${palette.blue}`,
    "eyebrow-case": "none",
  },
  type: {
    display: { ...heading, size: "clamp(2rem, 1.6rem + 1.8vw, 3rem)", leading: 1.09 },
    h2: { ...heading, size: "clamp(1.5rem, 1.3rem + 0.9vw, 2.25rem)", leading: 1.11 },
    h3: { ...heading, size: "clamp(1.125rem, 1.05rem + 0.4vw, 1.5rem)", leading: 1.25 },
    lead: { size: "clamp(1.125rem, 1.05rem + 0.4vw, 1.5rem)", leading: 1.25, tracking: "0em" },
    body: { size: "clamp(1rem, 0.95rem + 0.2vw, 1.1875rem)", leading: 1.32 },
    control: { size: "clamp(1rem, 0.95rem + 0.2vw, 1.1875rem)", leading: 1, weight: 400 },
    eyebrow: { tracking: "0em", size: "0.875rem" },
  },
} as const satisfies Skin;

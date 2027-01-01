/** Warm paper, black ink, one lime accent, forest where the accent is read, and deep teal bands. */
import { radii } from "../scale.ts";
import type { Register, Skin } from "../skin.ts";
import { SKIN_LABELS } from "./names.ts";

export const palette = {
  /** The page. Never pure white. */
  paper: "#f5f2ee",
  "paper-2": "#f0ede8",
  bone: "#ede6d9",
  /** A sheet lying on the page. */
  sheet: "#fdfcfb",
  ink: "#0a0a0a",
  /** A fill, a dot or a mark. As text on paper it is 1.85:1, so `accent` is forest there. */
  lime: "#8bc540",
  "lime-bright": "#a6da6e",
  forest: "#1a6b3c",
  "forest-deep": "#124a2a",
  teal: "#0d2e2b",
  "teal-2": "#123b36",
  night: "#0e1116",
  /** Alerts and data marks on teal and night. */
  coral: "#ff7b54",
  /** A notice across the page. White on it is 7:1. */
  crimson: "#a3142b",
} as const;

const light = {
  scheme: "light",
  ink: palette.ink,
  "ink-2": "rgb(10 10 10 / 0.72)",
  "ink-3": "rgb(10 10 10 / 0.6)",
  "control-line": "rgb(10 10 10 / 0.52)",
  rule: "rgb(10 10 10 / 0.3)",
  "hairline-strong": "rgb(10 10 10 / 0.2)",
  hairline: "rgb(10 10 10 / 0.1)",
  emboss: "rgb(255 255 255 / 0.8)",
  accent: palette.forest,
  "accent-strong": palette["forest-deep"],
  action: palette.lime,
  "action-ink": palette.ink,
  "action-hover": palette.ink,
  "action-ink-hover": palette.lime,
  "action-2": "rgb(0 0 0 / 0)",
  "action-line": "rgb(10 10 10 / 0.25)",
  segment: palette.teal,
  "segment-ink": palette.paper,
  ok: palette.forest,
  warn: "#8a5a00",
  danger: "#b92d1b",
  notice: palette.crimson,
  "notice-ink": palette.sheet,
  scrim: "rgb(10 10 10 / 0.55)",
  focus: palette.forest,
  "focus-ink": palette.forest,
  "fall-near": "rgb(10 10 10 / 0.06)",
  fall: "rgb(13 46 43 / 0.13)",
} as const;

const dark = {
  scheme: "dark",
  ink: palette.paper,
  "ink-2": "rgb(245 242 238 / 0.82)",
  "ink-3": "rgb(245 242 238 / 0.66)",
  "control-line": "rgb(245 242 238 / 0.5)",
  rule: "rgb(245 242 238 / 0.34)",
  "hairline-strong": "rgb(245 242 238 / 0.26)",
  hairline: "rgb(245 242 238 / 0.12)",
  emboss: "rgb(0 0 0 / 0.32)",
  accent: palette.lime,
  "accent-strong": palette["lime-bright"],
  action: palette.lime,
  "action-ink": palette.ink,
  "action-hover": palette.paper,
  "action-ink-hover": palette.ink,
  "action-2": "rgb(0 0 0 / 0)",
  "action-line": "rgb(245 242 238 / 0.32)",
  segment: palette.lime,
  "segment-ink": palette.ink,
  ok: palette["lime-bright"],
  warn: "#f0c36b",
  danger: "#ff8a66",
  notice: palette.crimson,
  "notice-ink": palette.sheet,
  scrim: "rgb(10 10 10 / 0.55)",
  focus: palette.lime,
  "focus-ink": palette.lime,
  "fall-near": "rgb(0 0 0 / 0.24)",
  fall: "rgb(0 0 0 / 0.34)",
} as const;

const paper = {
  ...light,
  ground: palette.paper,
  sunken: palette["paper-2"],
  panel: palette.sheet,
  raised: palette.sheet,
  stub: palette.bone,
  "action-off": "#d7e5bd",
} as const satisfies Register;

export const sibylline = {
  label: SKIN_LABELS.sibylline,
  palette,
  marks: { primary: palette.lime, secondary: palette["lime-bright"], alert: palette.coral },
  /** Deep teal, so a dark page is still ours. Night stays for a terminal or a toast that lies on it. */
  dark: "band",
  registers: {
    paper,
    // The ochre is 4.43:1 in a bone well, so here it is a shade deeper. The lit edge is fainter, or it outshines its line.
    bone: {
      ...light,
      ground: palette.bone,
      sunken: "#e6dece",
      panel: palette.sheet,
      raised: palette.sheet,
      stub: "#e6dece",
      "action-off": "#d2ddae",
      emboss: "rgb(255 255 255 / 0.5)",
      warn: "#865700",
    },
    band: { ...dark, ground: palette.teal, sunken: "#0a2623", panel: palette["teal-2"], raised: "#17453f", stub: "#0a2623", "action-off": "#264c2f" },
    night: { ...dark, ground: palette.night, sunken: "#0a0c10", panel: "#151a21", raised: "#1b212a", stub: palette.teal, "action-off": "#27351e" },
    masthead: paper,
  },
  /** Each stack ends in a system face whose metrics `fonts/fallback.css` matches, so a late face moves nothing. */
  fonts: {
    display: '"Playfair Display", "Playfair Display Fallback", ui-serif, Georgia, serif',
    sans: '"DM Sans", "DM Sans Fallback", ui-sans-serif, system-ui, sans-serif',
    mono: '"JetBrains Mono", "JetBrains Mono Fallback", ui-monospace, Menlo, monospace',
  },
  radii,
  shape: {
    "action-shadow": "0 0 #0000",
    "action-2-shadow": "0 0 #0000",
    "control-width": "1px",
    "focus-width": "2px",
    "focus-offset": "3px",
    stripe: "1px solid rgb(10 10 10 / 0.2)",
    "eyebrow-case": "uppercase",
  },
} as const satisfies Skin;

/** Type, shape, depth and time that every skin starts from. Every size here is a role: pick the role, and the size follows. */

export type RadiusName = "xs" | "sm" | "md" | "lg" | "sheet";
export type FontName = "display" | "sans" | "mono";

export interface TypeRole {
  readonly font: FontName;
  readonly size: string;
  readonly leading: number;
  readonly tracking: string;
  readonly weight: 400 | 500 | 600 | 700;
}

export const typeRoles = {
  display: { font: "display", size: "clamp(2.75rem, 1.5rem + 4.6vw, 5.25rem)", leading: 1.04, tracking: "-0.03em", weight: 500 },
  h2: { font: "display", size: "clamp(2rem, 1.4rem + 2.2vw, 3.25rem)", leading: 1.06, tracking: "-0.02em", weight: 500 },
  h3: { font: "display", size: "clamp(1.375rem, 1.2rem + 0.65vw, 1.75rem)", leading: 1.2, tracking: "-0.012em", weight: 500 },
  lead: { font: "sans", size: "clamp(1.125rem, 1.06rem + 0.3vw, 1.25rem)", leading: 1.55, tracking: "-0.004em", weight: 400 },
  body: { font: "sans", size: "1.0625rem", leading: 1.6, tracking: "0em", weight: 400 },
  /** What a button says. */
  control: { font: "sans", size: "0.9375rem", leading: 1.25, tracking: "0em", weight: 600 },
  /** A line of a ledger. Its value is a weight heavier than its label. */
  row: { font: "sans", size: "0.9375rem", leading: 1.5, tracking: "0em", weight: 400 },
  ui: { font: "sans", size: "0.875rem", leading: 1.5, tracking: "0em", weight: 500 },
  micro: { font: "sans", size: "0.75rem", leading: 1.4, tracking: "0em", weight: 400 },
  /** Data, set in mono so that a column of figures aligns. */
  figure: { font: "mono", size: "1.5rem", leading: 1.2, tracking: "-0.02em", weight: 500 },
  total: { font: "mono", size: "1.25rem", leading: 1.3, tracking: "-0.01em", weight: 500 },
  money: { font: "mono", size: "0.9375rem", leading: 1.5, tracking: "-0.01em", weight: 500 },
  code: { font: "mono", size: "0.8125rem", leading: 1.7, tracking: "0em", weight: 400 },
  /** When a thing happened, under what happened. */
  note: { font: "mono", size: "0.75rem", leading: 1.5, tracking: "0em", weight: 400 },
  /** Labels a figure, a count or a column, and never sits above a heading. */
  eyebrow: { font: "mono", size: "0.6875rem", leading: 1.4, tracking: "0.1em", weight: 500 },
} as const satisfies Readonly<Record<string, TypeRole>>;

export type TypeRoleName = keyof typeof typeRoles;

/** Architectural corners. There is no larger step, so a control cannot become a pill. */
export const radii = {
  xs: "2px",
  sm: "4px",
  md: "6px",
  lg: "8px",
  sheet: "10px",
} as const satisfies Readonly<Record<RadiusName, string>>;

/** Written in register colours, so a shadow is tinted on paper and black on night. */
export const shadows = {
  soft: "0 1px 1px var(--color-fall-near), 0 2px 6px -2px var(--color-fall-near)",
  panel: "0 1px 1px var(--color-fall-near), 0 18px 28px -16px var(--color-fall)",
  lift: "0 1px 1px var(--color-fall-near), 0 24px 40px -18px var(--color-fall)",
} as const;

/** No curve here overshoots. */
export const easings = {
  /** Things that arrive or part. */
  snap: "cubic-bezier(0.16, 1, 0.3, 1)",
  /** Things that answer a pointer. */
  out: "cubic-bezier(0.165, 0.84, 0.44, 1)",
  /** A line being drawn. */
  draw: "cubic-bezier(0.5, 0, 0.2, 1)",
} as const;

export const durations = {
  press: "150ms",
  control: "300ms",
  tear: "640ms",
  strike: "1100ms",
} as const;

export const widths = {
  /** Running text: about 72 characters. */
  copy: "33rem",
  doc: "54rem",
  site: "82.5rem",
} as const;

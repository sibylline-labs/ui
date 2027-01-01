/**
 * What a skin is. A skin sets the values, a register is a ground with the inks that are legible on it, and components read
 * only the names. So a component never knows its skin, and nothing needs a `dark:` variant.
 */
import type { FontName, RadiusName, TypeRole, TypeRoleName } from "./scale.ts";

export interface Register {
  readonly scheme: "light" | "dark";
  /** Surfaces: the page or band, a well cut into it, a sheet on it, and a sheet over that. */
  readonly ground: string;
  readonly sunken: string;
  readonly panel: string;
  readonly raised: string;
  /** The half of a ticket or a counterfoil that tears off. */
  readonly stub: string;
  /** Text: primary, secondary, and captions. */
  readonly ink: string;
  readonly "ink-2": string;
  readonly "ink-3": string;
  /** Lines, strongest first. `control-line` bounds a field, so it holds 3:1. `emboss` is the lit edge under a hairline. */
  readonly "control-line": string;
  readonly rule: string;
  readonly "hairline-strong": string;
  readonly hairline: string;
  readonly emboss: string;
  /** The accent where it is read: emphasised words, links, rules. */
  readonly accent: string;
  readonly "accent-strong": string;
  /** The primary action, under a pointer, and while it cannot be pressed (its label is then `ink-3`). */
  readonly action: string;
  readonly "action-ink": string;
  readonly "action-hover": string;
  readonly "action-ink-hover": string;
  readonly "action-off": string;
  /** The secondary action. Its label is `ink`. */
  readonly "action-2": string;
  readonly "action-line": string;
  /** The chosen item of a segmented control or a tab list. */
  readonly segment: string;
  readonly "segment-ink": string;
  /** Status, always beside a word or a mark. */
  readonly ok: string;
  readonly warn: string;
  readonly danger: string;
  /** A solid block that has to be read first: a demonstrator notice, or a trigger that is live. */
  readonly notice: string;
  readonly "notice-ink": string;
  /** What dims the page behind a dialog or a sheet. */
  readonly scrim: string;
  /** The focus ring, and the line inside it. Where one colour is enough the two are the same. */
  readonly focus: string;
  readonly "focus-ink": string;
  /** What a floating sheet's shadow is drawn in. */
  readonly "fall-near": string;
  readonly fall: string;
}

/**
 * `paper` is the page, `bone` a step off it, `band` a focal band, `night` the foot of a page or a terminal, and `masthead`
 * the bar across the top.
 */
export const REGISTER_NAMES = ["paper", "bone", "band", "night", "masthead"] as const;
export type RegisterName = (typeof REGISTER_NAMES)[number];

/** Measures that are a skin's character and not a colour. Each becomes a custom property of the same name. */
export interface Shape {
  /** Under a primary and a secondary action. `0 0 #0000` is none. */
  readonly "action-shadow": string;
  readonly "action-2-shadow": string;
  readonly "control-width": string;
  readonly "focus-width": string;
  readonly "focus-offset": string;
  /** The rule under a masthead. */
  readonly stripe: string;
  readonly "eyebrow-case": "uppercase" | "none";
}

/** A skin's named raw colours, for artwork and renderers that no CSS register reaches. */
export type ColorPalette = Readonly<Record<string, string>>;

export interface Skin<Colours extends ColorPalette = ColorPalette> {
  readonly label: string;
  /** Named raw colours of this skin, for artwork that no register reaches. Components read register tokens instead. */
  readonly palette: Colours;
  /** Brand colours for marks and fills. They reach CSS as `--mark-*` and never as a text colour. */
  readonly marks: Readonly<Record<"primary" | "secondary" | "alert", string>>;
  readonly registers: Readonly<Record<RegisterName, Register>>;
  /** The register the whole page takes when a person or their device asks for dark. */
  readonly dark: RegisterName;
  readonly fonts: Readonly<Record<FontName, string>>;
  readonly radii: Readonly<Record<RadiusName, string>>;
  readonly shape: Shape;
  readonly type?: Readonly<Partial<Record<TypeRoleName, Partial<Omit<TypeRole, "font">>>>>;
}

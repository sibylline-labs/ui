/** Every pairing a skin must hold under WCAG 2.2 AA, with its ratio. CI fails when one is short. */
import { contrast } from "./contrast.ts";
import { REGISTER_NAMES, type Register, type RegisterName, type Skin } from "./skin.ts";

export const SURFACES = ["ground", "sunken", "panel", "raised", "stub"] as const satisfies readonly (keyof Register)[];
export const INKS = ["ink", "ink-2", "ink-3", "accent", "accent-strong", "ok", "warn", "danger"] as const satisfies readonly (keyof Register)[];
export type Ink = (typeof INKS)[number];

/** Text (1.4.3), and the edge of a control or a focus ring (1.4.11). */
export const AA = { text: 4.5, edge: 3 } as const;

/** Minimum contrast between a secondary action's fill or border and the surface under it, so it never blends in. */
export const SECONDARY_SURFACE = 1.2;

export interface Proof {
  readonly register: RegisterName;
  readonly foreground: keyof Register;
  readonly background: keyof Register;
  readonly ratio: number;
  readonly needs: number;
}

/** A label and the fill under it. A translucent fill is judged over each surface it can lie on. */
const LABELS = [
  ["action-ink", "action"],
  ["action-ink-hover", "action-hover"],
  ["ink-3", "action-off"],
  ["ink", "action-2"],
  ["segment-ink", "segment"],
  ["notice-ink", "notice"],
] as const satisfies readonly (readonly [keyof Register, keyof Register])[];

function registerProofs(register: RegisterName, on: Register): Proof[] {
  const lowest = (foreground: keyof Register, background: keyof Register): number =>
    Math.min(...SURFACES.map((surface) => contrast(on[foreground], on[background], on[surface])));
  const text = INKS.flatMap((ink) =>
    SURFACES.map((surface) => ({ register, foreground: ink, background: surface, ratio: contrast(on[ink], on[surface]), needs: AA.text })),
  );
  const labels = LABELS.map(([foreground, background]) => ({ register, foreground, background, ratio: lowest(foreground, background), needs: AA.text }));
  const edges = SURFACES.map((surface) => ({
    register,
    foreground: "control-line" as const,
    background: surface,
    ratio: contrast(on["control-line"], on[surface]),
    needs: AA.edge,
  }));
  // A secondary action stands off a surface when either its fill or its border separates from it.
  const secondary = SURFACES.map((surface): Proof => {
    const [fill, line] = [contrast(on["action-2"], on[surface]), contrast(on["action-line"], on[surface])];
    const foreground = fill >= line ? "action-2" : "action-line";
    return { register, foreground, background: surface, ratio: Math.max(fill, line), needs: SECONDARY_SURFACE };
  });
  // A two-colour ring is seen when either colour stands out from the surface and the two stand out from each other.
  const ring = SURFACES.map((surface): Proof => {
    const [outer, inner] = [contrast(on.focus, on[surface]), contrast(on["focus-ink"], on[surface])];
    const foreground = outer >= inner ? "focus" : "focus-ink";
    return { register, foreground, background: surface, ratio: Math.max(outer, inner), needs: AA.edge };
  });
  const pair: Proof[] =
    on.focus === on["focus-ink"]
      ? []
      : [{ register, foreground: "focus-ink", background: "focus", ratio: contrast(on["focus-ink"], on.focus), needs: AA.edge }];
  return [...text, ...labels, ...edges, ...secondary, ...ring, ...pair];
}

export const contrastProofs = (skin: Skin): Proof[] => REGISTER_NAMES.flatMap((name) => registerProofs(name, skin.registers[name]));

/** The lowest contrast of an ink on any surface of its register, for whatever quotes a ratio. */
export const lowestContrast = (register: Register, ink: Ink): number =>
  Math.min(...SURFACES.map((surface) => contrast(register[ink], register[surface])));

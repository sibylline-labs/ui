import { describe, expect, test } from "bun:test";
import { contrast, contrastProofs, REGISTER_NAMES, SKIN_NAMES, skins } from "../src/tokens/index.ts";

// admits: algorithmic: WCAG luminance is arithmetic, and a slip in it would pass every pair below.
test("contrast agrees with published ratios", () => {
  expect(contrast("#000000", "#ffffff")).toBe(21);
  expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  expect(contrast("#8bc540", "#f5f2ee")).toBeCloseTo(1.85, 2);
  expect(contrast("rgb(10 10 10 / 0.6)", "#f5f2ee")).toBeCloseTo(5.07, 2);
});

// admits: algorithmic: a translucent fill has no contrast of its own, and reading it as opaque would report a false pass.
test("a translucent background is judged over its ground", () => {
  expect(contrast("#000000", "rgb(0 0 0 / 0)", "#ffffff")).toBe(21);
  expect(() => contrast("#000000", "rgb(0 0 0 / 0)")).toThrow("translucent");
  expect(() => contrast("red", "#ffffff")).toThrow("cannot read");
});

describe.each([...SKIN_NAMES])("%s", (name) => {
  const proofs = contrastProofs(skins[name]);

  // admits: algorithmic: hundreds of pairs, some translucent, that nobody can judge by eye.
  test("holds WCAG 2.2 AA in every register", () => {
    expect(new Set(proofs.map(({ register }) => register))).toEqual(new Set(REGISTER_NAMES));
    expect(proofs.filter(({ ratio, needs }) => !(ratio >= needs))).toEqual([]);
  });
});

// admits: algorithmic: proves the gate can fail, in the text, label, secondary-surface and two-colour focus branches alike.
test("a weak ink, label, secondary button surface or focus ring is caught", () => {
  const { govuk } = skins;
  const weak = {
    ...govuk.registers.paper,
    accent: "#8bc540",
    "action-ink": "#00aa55",
    "action-2": "#ffffff",
    "action-line": "rgb(0 0 0 / 0)",
    "focus-ink": "#ffee00",
  };
  const caught = contrastProofs({ ...govuk, registers: { ...govuk.registers, paper: weak } }).filter(({ ratio, needs }) => ratio < needs);
  expect(new Set(caught.map(({ foreground }) => foreground))).toEqual(new Set(["accent", "action-ink", "action-2", "focus", "focus-ink"]));
});

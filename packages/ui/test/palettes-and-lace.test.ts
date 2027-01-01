import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { laceOf, SEAL_VIEW_BOX, sealOf } from "../src/seal.ts";
import { palettes, SKIN_NAMES, skins } from "../src/tokens/index.ts";

const PACKAGE = join(import.meta.dir, "..");
const SCRATCH = join(PACKAGE, "../../data/scratch");
let room = "";

beforeAll(() => {
  mkdirSync(SCRATCH, { recursive: true });
  room = mkdtempSync(join(SCRATCH, "palettes-"));
});
afterAll(() => rmSync(room, { recursive: true, force: true }));

function run(cwd: string, ...command: string[]): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, stdin: "ignore" });
  if (exitCode !== 0) throw new Error(`${command[0]} exited ${exitCode}: ${stderr.toString()}`);
  return stdout.toString();
}

const RECEIPTS = Array.from({ length: 400 }, (_, i) => `rcpt_4Kd81xWq ${1234 + i / 100} USD`);
const drawnLace = (id: string): string => JSON.stringify(laceOf(id));

// admits: boundary-io: verifies the packed @sibylline-labs/ui/tokens subpath exports every skin's named palette under plain Node with no workspace resolution, and that exported palette entries match the colours wired into skin registers and marks.
test("palettes and skins expose every skin's named colours and survive Node tarball packing", () => {
  expect(Object.keys(palettes)).toEqual([...SKIN_NAMES]);
  for (const name of SKIN_NAMES) {
    const palette = palettes[name];
    expect(palette).toEqual(skins[name].palette);
    expect(Object.keys(palette).length).toBeGreaterThanOrEqual(7);
    for (const value of Object.values(palette)) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  }

  expect(palettes.sibylline).toEqual(palettes.fluid);
  expect(palettes.fluid.paper).toBe(skins.fluid.registers.paper.ground);
  expect(palettes.fluid["paper-2"]).toBe(skins.fluid.registers.paper.sunken);
  expect(palettes.fluid.bone).toBe(skins.fluid.registers.bone.ground);
  expect(palettes.fluid.sheet).toBe(skins.fluid.registers.paper.panel);
  expect(palettes.fluid.ink).toBe(skins.fluid.registers.paper.ink);
  expect(palettes.fluid.lime).toBe(skins.fluid.marks.primary);
  expect(palettes.fluid["lime-bright"]).toBe(skins.fluid.marks.secondary);
  expect(palettes.fluid.forest).toBe(skins.fluid.registers.paper.accent);
  expect(palettes.fluid["forest-deep"]).toBe(skins.fluid.registers.paper["accent-strong"]);
  expect(palettes.fluid.teal).toBe(skins.fluid.registers.band.ground);
  expect(palettes.fluid["teal-2"]).toBe(skins.fluid.registers.band.panel);
  expect(palettes.fluid.night).toBe(skins.fluid.registers.night.ground);
  expect(palettes.fluid.coral).toBe(skins.fluid.marks.alert);
  expect(palettes.gbr.flame).toBe(skins.gbr.marks.primary);
  expect(palettes.gbr.rail).toBe(skins.gbr.marks.secondary);
  expect(palettes.govuk.green).toBe(skins.govuk.registers.paper.action);
  expect(palettes.govuk.yellow).toBe(skins.govuk.registers.paper.focus);

  run(PACKAGE, "bun", "pm", "pack", "--ignore-scripts", "--destination", room);
  run(room, "tar", "-xzf", [...new Bun.Glob("*.tgz").scanSync(room)][0] ?? "");
  const script = `
    import { palettes, skins } from "@sibylline-labs/ui/tokens";
    console.log(JSON.stringify({
      names: Object.keys(palettes),
      fluidLime: palettes.fluid.lime,
      fluidMatchesSkin: palettes.fluid.teal === skins.fluid.palette.teal,
      gbrFlame: palettes.gbr.flame,
      govukGreen: palettes.govuk.green,
    }));
  `;
  expect(JSON.parse(run(join(room, "package"), "node", "--input-type=module", "-e", script))).toEqual({
    names: ["sibylline", "fluid", "gbr", "govuk"],
    fluidLime: "#8bc540",
    fluidMatchesSkin: true,
    gbrFlame: "#e2231a",
    govukGreen: "#00703c",
  });
});

// admits: algorithmic: PRNG seeding, single-band 6-thread weave, distinctness across neighbouring ids and vs sealOf, and trigonometric curve extrema inside SEAL_VIEW_BOX cannot be verified by types or lint.
test("laceOf draws deterministic single-band lace distinct per id and from sealOf, with every thread inside SEAL_VIEW_BOX", () => {
  expect(RECEIPTS.map(drawnLace)).toEqual(RECEIPTS.map(drawnLace));
  expect(new Set(RECEIPTS.map(drawnLace)).size).toBe(RECEIPTS.length);

  for (const id of RECEIPTS.slice(0, 50)) {
    const lace = laceOf(id);
    const seal = sealOf(id);
    expect(lace.threads).toHaveLength(6);
    expect(seal.threads.length).toBeGreaterThan(lace.threads.length);
    expect(lace.threads).not.toEqual(seal.threads);
  }

  const reach = -Number(SEAL_VIEW_BOX.split(" ")[0]);
  const furthest = RECEIPTS.flatMap((id) => laceOf(id).threads).map((path) => {
    const ends = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[CZ])/g)];
    return Math.max(...ends.map(([, x, y]) => Math.hypot(Number(x), Number(y))));
  });
  expect(Math.max(...furthest)).toBeGreaterThan(reach * 0.9);
  expect(Math.max(...furthest)).toBeLessThan(reach);
});

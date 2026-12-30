import { expect, test } from "bun:test";
import { SEAL_VIEW_BOX, sealOf } from "../src/seal.ts";

const RECEIPTS = Array.from({ length: 400 }, (_, i) => `rcpt_4Kd81xWq ${1234 + i / 100} USD`);
const drawn = (id: string): string => JSON.stringify(sealOf(id));

// admits: algorithmic: a seeded generator that drops bits would draw neighbouring receipts alike, and a person compares by eye.
test("a receipt always draws its own seal, and one cent draws another", () => {
  expect(RECEIPTS.map(drawn)).toEqual(RECEIPTS.map(drawn));
  expect(new Set(RECEIPTS.map(drawn)).size).toBe(RECEIPTS.length);
});

// admits: algorithmic: the bands swell by amounts drawn at random, and a card clips whatever leaves the box.
test("no thread leaves the box it is drawn in", () => {
  const reach = -Number(SEAL_VIEW_BOX.split(" ")[0]);
  const furthest = RECEIPTS.flatMap((id) => sealOf(id).threads).map((path) => {
    // Every curve ends on the thread. Its other two pairs are handles.
    const ends = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[CZ])/g)];
    return Math.max(...ends.map(([, x, y]) => Math.hypot(Number(x), Number(y))));
  });
  expect(Math.max(...furthest)).toBeGreaterThan(reach * 0.9);
  expect(Math.max(...furthest)).toBeLessThan(reach);
});

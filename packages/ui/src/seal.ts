/**
 * The seal: a guilloché rosette, the lace engraved on banknotes, drawn from a receipt's own id. The same id always draws
 * the same rosette and a changed one draws another, so two receipts can be told apart by eye. It is a fingerprint to
 * compare, not a signature: anyone who knows the id can draw it.
 */

export interface SealDrawing {
  /** Each thread is one closed path in a `SEAL_VIEW_BOX`. */
  readonly threads: readonly string[];
  /** A few degrees off true, as a hand-struck seal lands. */
  readonly turn: number;
}

const REACH = 68;
export const SEAL_VIEW_BOX = `${-REACH} ${-REACH} ${REACH * 2} ${REACH * 2}`;

/** A seeded stream of numbers in [0, 1): xmur3 to spread the id over 128 bits, then sfc32. */
function numbersFrom(id: string): () => number {
  let hash = 1779033703 ^ id.length;
  for (const char of id) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  const word = (): number => {
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    hash ^= hash >>> 16;
    return hash >>> 0;
  };
  let [a, b, c, d] = [word(), word(), word(), word()];
  return () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 2 ** 32;
  };
}

/** A ring of `threads` waves, evenly out of phase, whose centre line swells into `petals`. */
interface Band {
  readonly radius: number;
  readonly petals: number;
  readonly swell: number;
  readonly lobes: number;
  readonly amplitude: number;
  readonly threads: number;
}

const pair = (x: number, y: number): string => `${x.toFixed(2)} ${y.toFixed(2)}`;

/** r(t) = radius + swell cos(petals t) + amplitude cos(lobes t + phase), as cubic curves through its exact tangents. */
function thread({ radius, petals, swell, lobes, amplitude }: Band, phase: number): string {
  const at = (t: number) => {
    const r = radius + swell * Math.cos(petals * t) + amplitude * Math.cos(lobes * t + phase);
    const slope = -petals * swell * Math.sin(petals * t) - lobes * amplitude * Math.sin(lobes * t + phase);
    return { x: r * Math.cos(t), y: r * Math.sin(t), dx: slope * Math.cos(t) - r * Math.sin(t), dy: slope * Math.sin(t) + r * Math.cos(t) };
  };
  const steps = lobes * 4;
  const third = (2 * Math.PI) / steps / 3;
  let from = at(0);
  let path = `M${pair(from.x, from.y)}`;
  for (let step = 1; step <= steps; step += 1) {
    const to = at((step / steps) * 2 * Math.PI);
    path += `C${pair(from.x + from.dx * third, from.y + from.dy * third)} ${pair(to.x - to.dx * third, to.y - to.dy * third)} ${pair(to.x, to.y)}`;
    from = to;
  }
  return `${path}Z`;
}

const weave = (band: Band): string[] => Array.from({ length: band.threads }, (_, i) => thread(band, (2 * Math.PI * i) / band.threads));

/** Numbers drawn from the id, in a range. Every wave count is a multiple of the petals, so each petal is woven alike. */
function draws(id: string) {
  const next = numbersFrom(id);
  const between = (low: number, high: number): number => low + next() * (high - low);
  const whole = (low: number, high: number): number => Math.floor(between(low, high + 1));
  const petals = whole(5, 11);
  const lobes = (low: number, high: number): number => petals * whole(Math.ceil(low / petals), Math.floor(high / petals));
  return { between, whole, petals, lobes };
}

/** Two bands, one inside the other. */
export function sealOf(id: string): SealDrawing {
  const { between, whole, petals, lobes } = draws(id);
  const outer: Band = { radius: 52, petals, swell: between(2.4, 5), lobes: lobes(18, 34), amplitude: between(6.5, 9.8), threads: whole(4, 6) };
  const inner: Band = { radius: between(36, 38), petals, swell: between(-3.4, 3), lobes: lobes(24, 40), amplitude: between(3.4, 4.8), threads: whole(3, 5) };
  return { threads: [...weave(outer), ...weave(inner)], turn: Number(between(-15, -5).toFixed(1)) };
}

/** What a sheet is printed on: one band, and a finer one than a seal's, because it is printed far larger. */
export function laceOf(id: string): SealDrawing {
  const { between, petals, lobes } = draws(id);
  const band: Band = { radius: 52, petals, swell: between(3, 5), lobes: lobes(44, 60), amplitude: between(8, 9.8), threads: 6 };
  return { threads: weave(band), turn: Number(between(-15, -5).toFixed(1)) };
}

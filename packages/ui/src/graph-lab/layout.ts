/**
 * Three deterministic drawings of one graph scene (`bands`, `radial`, `web`):
 *  - `bands`: hops as columns, with generous uppercase-aware card widths, layer bands strictly
 *    enclosing every child card, fanned ports, and collision-free bypass arcs so skip-layer edges
 *    never run behind unrelated intermediate nodes.
 *  - `radial`: balanced 360° concentric rings with angular barycentre ordering.
 *  - `web`: flat typed-array force layout with reusable open-addressed spatial grid.
 */
import { append, type Scene, type SceneEdge, type SceneNode } from "./scene.ts";

export type LayoutKind = "bands" | "radial" | "web";

export type Point = { readonly x: number; readonly y: number };
export type Box = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
export type BandRect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
export type Label = { readonly angle: number; readonly anchor: "start" | "end" };

export type Guide =
  | {
      readonly kind: "column";
      readonly x: number;
      readonly top: number;
      readonly bottom: number;
      readonly width: number;
      readonly text: string;
      readonly contentTop?: number | undefined;
      readonly contentBottom?: number | undefined;
    }
  | { readonly kind: "ring"; readonly r: number; readonly text: string };

export type ColumnGuide = Extract<Guide, { readonly kind: "column" }>;
export type RingGuide = Extract<Guide, { readonly kind: "ring" }>;

/** Horizontal world-space padding kept between the widest Bands card and its column container border. */
export const BAND_PAD_X = 26;

/** Outset of interactive focus, hover, and blast-radius halos painted around a node card. */
export const CARD_HALO_OUTSET = 4;

/**
 * World-space top-left rectangle painted for a Bands layer column container (`drawGuides()`),
 * shared by layout bounds, Canvas 2D rendering, and geometry containment tests.
 */
export function columnBandRect(g: ColumnGuide): BandRect {
  return { x: g.x - g.width / 2, y: g.top - 14, w: g.width, h: g.bottom - g.top + 24 };
}

/**
 * World-space bounding box of a band column's eyebrow heading (`LAYER N · count`), sized for the
 * renderer's capped heading font (`<= 22px` world units above `g.top - 20`) so bypass routes
 * strictly avoid striking through any layer heading.
 */
export function columnHeadingBox(g: ColumnGuide): Box {
  const w = Math.min(g.width + 16, Math.max(96, g.text.length * 14 + 16));
  return { x: g.x, y: g.top - 31, w, h: 30 };
}

/**
 * World-space bounding box of a concentric ring's 12 o'clock heading (`LAYER N · count` or
 * `HOP N · count`), sized for the renderer's capped heading font (`<= 22px` world units) and
 * centred on `(0, -g.r)` where the dashed guide arc breaks cleanly around the label.
 */
export function ringHeadingBox(g: RingGuide): Box {
  const w = Math.max(96, g.text.length * 13.5 + 24);
  return { x: 0, y: -g.r, w, h: 28 };
}

export type Route = {
  readonly d: string;
  readonly mid: Point;
  readonly curve: "cubic" | "quad";
  readonly p0: Point;
  readonly c1: Point;
  readonly c2?: Point;
  readonly p1: Point;
};

export type Layout = {
  readonly kind: LayoutKind;
  readonly shape: "pill" | "dot";
  readonly boxes: ReadonlyMap<string, Box>;
  readonly routes: ReadonlyMap<string, Route>;
  readonly labels: ReadonlyMap<string, Label>;
  readonly guides: readonly Guide[];
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
};

const SERVICE_H = 34;
const LEAF_H = 26;

/**
 * Character-class width estimate calibrated against DM Sans, Arial, and Linux sans-serif fallback
 * metrics so identifiers never truncate in any skin while avoiding wide blank tails on all-caps keys.
 */
const nameWidth = (name: string, letter: number): number =>
  [...name].reduce(
    (sum, char) =>
      sum +
      letter *
        (/[MW]/.test(char)
          ? 1.52
          : /[mw]/.test(char)
            ? 1.38
            : /[IJ]/.test(char)
              ? 0.72
              : /[A-Z]/.test(char)
                ? 1.2
                : char === "_"
                  ? 1.12
                  : /[0-9]/.test(char)
                    ? 1.0
                    : /[ijlft1]/.test(char)
                      ? 0.65
                      : 1),
    0,
  );

export function pillSize(n: SceneNode): { w: number; h: number } {
  const service = n.kind === "svc";
  const text = nameWidth(n.name, service ? 7.6 : 6.8) + (service ? 48 : 40) + (n.fold ? 18 : 0);
  return {
    w: Math.round(Math.min(service ? 264 : 248, Math.max(service ? 120 : 84, text))),
    h: service ? SERVICE_H : LEAF_H,
  };
}

export function dotRadius(n: SceneNode): number {
  if (n.kind === "svc") return 9;
  return n.fold ? 7 : 5;
}

function boundsOf(boxes: ReadonlyMap<string, Box>, pad: number, extra: Point[] = []) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const b of boxes.values()) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
  }
  for (const p of extra) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

const f = (n: number) => n.toFixed(1);
const cubicMid = (p0: number, c1: number, c2: number, p1: number) => 0.125 * p0 + 0.375 * c1 + 0.375 * c2 + 0.125 * p1;

function cubicRoute(p0: Point, c1: Point, c2: Point, p1: Point): Route {
  return {
    d: `M${f(p0.x)},${f(p0.y)} C${f(c1.x)},${f(c1.y)} ${f(c2.x)},${f(c2.y)} ${f(p1.x)},${f(p1.y)}`,
    mid: { x: cubicMid(p0.x, c1.x, c2.x, p1.x), y: cubicMid(p0.y, c1.y, c2.y, p1.y) },
    curve: "cubic",
    p0,
    c1,
    c2,
    p1,
  };
}

function quadRoute(p0: Point, c1: Point, p1: Point): Route {
  return {
    d: `M${f(p0.x)},${f(p0.y)} Q${f(c1.x)},${f(c1.y)} ${f(p1.x)},${f(p1.y)}`,
    mid: { x: (p0.x + 2 * c1.x + p1.x) / 4, y: (p0.y + 2 * c1.y + p1.y) / 4 },
    curve: "quad",
    p0,
    c1,
    p1,
  };
}

function neighbours(scene: Scene): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of scene.edges) {
    if (e.from === e.to) continue;
    append(out, e.from, e.to);
    append(out, e.to, e.from);
  }
  return out;
}

const KIND_ORDER: Record<string, number> = {
  svc: 0,
  door: 1,
  res: 2,
  obj: 3,
  wire: 4,
  secret: 5,
  flag: 6,
  config: 7,
};
const byKindName = (a: SceneNode, b: SceneNode) =>
  (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || Number(a.fold) - Number(b.fold) || a.name.localeCompare(b.name);

// ---------------------------------------------------------------------------------------------------
// Bands
// ---------------------------------------------------------------------------------------------------

const WRAP_GAP = 18;
const ROW_GAP = 8;
const SERVICE_BREAK = 10;

function stackColumn(list: readonly SceneNode[], size: ReadonlyMap<string, { w: number; h: number }>, y: Map<string, number>): void {
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const n = list[i] as SceneNode;
    const prev = i > 0 ? (list[i - 1] as SceneNode) : null;
    if (prev && prev.kind === "svc" && n.kind !== "svc") total += SERVICE_BREAK;
    total += (size.get(n.id)?.h ?? LEAF_H) + ROW_GAP;
  }
  let at = -total / 2;
  for (let i = 0; i < list.length; i++) {
    const n = list[i] as SceneNode;
    const prev = i > 0 ? (list[i - 1] as SceneNode) : null;
    if (prev && prev.kind === "svc" && n.kind !== "svc") at += SERVICE_BREAK;
    const h = size.get(n.id)?.h ?? LEAF_H;
    y.set(n.id, at + h / 2);
    at += h + ROW_GAP;
  }
}

function orderColumns(
  scene: Scene,
  cols: Map<number, SceneNode[]>,
  keys: readonly number[],
  size: ReadonlyMap<string, { w: number; h: number }>,
  y: Map<string, number>,
): void {
  const near = neighbours(scene);
  for (const k of keys) {
    const list = (cols.get(k) ?? []).toSorted(byKindName);
    cols.set(k, list);
    stackColumn(list, size, y);
  }
  const bary = (n: SceneNode, from: ReadonlySet<number>) => {
    let sum = 0;
    let count = 0;
    for (const m of near.get(n.id) ?? []) {
      const o = scene.nodes.get(m);
      if (o && from.has(o.side * o.depth)) {
        sum += y.get(m) ?? 0;
        count += 1;
      }
    }
    return count === 0 ? (y.get(n.id) ?? 0) : sum / count;
  };
  const centre = keys.indexOf(0) === -1 ? 0 : keys.indexOf(0);
  for (let pass = 0; pass < 4; pass++) {
    const order = pass % 2 === 0 ? [...keys.slice(centre + 1), ...keys.slice(0, centre).toReversed()] : [...keys].toReversed();
    for (const k of order) {
      const towardRoot = new Set([k > 0 ? k - 1 : k + 1, k + (pass % 2 === 0 ? 0 : k > 0 ? 1 : -1)]);
      const list = cols.get(k) ?? [];
      const scored = list.map((n) => ({ n, b: bary(n, towardRoot) }));
      scored.sort((a, b) => (a.n.kind === "svc" ? 0 : 1) - (b.n.kind === "svc" ? 0 : 1) || a.b - b.b || byKindName(a.n, b.n));
      const sorted = scored.map((s) => s.n);
      cols.set(k, sorted);
      stackColumn(sorted, size, y);
    }
  }
}

/** Spread attachment offsets evenly along a node's vertical face so high-fan hubs radiate cleanly. */
function computePortOffsets(edges: readonly SceneEdge[], boxes: ReadonlyMap<string, Box>): { outY: Map<string, number>; inY: Map<string, number> } {
  const byOutFace = new Map<string, { id: string; otherY: number }[]>();
  const byInFace = new Map<string, { id: string; otherY: number }[]>();
  for (const e of edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) continue;
    const side = b.x >= a.x ? "R" : "L";
    append(byOutFace, `${e.from}:${side}`, { id: e.id, otherY: b.y });
    append(byInFace, `${e.to}:${side === "R" ? "L" : "R"}`, { id: e.id, otherY: a.y });
  }
  const distribute = (groups: Map<string, { id: string; otherY: number }[]>) => {
    const offsets = new Map<string, number>();
    for (const [key, list] of groups) {
      if (list.length <= 1) continue;
      const nodeId = key.slice(0, key.lastIndexOf(":"));
      const h = boxes.get(nodeId)?.h ?? LEAF_H;
      const span = Math.min(h * 0.68, 22);
      list.sort((a, b) => a.otherY - b.otherY || a.id.localeCompare(b.id));
      for (let i = 0; i < list.length; i++) {
        const t = i / (list.length - 1) - 0.5;
        offsets.set(list[i]!.id, t * span);
      }
    }
    return offsets;
  };
  return { outY: distribute(byOutFace), inY: distribute(byInFace) };
}

function sampleCubic(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return {
    x: u2 * u * p0.x + 3 * u2 * t * c1.x + 3 * u * t2 * c2.x + t2 * t * p1.x,
    y: u2 * u * p0.y + 3 * u2 * t * c1.y + 3 * u * t2 * c2.y + t2 * t * p1.y,
  };
}

function sampleQuad(p0: Point, c1: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c1.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * c1.y + t * t * p1.y,
  };
}

function sampleRoutePoint(route: Route, t: number): Point {
  return route.curve === "cubic" && route.c2
    ? sampleCubic(route.p0, route.c1, route.c2, route.p1, t)
    : sampleQuad(route.p0, route.c1, route.p1, t);
}

function routeHitsBoxes(route: Route, boxes: readonly Box[], pad = 6, steps = 40): boolean {
  if (boxes.length === 0) return false;
  const minX = Math.min(route.p0.x, route.c1.x, route.c2?.x ?? route.c1.x, route.p1.x);
  const maxX = Math.max(route.p0.x, route.c1.x, route.c2?.x ?? route.c1.x, route.p1.x);
  const minY = Math.min(route.p0.y, route.c1.y, route.c2?.y ?? route.c1.y, route.p1.y);
  const maxY = Math.max(route.p0.y, route.c1.y, route.c2?.y ?? route.c1.y, route.p1.y);
  const candidates = boxes.filter(
    (b) => !(b.x + b.w / 2 + pad < minX || b.x - b.w / 2 - pad > maxX || b.y + b.h / 2 + pad < minY || b.y - b.h / 2 - pad > maxY),
  );
  if (candidates.length === 0) return false;
  for (let i = 1; i < steps; i++) {
    const pt = sampleRoutePoint(route, i / steps);
    for (const b of candidates) {
      if (Math.abs(pt.x - b.x) <= b.w / 2 + pad && Math.abs(pt.y - b.y) <= b.h / 2 + pad) return true;
    }
  }
  return false;
}

function routeHitsObstacles(
  route: Route,
  boxes: ReadonlyMap<string, Box>,
  ignoreA: string,
  ignoreB: string,
  extraBoxes: readonly Box[] = [],
  pad = 4,
  extraPad = 6,
): boolean {
  const minX = Math.min(route.p0.x, route.c1.x, route.c2?.x ?? route.c1.x, route.p1.x);
  const maxX = Math.max(route.p0.x, route.c1.x, route.c2?.x ?? route.c1.x, route.p1.x);
  const minY = Math.min(route.p0.y, route.c1.y, route.c2?.y ?? route.c1.y, route.p1.y);
  const maxY = Math.max(route.p0.y, route.c1.y, route.c2?.y ?? route.c1.y, route.p1.y);
  const candidates: { readonly box: Box; readonly pad: number }[] = [];
  for (const [id, b] of boxes) {
    if (id === ignoreA || id === ignoreB) continue;
    if (b.x + b.w / 2 + pad < minX || b.x - b.w / 2 - pad > maxX || b.y + b.h / 2 + pad < minY || b.y - b.h / 2 - pad > maxY) continue;
    candidates.push({ box: b, pad });
  }
  for (const b of extraBoxes) {
    if (b.x + b.w / 2 + extraPad < minX || b.x - b.w / 2 - extraPad > maxX || b.y + b.h / 2 + extraPad < minY || b.y - b.h / 2 - extraPad > maxY) continue;
    candidates.push({ box: b, pad: extraPad });
  }
  if (candidates.length === 0) return false;
  const STEPS = 32;
  for (let i = 1; i < STEPS; i++) {
    const pt = sampleRoutePoint(route, i / STEPS);
    for (const { box: b, pad: p } of candidates) {
      if (Math.abs(pt.x - b.x) <= b.w / 2 + p && Math.abs(pt.y - b.y) <= b.h / 2 + p) return true;
    }
  }
  return false;
}

function curveYExtrema(route: Route): readonly Point[] {
  let minPt = route.p0;
  let maxPt = route.p0;
  const STEPS = 24;
  for (let i = 1; i < STEPS; i++) {
    const pt = sampleRoutePoint(route, i / STEPS);
    if (pt.y < minPt.y) minPt = pt;
    if (pt.y > maxPt.y) maxPt = pt;
  }
  return [minPt, maxPt];
}

/**
 * Route edges between band columns. Direct edges that stay clear of unrelated cards and column
 * headings use a smooth horizontal S-curve; edges that would cut behind an intermediate card or
 * graze a layer heading solve exact cubic apex control points clear above all headings or below
 * the band bottom.
 */
function routeBands(
  scene: Scene,
  boxes: ReadonlyMap<string, Box>,
  bandTop: number,
  bandBottom: number,
  headingBoxes: readonly Box[],
): { readonly routes: Map<string, Route>; readonly extraPoints: Point[] } {
  const routes = new Map<string, Route>();
  const extraPoints: Point[] = [];
  const ports = computePortOffsets(scene.edges, boxes);
  let topLane = 0;
  let bottomLane = 0;

  for (const e of scene.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) continue;
    const ay = a.y + (ports.outY.get(e.id) ?? 0);
    const by = b.y + (ports.inY.get(e.id) ?? 0);
    const dx = b.x - a.x;
    if (Math.abs(dx) < Math.max(a.w, b.w) / 2 + 4) {
      const x0 = a.x + a.w / 2;
      const x1 = b.x + b.w / 2;
      const bulge = Math.max(x0, x1) + 28 + Math.min(64, Math.abs(by - ay) * 0.22);
      const r = cubicRoute({ x: x0, y: ay }, { x: bulge, y: ay }, { x: bulge, y: by }, { x: x1, y: by });
      routes.set(e.id, r);
      extraPoints.push({ x: bulge, y: ay }, { x: bulge, y: by });
      continue;
    }
    const s = Math.sign(dx);
    const x0 = a.x + (s * a.w) / 2;
    const x1 = b.x - (s * b.w) / 2;
    const span = Math.abs(x1 - x0);
    const h = s * Math.min(span * 0.46, Math.max(54, span * 0.34));
    const direct = cubicRoute({ x: x0, y: ay }, { x: x0 + h, y: ay }, { x: x1 - h, y: by }, { x: x1, y: by });

    if (!routeHitsObstacles(direct, boxes, e.from, e.to, headingBoxes)) {
      routes.set(e.id, direct);
      continue;
    }

    const buildBypass = (goTop: boolean, lane: number, tightSpread: boolean): Route => {
      // Top corridor clears columnHeadingBox top (bandTop - 46) plus 12px margin; bottom clears bandBottom + 10.
      const offset = (lane % 6) * 16 + Math.floor(lane / 6) * 12;
      const targetY = goTop ? bandTop - 60 - offset : bandBottom + 24 + offset;
      // Cubic midpoint y(0.5) = 0.75 * cy + 0.125 * (ay + by) => solve cy so the curve apex reaches targetY.
      const cy = (targetY - 0.125 * (ay + by)) / 0.75;
      const spread = tightSpread ? Math.min(44, span * 0.12) : Math.min(72, span * 0.22);
      return cubicRoute({ x: x0, y: ay }, { x: x0 + s * spread, y: cy }, { x: x1 - s * spread, y: cy }, { x: x1, y: by });
    };

    const tryCorridor = (goTop: boolean, baseLane: number): Route | null => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = buildBypass(goTop, baseLane + attempt, attempt >= 2);
        if (!routeHitsObstacles(candidate, boxes, e.from, e.to, headingBoxes)) return candidate;
      }
      return null;
    };

    const midY = (ay + by) / 2;
    const preferTop = Math.abs(midY - bandTop) <= Math.abs(midY - bandBottom);
    let chosen: Route | null = null;
    if (preferTop) {
      chosen = tryCorridor(true, topLane);
      if (chosen) topLane += 1;
      else {
        chosen = tryCorridor(false, bottomLane);
        if (chosen) bottomLane += 1;
      }
    } else {
      chosen = tryCorridor(false, bottomLane);
      if (chosen) bottomLane += 1;
      else {
        chosen = tryCorridor(true, topLane);
        if (chosen) topLane += 1;
      }
    }
    if (!chosen) {
      // Bottom corridor has no headings; place cleanly below the band as a deterministic fallback.
      chosen = buildBypass(false, bottomLane + 2, true);
      bottomLane += 1;
    }
    routes.set(e.id, chosen);
    extraPoints.push(...curveYExtrema(chosen));
  }
  return { routes, extraPoints };
}

function bands(scene: Scene): Layout {
  const cols = new Map<number, SceneNode[]>();
  for (const n of scene.nodes.values()) append(cols, n.side * n.depth, n);
  const keys = [...cols.keys()].toSorted((a, b) => a - b);
  const y = new Map<string, number>();
  const size = new Map([...scene.nodes.values()].map((n) => [n.id, pillSize(n)]));
  orderColumns(scene, cols, keys, size, y);

  const wrapAt = Math.max(20, Math.min(44, Math.ceil(Math.sqrt(scene.nodes.size * 5))));
  const colGap = keys.length >= 9 ? 76 : keys.length >= 5 ? 64 : 80;
  const colMeta = new Map<number, { subs: number; parts: SceneNode[][]; subWidths: number[]; total: number }>();
  for (const k of keys) {
    const list = cols.get(k) ?? [];
    const subs = Math.max(1, Math.ceil(list.length / wrapAt));
    const perSub = Math.ceil(list.length / subs);
    const parts: SceneNode[][] = [];
    const subWidths: number[] = [];
    for (let s = 0; s < subs; s++) {
      const part = list.slice(s * perSub, (s + 1) * perSub);
      if (part.length === 0) continue;
      parts.push(part);
      subWidths.push(Math.max(104, ...part.map((n) => size.get(n.id)?.w ?? 104)));
    }
    const total = subWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, subWidths.length - 1) * WRAP_GAP;
    colMeta.set(k, { subs: parts.length, parts, subWidths, total });
  }
  const xOf = new Map<number, number>();
  const rootKey = keys.includes(0) ? 0 : (keys[0] ?? 0);
  xOf.set(rootKey, 0);
  for (const dirn of [1, -1]) {
    let prev = rootKey;
    for (const k of dirn === 1 ? keys.filter((key) => key > rootKey) : keys.filter((key) => key < rootKey).toReversed()) {
      const prevTotal = (colMeta.get(prev)?.total ?? 104) + BAND_PAD_X * 2;
      const curTotal = (colMeta.get(k)?.total ?? 104) + BAND_PAD_X * 2;
      xOf.set(k, (xOf.get(prev) ?? 0) + dirn * (prevTotal / 2 + colGap + curTotal / 2));
      prev = k;
    }
  }

  const boxes = new Map<string, Box>();
  const colContent = new Map<number, { readonly top: number; readonly bottom: number }>();
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const k of keys) {
    const meta = colMeta.get(k);
    if (!meta) continue;
    const cx = xOf.get(k) ?? 0;
    let cursorX = cx - meta.total / 2;
    let colTop = Number.POSITIVE_INFINITY;
    let colBot = Number.NEGATIVE_INFINITY;
    for (let s = 0; s < meta.parts.length; s++) {
      const part = meta.parts[s] ?? [];
      const w = meta.subWidths[s] ?? 104;
      stackColumn(part, size, y);
      const sx = cursorX + w / 2;
      for (const n of part) {
        const sz = size.get(n.id) ?? { w: 104, h: LEAF_H };
        const ny = y.get(n.id) ?? 0;
        boxes.set(n.id, { x: sx, y: ny, w: sz.w, h: sz.h });
        const nodeTop = ny - sz.h / 2;
        const nodeBot = ny + sz.h / 2;
        top = Math.min(top, nodeTop);
        bottom = Math.max(bottom, nodeBot);
        colTop = Math.min(colTop, nodeTop);
        colBot = Math.max(colBot, nodeBot);
      }
      cursorX += w + WRAP_GAP;
    }
    if (Number.isFinite(colTop) && Number.isFinite(colBot)) colContent.set(k, { top: colTop, bottom: colBot });
  }
  if (!Number.isFinite(top)) {
    top = 0;
    bottom = 0;
  }

  const columnGuides: ColumnGuide[] = keys.map((k) => {
    const hop = Math.abs(k);
    const label = scene.root === null ? `layer ${hop}` : k === 0 ? "root" : `${k > 0 ? "depends on" : "depended on by"} · hop ${hop}`;
    const total = colMeta.get(k)?.total ?? 104;
    const content = colContent.get(k);
    return {
      kind: "column",
      x: xOf.get(k) ?? 0,
      top: top - 28,
      bottom: bottom + 20,
      width: total + BAND_PAD_X * 2,
      text: `${label} · ${(cols.get(k) ?? []).length}`,
      ...(content !== undefined ? { contentTop: content.top, contentBottom: content.bottom } : {}),
    };
  });
  const guides: Guide[] = columnGuides;
  const headingBoxes = columnGuides.map(columnHeadingBox);

  const { routes, extraPoints } = routeBands(scene, boxes, top - 28, bottom + 20, headingBoxes);
  const guidePoints: Point[] = [];
  for (const g of columnGuides) {
    const rect = columnBandRect(g);
    guidePoints.push(
      { x: rect.x, y: g.top - 46 },
      { x: rect.x + rect.w, y: rect.y + rect.h + 4 },
    );
  }

  return {
    kind: "bands",
    shape: "pill",
    boxes,
    routes,
    labels: new Map(),
    guides,
    bounds: boundsOf(boxes, 20, [...guidePoints, ...extraPoints]),
  };
}

// ---------------------------------------------------------------------------------------------------
// Radial (balanced concentric rings with north heading corridor & heading-clear edge routing)
// ---------------------------------------------------------------------------------------------------

const VIRTUAL = "\u0000centre";
const RING_INNER_BASE = 130;
const RING_GAP = 112;
const RING_INNER_ARC_PER_NODE = 104;
const RING_OUTER_ARC_PER_NODE = 74;

function ringCorridorHalfAngle(r: number, headingText: string): number {
  if (r <= 1) return 0;
  const halfW = Math.max(96, headingText.length * 13.5 + 24) / 2 + 34;
  return Math.min(Math.PI / 3, Math.asin(Math.min(0.88, halfW / r)));
}

function treeOf(scene: Scene): Map<string, string> {
  const parent = new Map<string, string>();
  const near = neighbours(scene);
  for (const n of scene.nodes.values()) {
    if (n.id === scene.root) continue;
    if (n.parent !== null && scene.nodes.has(n.parent)) {
      parent.set(n.id, n.parent);
      continue;
    }
    const up = (near.get(n.id) ?? []).map((m) => scene.nodes.get(m)).find((m) => m && m.depth === n.depth - 1 && m.side * n.side >= 0);
    parent.set(n.id, up?.id ?? scene.root ?? VIRTUAL);
  }
  return parent;
}

function assignEstateRingAngles(
  scene: Scene,
  depthOf: (id: string) => number,
  maxD: number,
  corridorOf: ReadonlyMap<number, number>,
): Map<string, number> {
  const byRing = new Map<number, SceneNode[]>();
  for (const n of scene.nodes.values()) append(byRing, depthOf(n.id), n);
  const near = neighbours(scene);
  const angle = new Map<string, number>();

  const placeRing = (d: number, list: readonly SceneNode[]) => {
    if (list.length === 0) return;
    const corridor = corridorOf.get(d) ?? 0.45;
    const aStart = -Math.PI / 2 + corridor;
    const span = Math.PI * 2 - 2 * corridor;
    const step = span / list.length;
    for (let i = 0; i < list.length; i++) angle.set(list[i]!.id, aStart + (i + 0.5) * step);
  };

  for (let d = 1; d <= maxD; d++) {
    const list = (byRing.get(d) ?? []).toSorted(byKindName);
    byRing.set(d, list);
    placeRing(d, list);
  }

  const bary = (n: SceneNode, d: number, forward: boolean): number | null => {
    let sum = 0;
    let weight = 0;
    for (const m of near.get(n.id) ?? []) {
      const md = depthOf(m);
      if (forward ? md >= d : md <= d) continue;
      const a = angle.get(m);
      if (a === undefined) continue;
      const w = 1 / Math.abs(md - d);
      sum += a * w;
      weight += w;
    }
    return weight === 0 ? null : sum / weight;
  };

  for (let pass = 0; pass < 3; pass++) {
    const forward = pass % 2 === 0;
    const rings = forward
      ? Array.from({ length: maxD }, (_, i) => i + 1)
      : Array.from({ length: maxD }, (_, i) => maxD - i);
    for (const d of rings) {
      const list = byRing.get(d) ?? [];
      if (list.length <= 1) continue;
      const scored = list.map((n) => ({
        n,
        b: bary(n, d, forward) ?? angle.get(n.id) ?? 0,
      }));
      scored.sort((a, b) => a.b - b.b || byKindName(a.n, b.n));
      const sorted = scored.map((s) => s.n);
      byRing.set(d, sorted);
      placeRing(d, sorted);
    }
  }
  return angle;
}

function assignRootedAngles(scene: Scene, centre: string, parent: ReadonlyMap<string, string>, corridor: number): Map<string, number> {
  const kids = new Map<string, SceneNode[]>();
  for (const [c, p] of parent) {
    const n = scene.nodes.get(c);
    if (n) append(kids, p, n);
  }
  for (const list of kids.values()) list.sort((a, b) => b.side - a.side || byKindName(a, b));
  const weight = new Map<string, number>();
  const weigh = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 1;
    seen.add(id);
    const w = (kids.get(id) ?? []).reduce((s, k) => s + weigh(k.id, seen), 0);
    const own = 1 + Math.pow(w, 0.55);
    weight.set(id, own);
    return own;
  };
  weigh(centre, new Set());

  const angle = new Map<string, number>();
  const place = (id: string, a0: number, a1: number) => {
    angle.set(id, (a0 + a1) / 2);
    const list = kids.get(id) ?? [];
    const total = list.reduce((s, k) => s + (weight.get(k.id) ?? 1), 0);
    let at = a0;
    for (const k of list) {
      const span = ((a1 - a0) * (weight.get(k.id) ?? 1)) / Math.max(1, total);
      if (!angle.has(k.id)) place(k.id, at, at + span);
      at += span;
    }
  };
  place(centre, -Math.PI / 2 + corridor, (3 * Math.PI) / 2 - corridor);
  return angle;
}

function polarPoint(r: number, a: number): Point {
  return { x: r * Math.cos(a), y: r * Math.sin(a) };
}

function routeRadialEdges(
  scene: Scene,
  parent: ReadonlyMap<string, string>,
  depthOf: (id: string) => number,
  radius: ReadonlyMap<number, number>,
  angle: ReadonlyMap<string, number>,
  boxes: ReadonlyMap<string, Box>,
  headingBoxes: readonly Box[],
  maxD: number,
): { readonly routes: Map<string, Route>; readonly extraPoints: Point[] } {
  const routes = new Map<string, Route>();
  const extraPoints: Point[] = [];
  const r1 = radius.get(1) ?? RING_INNER_BASE;
  const maxR = radius.get(maxD) ?? r1;
  const rootBox = scene.root !== null ? boxes.get(scene.root) ?? null : null;
  const gapYs: number[] = [];
  for (let d = 1; d < maxD; d++) {
    const rA = radius.get(d);
    const rB = radius.get(d + 1);
    if (rA !== undefined && rB !== undefined) gapYs.push(-(rA + rB) / 2);
  }
  let outerLane = 0;

  for (const e of scene.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b) continue;
    const p0: Point = { x: a.x, y: a.y };
    const p1: Point = { x: b.x, y: b.y };
    const rA = radius.get(depthOf(e.from)) ?? 0;
    const rB = radius.get(depthOf(e.to)) ?? 0;
    const angA = angle.get(e.from) ?? 0;
    const angB = angle.get(e.to) ?? 0;
    const tree = parent.get(e.to) === e.from || parent.get(e.from) === e.to;

    let initial: Route;
    if (tree) {
      const [pa, ch] = parent.get(e.to) === e.from ? [e.from, e.to] : [e.to, e.from];
      const mr = ((radius.get(depthOf(pa)) ?? 0) + (radius.get(depthOf(ch)) ?? 0)) / 2;
      const c1 = polarPoint(mr, angle.get(pa) ?? 0);
      const c2 = polarPoint(mr, angle.get(ch) ?? 0);
      const [q1, q2] = pa === e.from ? [c1, c2] : [c2, c1];
      initial = cubicRoute(p0, q1, q2, p1);
    } else {
      const shortDelta = ((angB - angA + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(shortDelta) <= Math.PI * 0.65 && rA > 0 && rB > 0) {
        const mr = (rA + rB) * 0.48;
        initial = quadRoute(p0, polarPoint(mr, angA + shortDelta / 2), p1);
      } else {
        initial = quadRoute(p0, { x: (a.x + b.x) * 0.35, y: (a.y + b.y) * 0.35 }, p1);
      }
    }

    const obstacles = rootBox !== null && e.from !== scene.root && e.to !== scene.root ? [...headingBoxes, rootBox] : headingBoxes;
    if (!routeHitsBoxes(initial, obstacles, 8)) {
      routes.set(e.id, initial);
      continue;
    }

    let chosen: Route | null = null;
    // 1. Deflect cleanly into the open interior below Ring 0's heading (or south of the centre).
    for (const [scale, yShift] of [
      [0.6, 0],
      [0.35, 0],
      [0.15, 0],
      [0, r1 * 0.28],
      [0, r1 * 0.62],
    ] as const) {
      const cy = Math.max((a.y + b.y) * 0.5 * scale, -r1 + 48) + yShift;
      const candidate = quadRoute(p0, { x: (a.x + b.x) * 0.5 * scale, y: cy }, p1);
      if (!routeHitsBoxes(candidate, obstacles, 8)) {
        chosen = candidate;
        break;
      }
    }

    // 2. Thread an open horizontal channel between two adjacent ring headings.
    if (!chosen) {
      const avgY = (a.y + b.y) / 2;
      const orderedGaps = [...gapYs].toSorted((u, v) => Math.abs(u - avgY) - Math.abs(v - avgY));
      for (const gapY of orderedGaps) {
        const cy = (gapY - 0.125 * (a.y + b.y)) / 0.75;
        const candidate = cubicRoute(p0, { x: a.x * 0.5, y: cy }, { x: b.x * 0.5, y: cy }, p1);
        if (!routeHitsBoxes(candidate, obstacles, 8)) {
          chosen = candidate;
          break;
        }
      }
    }

    // 3. Deterministic outer arch strictly above the outermost ring heading.
    if (!chosen) {
      const targetY = -maxR - 46 - outerLane * 14;
      const cy = (targetY - 0.125 * (a.y + b.y)) / 0.75;
      chosen = cubicRoute(p0, { x: a.x * 0.55, y: cy }, { x: b.x * 0.55, y: cy }, p1);
      outerLane += 1;
      extraPoints.push(...curveYExtrema(chosen));
    }

    routes.set(e.id, chosen);
  }
  return { routes, extraPoints };
}

function radial(scene: Scene): Layout {
  const parent = treeOf(scene);
  const centre = scene.root ?? VIRTUAL;
  const depthOf = (id: string) => (id === VIRTUAL ? 0 : (scene.nodes.get(id)?.depth ?? 0) + (scene.root === null ? 1 : 0));

  const count = new Map<number, number>();
  for (const n of scene.nodes.values()) count.set(depthOf(n.id), (count.get(depthOf(n.id)) ?? 0) + 1);
  const maxD = Math.max(0, ...count.keys());
  const radius = new Map<number, number>([[0, 0]]);
  const headingTextOf = new Map<number, string>();
  const corridorOf = new Map<number, number>();
  for (let d = 1; d <= maxD; d++) {
    const n = count.get(d) ?? 0;
    const text = `${scene.root === null ? "layer" : "hop"} ${scene.root === null ? d - 1 : d} · ${n}`;
    headingTextOf.set(d, text);
    const headingW = Math.max(96, text.length * 13.5 + 24);
    const arcPerNode = d === 1 ? RING_INNER_ARC_PER_NODE : RING_OUTER_ARC_PER_NODE;
    const minByCount = n > 0 ? (n * arcPerNode + headingW + 64) / (2 * Math.PI) : 0;
    const gap = d === 1 ? RING_INNER_BASE : RING_GAP;
    const r = Math.max((radius.get(d - 1) ?? 0) + gap, minByCount);
    radius.set(d, r);
    corridorOf.set(d, ringCorridorHalfAngle(r, text));
  }

  const rootCorridor = Math.max(0.45, ...corridorOf.values());
  const angle =
    scene.root === null
      ? assignEstateRingAngles(scene, depthOf, maxD, corridorOf)
      : assignRootedAngles(scene, centre, parent, rootCorridor);

  const boxes = new Map<string, Box>();
  const labels = new Map<string, Label>();
  for (const n of scene.nodes.values()) {
    const a = angle.get(n.id) ?? 0;
    const r = radius.get(depthOf(n.id)) ?? 0;
    const p = polarPoint(r, a);
    const rr = (n.id === scene.root ? 14 : dotRadius(n)) * 2;
    boxes.set(n.id, { x: p.x, y: p.y, w: rr, h: rr });
    let deg = (a * 180) / Math.PI;
    deg = ((deg % 360) + 360) % 360;
    const flip = deg > 90 && deg < 270;
    labels.set(n.id, n.id === scene.root ? { angle: 0, anchor: "start" } : { angle: flip ? deg + 180 : deg, anchor: flip ? "end" : "start" });
  }

  const ringGuides: RingGuide[] = [];
  for (let d = 1; d <= maxD; d++) {
    ringGuides.push({ kind: "ring", r: radius.get(d) ?? 0, text: headingTextOf.get(d) ?? "" });
  }
  const headingBoxes = ringGuides.map(ringHeadingBox);
  const { routes, extraPoints } = routeRadialEdges(scene, parent, depthOf, radius, angle, boxes, headingBoxes, maxD);

  const R = radius.get(maxD) ?? 0;
  return {
    kind: "radial",
    shape: "dot",
    boxes,
    routes,
    labels,
    guides: ringGuides,
    bounds: boundsOf(boxes, 28, [
      { x: -(R + 122), y: -(R + 36) },
      { x: R + 122, y: R + 36 },
      ...extraPoints,
    ]),
  };
}

// ---------------------------------------------------------------------------------------------------
// Web (flat typed arrays + reusable open-addressed spatial grid)
// ---------------------------------------------------------------------------------------------------

function clip(b: Box, p: Point): Point {
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  if (dx === 0 && dy === 0) return { x: b.x, y: b.y };
  const sx = dx === 0 ? Number.POSITIVE_INFINITY : b.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Number.POSITIVE_INFINITY : b.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy, 1);
  return { x: b.x + dx * s, y: b.y + dy * s };
}

const REPEL_RANGE = 1200;
const REPEL_R2 = REPEL_RANGE * REPEL_RANGE;
const CELL = 400;
const REACH = REPEL_RANGE / CELL;
const HASH_BITS = 13;
const HASH_SIZE = 1 << HASH_BITS;
const HASH_MASK = HASH_SIZE - 1;
const hashCell = (cx: number, cy: number) => (((cx * 73856093) ^ (cy * 19349663)) >>> 0) & HASH_MASK;

function stepForceGrid(
  N: number,
  px: Float64Array,
  py: Float64Array,
  vx: Float64Array,
  vy: Float64Array,
  head: Int32Array,
  next: Int32Array,
  cellStamp: Int32Array,
  cellKeyArr: Int32Array,
  cellCx: Float64Array,
  cellCy: Float64Array,
  cellCount: Int32Array,
  stamp: number,
): void {
  for (let i = 0; i < N; i++) {
    const pix = px[i]!;
    const piy = py[i]!;
    const cx = Math.floor(pix / CELL);
    const cy = Math.floor(piy / CELL);
    const key = ((cx + 4096) << 13) | (cy + 4096);
    let slot = hashCell(cx, cy);
    while (cellStamp[slot] === stamp && cellKeyArr[slot] !== key) slot = (slot + 1) & HASH_MASK;
    if (cellStamp[slot] !== stamp) {
      cellStamp[slot] = stamp;
      cellKeyArr[slot] = key;
      head[slot] = i;
      next[i] = -1;
      cellCx[slot] = pix;
      cellCy[slot] = piy;
      cellCount[slot] = 1;
    } else {
      next[i] = head[slot]!;
      head[slot] = i;
      cellCx[slot] = cellCx[slot]! + pix;
      cellCy[slot] = cellCy[slot]! + piy;
      cellCount[slot] = cellCount[slot]! + 1;
    }
  }
  for (let i = 0; i < N; i++) {
    const pix = px[i]!;
    const piy = py[i]!;
    const cx = Math.floor(pix / CELL);
    const cy = Math.floor(piy / CELL);
    for (let gx = cx - REACH; gx <= cx + REACH; gx++) {
      for (let gy = cy - REACH; gy <= cy + REACH; gy++) {
        const key = ((gx + 4096) << 13) | (gy + 4096);
        let slot = hashCell(gx, gy);
        while (cellStamp[slot] === stamp && cellKeyArr[slot] !== key) slot = (slot + 1) & HASH_MASK;
        if (cellStamp[slot] !== stamp) continue;
        if (Math.abs(gx - cx) > 1 || Math.abs(gy - cy) > 1) {
          const cnt = cellCount[slot]!;
          const dx = pix - cellCx[slot]! / cnt;
          const dy = piy - cellCy[slot]! / cnt;
          const d2 = dx * dx + dy * dy;
          if (d2 > REPEL_R2 || d2 < 1e-6) continue;
          const fInvD = (16000 * cnt) / (d2 * Math.sqrt(d2));
          vx[i] = vx[i]! + dx * fInvD;
          vy[i] = vy[i]! + dy * fInvD;
          continue;
        }
        for (let j = head[slot]!; j !== -1; j = next[j]!) {
          if (j <= i) continue;
          let dx = pix - px[j]!;
          let dy = piy - py[j]!;
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) {
            dx = (i - j) * 0.5;
            dy = 0.5;
            d2 = 1;
          }
          if (d2 > REPEL_R2) continue;
          const fInvD = 16000 / (d2 * Math.sqrt(d2));
          const fx = dx * fInvD;
          const fy = dy * fInvD;
          vx[i] = vx[i]! + fx;
          vy[i] = vy[i]! + fy;
          vx[j] = vx[j]! - fx;
          vy[j] = vy[j]! - fy;
        }
      }
    }
  }
}

function resolvePillOverlaps(N: number, px: Float64Array, py: Float64Array, widths: Float64Array, heights: Float64Array, pinned: number): void {
  let widest = 0;
  for (let i = 0; i < N; i++) if (widths[i]! > widest) widest = widths[i]!;
  const byX = Array.from({ length: N }, (_, i) => i);
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    byX.sort((p, q) => px[p]! - px[q]!);
    for (let u = 0; u < N; u++) {
      const p = byX[u]!;
      const pxp = px[p]!;
      for (let v = u + 1; v < N; v++) {
        const q = byX[v]!;
        if (px[q]! - pxp >= widest + 10) break;
        const i = p < q ? p : q;
        const j = p < q ? q : p;
        const ox = (widths[i]! + widths[j]!) / 2 + 10 - Math.abs(px[i]! - px[j]!);
        const oy = (heights[i]! + heights[j]!) / 2 + 8 - Math.abs(py[i]! - py[j]!);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        const wa = i === pinned ? 0 : j === pinned ? 1 : 0.5;
        if (oy < ox) {
          const s = py[i]! <= py[j]! ? -1 : 1;
          py[i] = py[i]! + s * oy * wa;
          py[j] = py[j]! - s * oy * (1 - wa);
        } else {
          const s = px[i]! <= px[j]! ? -1 : 1;
          px[i] = px[i]! + s * ox * wa;
          px[j] = px[j]! - s * ox * (1 - wa);
        }
      }
    }
    if (!moved) break;
  }
}

function web(scene: Scene): Layout {
  const seed = radial(scene);
  const ids = [...scene.nodes.keys()];
  const N = ids.length;
  const px = new Float64Array(N);
  const py = new Float64Array(N);
  const vx = new Float64Array(N);
  const vy = new Float64Array(N);
  const widths = new Float64Array(N);
  const heights = new Float64Array(N);
  const at = new Map<string, number>();

  for (let i = 0; i < N; i++) {
    const id = ids[i] as string;
    at.set(id, i);
    const b = seed.boxes.get(id) as Box;
    const sz = pillSize(scene.nodes.get(id) as SceneNode);
    px[i] = b.x * 0.6;
    py[i] = b.y * 0.6;
    widths[i] = sz.w;
    heights[i] = sz.h;
  }

  const spA: number[] = [];
  const spB: number[] = [];
  const spR: number[] = [];
  for (const e of scene.edges) {
    const i = at.get(e.from);
    const j = at.get(e.to);
    if (i === undefined || j === undefined || i === j) continue;
    spA.push(i);
    spB.push(j);
    spR.push(scene.nodes.get(e.to)?.kind === "svc" && scene.nodes.get(e.from)?.kind === "svc" ? 270 : 155);
  }
  const S = spA.length;
  const pinned = scene.root === null ? -1 : (at.get(scene.root) ?? -1);

  const head = new Int32Array(HASH_SIZE);
  const next = new Int32Array(N);
  const cellStamp = new Int32Array(HASH_SIZE);
  const cellKeyArr = new Int32Array(HASH_SIZE);
  const cellCx = new Float64Array(HASH_SIZE);
  const cellCy = new Float64Array(HASH_SIZE);
  const cellCount = new Int32Array(HASH_SIZE);

  const ITERS = 180;
  for (let it = 0; it < ITERS; it++) {
    const cool = 1 - it / ITERS;
    stepForceGrid(N, px, py, vx, vy, head, next, cellStamp, cellKeyArr, cellCx, cellCy, cellCount, it + 1);
    for (let s = 0; s < S; s++) {
      const a = spA[s]!;
      const b = spB[s]!;
      const dx = px[b]! - px[a]!;
      const dy = py[b]! - py[a]!;
      const d = Math.max(1, Math.hypot(dx, dy));
      const k = ((d - spR[s]!) * 0.038) / d;
      const fx = dx * k;
      const fy = dy * k;
      vx[a] = vx[a]! + fx;
      vy[a] = vy[a]! + fy;
      vx[b] = vx[b]! - fx;
      vy[b] = vy[b]! - fy;
    }
    const cap = 42 * cool + 2;
    let maxStep = 0;
    for (let i = 0; i < N; i++) {
      if (i === pinned) {
        px[i] = 0;
        py[i] = 0;
        vx[i] = 0;
        vy[i] = 0;
        continue;
      }
      let vxi = vx[i]! - px[i]! * 0.004;
      let vyi = vy[i]! - py[i]! * 0.004;
      const v = Math.hypot(vxi, vyi);
      if (v > cap) {
        const s = cap / v;
        vxi *= s;
        vyi *= s;
      }
      px[i] = px[i]! + vxi;
      py[i] = py[i]! + vyi;
      if (v > maxStep) maxStep = v;
      vx[i] = vxi * 0.58;
      vy[i] = vyi * 0.58;
    }
    if (it > 90 && maxStep < 0.35) break;
  }

  resolvePillOverlaps(N, px, py, widths, heights, pinned);

  const boxes = new Map<string, Box>();
  for (let i = 0; i < N; i++) boxes.set(ids[i] as string, { x: px[i]!, y: py[i]!, w: widths[i]!, h: heights[i]! });
  const routes = new Map<string, Route>();
  for (const e of scene.edges) {
    const a = boxes.get(e.from);
    const b = boxes.get(e.to);
    if (!a || !b || e.from === e.to) continue;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const c = { x: mx - ((b.y - a.y) / len) * len * 0.08, y: my + ((b.x - a.x) / len) * len * 0.08 };
    routes.set(e.id, quadRoute(clip(a, c), c, clip(b, c)));
  }
  return { kind: "web", shape: "pill", boxes, routes, labels: new Map(), guides: [], bounds: boundsOf(boxes, 60) };
}

export function layoutScene(scene: Scene, kind: LayoutKind): Layout {
  if (kind === "radial") return radial(scene);
  if (kind === "web") return web(scene);
  return bands(scene);
}

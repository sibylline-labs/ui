/**
 * Uniform-grid spatial index for O(1) hit-testing of nodes and curved seams on the graph canvas,
 * spanning all neighbor cells covering the query radius so cell-border hits never drop.
 */
import type { Box, Layout, Point, Route } from "./layout.ts";

export type ViewportRect = {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
};

type IndexedNode = { readonly id: string; readonly box: Box; readonly dot: boolean };
type IndexedEdge = { readonly id: string; readonly route: Route; readonly aabb: ViewportRect };

const CELL_SIZE = 160;
const keyOf = (cx: number, cy: number) => `${cx},${cy}`;

function routeAabb(r: Route): ViewportRect {
  let minX = Math.min(r.p0.x, r.c1.x, r.p1.x);
  let maxX = Math.max(r.p0.x, r.c1.x, r.p1.x);
  let minY = Math.min(r.p0.y, r.c1.y, r.p1.y);
  let maxY = Math.max(r.p0.y, r.c1.y, r.p1.y);
  if (r.c2) {
    minX = Math.min(minX, r.c2.x);
    maxX = Math.max(maxX, r.c2.x);
    minY = Math.min(minY, r.c2.y);
    maxY = Math.max(maxY, r.c2.y);
  }
  return { minX, minY, maxX, maxY };
}

function distSqSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return (x - ax) ** 2 + (y - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq));
  const px = ax + t * dx;
  const py = ay + t * dy;
  return (x - px) ** 2 + (y - py) ** 2;
}

export function sampleRoute(r: Route, t: number): Point {
  const u = 1 - t;
  if (r.curve === "quad" || !r.c2) {
    return {
      x: u * u * r.p0.x + 2 * u * t * r.c1.x + t * t * r.p1.x,
      y: u * u * r.p0.y + 2 * u * t * r.c1.y + t * t * r.p1.y,
    };
  }
  const u2 = u * u;
  const t2 = t * t;
  return {
    x: u2 * u * r.p0.x + 3 * u2 * t * r.c1.x + 3 * u * t2 * r.c2.x + t2 * t * r.p1.x,
    y: u2 * u * r.p0.y + 3 * u2 * t * r.c1.y + 3 * u * t2 * r.c2.y + t2 * t * r.p1.y,
  };
}

function distSqRoute(x: number, y: number, r: Route): number {
  const STEPS = 12;
  let prev = r.p0;
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i <= STEPS; i++) {
    const next = i === STEPS ? r.p1 : sampleRoute(r, i / STEPS);
    const d2 = distSqSegment(x, y, prev.x, prev.y, next.x, next.y);
    if (d2 < best) best = d2;
    prev = next;
  }
  return best;
}

export type SpatialIndex = {
  readonly edgeAabbs: ReadonlyMap<string, ViewportRect>;
  hitNode: (wx: number, wy: number, pad: number) => string | null;
  hitEdge: (wx: number, wy: number, maxDist: number) => string | null;
};

function insertRect<T>(grid: Map<string, T[]>, rect: ViewportRect, item: T): void {
  const x0 = Math.floor(rect.minX / CELL_SIZE);
  const x1 = Math.floor(rect.maxX / CELL_SIZE);
  const y0 = Math.floor(rect.minY / CELL_SIZE);
  const y1 = Math.floor(rect.maxY / CELL_SIZE);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) {
    const bucket = grid.get("wide");
    if (bucket) bucket.push(item);
    else grid.set("wide", [item]);
    return;
  }
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      const k = keyOf(cx, cy);
      const bucket = grid.get(k);
      if (bucket) bucket.push(item);
      else grid.set(k, [item]);
    }
  }
}

export function buildSpatialIndex(layout: Layout, nodeIds: Iterable<string>, edgeIds: Iterable<string>): SpatialIndex {
  const nodeGrid = new Map<string, IndexedNode[]>();
  const edgeGrid = new Map<string, IndexedEdge[]>();
  const edgeAabbs = new Map<string, ViewportRect>();
  const dot = layout.shape === "dot";

  for (const id of nodeIds) {
    const box = layout.boxes.get(id);
    if (!box) continue;
    const r = { minX: box.x - box.w / 2, minY: box.y - box.h / 2, maxX: box.x + box.w / 2, maxY: box.y + box.h / 2 };
    insertRect(nodeGrid, r, { id, box, dot });
  }
  for (const id of edgeIds) {
    const route = layout.routes.get(id);
    if (!route) continue;
    const aabb = routeAabb(route);
    edgeAabbs.set(id, aabb);
    insertRect(edgeGrid, aabb, { id, route, aabb });
  }

  const hitNode = (wx: number, wy: number, pad: number): string | null => {
    const reach = dot ? Math.max(12, pad) : pad;
    const x0 = Math.floor((wx - reach) / CELL_SIZE);
    const x1 = Math.floor((wx + reach) / CELL_SIZE);
    const y0 = Math.floor((wy - reach) / CELL_SIZE);
    const y1 = Math.floor((wy + reach) / CELL_SIZE);
    const single = x0 === x1 && y0 === y1;
    const seen = single ? null : new Set<string>();
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = nodeGrid.get(keyOf(cx, cy));
        if (!bucket) continue;
        for (let i = bucket.length - 1; i >= 0; i--) {
          const { id, box, dot: isDot } = bucket[i]!;
          if (seen) {
            if (seen.has(id)) continue;
            seen.add(id);
          }
          if (isDot) {
            const r = Math.max(box.w / 2, 10) + pad;
            if ((wx - box.x) ** 2 + (wy - box.y) ** 2 <= r * r) return id;
          } else if (Math.abs(wx - box.x) <= box.w / 2 + pad && Math.abs(wy - box.y) <= box.h / 2 + pad) {
            return id;
          }
        }
      }
    }
    return null;
  };

  const hitEdge = (wx: number, wy: number, maxDist: number): string | null => {
    const maxD2 = maxDist * maxDist;
    let bestId: string | null = null;
    let bestD2 = maxD2;
    const x0 = Math.floor((wx - maxDist) / CELL_SIZE);
    const x1 = Math.floor((wx + maxDist) / CELL_SIZE);
    const y0 = Math.floor((wy - maxDist) / CELL_SIZE);
    const y1 = Math.floor((wy + maxDist) / CELL_SIZE);
    const seen = new Set<string>();
    const check = (list: readonly IndexedEdge[] | undefined) => {
      if (!list) return;
      for (const item of list) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const a = item.aabb;
        if (wx < a.minX - maxDist || wx > a.maxX + maxDist || wy < a.minY - maxDist || wy > a.maxY + maxDist) continue;
        const d2 = distSqRoute(wx, wy, item.route);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestId = item.id;
        }
      }
    };
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) check(edgeGrid.get(keyOf(cx, cy)));
    }
    check(edgeGrid.get("wide"));
    return bestId;
  };

  return { edgeAabbs, hitNode, hitEdge };
}

export function rectsIntersect(a: ViewportRect, b: ViewportRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

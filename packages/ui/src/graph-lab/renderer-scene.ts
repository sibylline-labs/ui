/**
 * Scene preparation, semantic seam encoding, drafting grid, and layout guides for the Graph Lab
 * Canvas 2D renderer.
 */
import type { Box, Layout, Route } from "./layout.ts";
import type { EdgeType } from "./model.ts";
import type { Scene, SceneEdge, SceneNode } from "./scene.ts";
import { declarationsOf } from "./seam-inspector.ts";
import type { SpatialIndex, ViewportRect } from "./spatial.ts";
import type { View } from "./camera.ts";
import { type CanvasPalette, dashArrayOf } from "./canvas-theme.ts";
import { widthOf } from "./palette.ts";

export type PreparedEdge = {
  readonly edge: SceneEdge;
  readonly route: Route;
  readonly path: Path2D | null;
  readonly tipAngle: number;
  readonly chipText: string;
  readonly dash: readonly number[];
  readonly baseWidth: number;
  readonly aabb: ViewportRect;
};

export type EdgeBatch = {
  readonly type: EdgeType;
  readonly dash: readonly number[];
  readonly width: number;
  readonly roleAlpha: number;
  readonly path: Path2D;
};

export type PreparedScene = {
  readonly layout: Layout;
  readonly edges: readonly PreparedEdge[];
  readonly edgeById: ReadonlyMap<string, SceneEdge>;
  readonly incidentEdges: ReadonlyMap<string, readonly SceneEdge[]>;
  readonly bgBatches: readonly EdgeBatch[];
  readonly nodes: readonly { readonly node: SceneNode; readonly box: Box }[];
};

function tipAngleOf(r: Route): number {
  const prev = r.curve === "cubic" && r.c2 ? r.c2 : r.c1;
  let dx = r.p1.x - prev.x;
  let dy = r.p1.y - prev.y;
  if (Math.abs(dx) + Math.abs(dy) < 1e-4) {
    dx = r.p1.x - r.p0.x;
    dy = r.p1.y - r.p0.y;
  }
  return Math.atan2(dy, dx);
}

function buildEdgePath(r: Route): Path2D | null {
  if (typeof Path2D === "undefined") return null;
  const p = new Path2D();
  p.moveTo(r.p0.x, r.p0.y);
  if (r.curve === "cubic" && r.c2) p.bezierCurveTo(r.c1.x, r.c1.y, r.c2.x, r.c2.y, r.p1.x, r.p1.y);
  else p.quadraticCurveTo(r.c1.x, r.c1.y, r.p1.x, r.p1.y);
  return p;
}

function buildChipText(edge: SceneEdge, siteCount: number): string {
  const parts: string[] = [];
  if (edge.members.length > 1) parts.push(`×${edge.members.length}`);
  else if (siteCount > 1) parts.push(`${siteCount} sites`);
  if (edge.edge?.via) parts.push(edge.edge.via);
  if (edge.edge?.open) parts.push("open");
  else if (edge.edge?.trustAnchors) parts.push("anchored");
  if (edge.edge?.envelope) parts.push("wire");
  return parts.join(" · ");
}

function edgeRoleRank(e: SceneEdge): number {
  return e.role === "cross" ? 0 : e.role === "next" ? 1 : 2;
}

export function prepareScene(scene: Scene, layout: Layout, spatial: SpatialIndex): PreparedScene {
  const sorted = [...scene.edges].toSorted((a, b) => edgeRoleRank(a) - edgeRoleRank(b));
  const edges: PreparedEdge[] = [];
  const edgeById = new Map<string, SceneEdge>();
  const incidentEdges = new Map<string, SceneEdge[]>();
  const batchMap = new Map<string, EdgeBatch>();

  const pushIncident = (nodeId: string, edge: SceneEdge) => {
    const list = incidentEdges.get(nodeId);
    if (list) list.push(edge);
    else incidentEdges.set(nodeId, [edge]);
  };

  for (const edge of sorted) {
    edgeById.set(edge.id, edge);
    pushIncident(edge.from, edge);
    if (edge.to !== edge.from) pushIncident(edge.to, edge);

    const route = layout.routes.get(edge.id);
    const aabb = spatial.edgeAabbs.get(edge.id);
    if (!route || !aabb) continue;

    const siteCount = edge.edge ? Math.max(1, declarationsOf(edge.edge).length) : 1;
    const chipText = buildChipText(edge, siteCount);
    const dash = dashArrayOf(edge.type, edge.edge?.via, edge.edge?.provenance, false);
    const baseWidth = widthOf(edge.type) * (edge.members.length > 1 ? 1.45 : 1) + Math.min(siteCount - 1, 6) * 0.28;
    const path = buildEdgePath(route);
    edges.push({ edge, route, path, tipAngle: tipAngleOf(route), chipText, dash, baseWidth, aabb });

    if (path && edge.drift === null) {
      const roleAlpha = edge.role === "cross" ? 0.52 : 0.85;
      const bKey = `${edge.type}|${dash.join(",")}|${roleAlpha}|${baseWidth.toFixed(2)}`;
      let batch = batchMap.get(bKey);
      if (!batch) {
        batch = { type: edge.type, dash, width: baseWidth, roleAlpha, path: new Path2D() };
        batchMap.set(bKey, batch);
      }
      batch.path.addPath(path);
    }
  }

  const nodes: { node: SceneNode; box: Box }[] = [];
  for (const node of scene.nodes.values()) {
    if (node.kind === "svc") continue;
    const box = layout.boxes.get(node.id);
    if (box) nodes.push({ node, box });
  }
  for (const node of scene.nodes.values()) {
    if (node.kind !== "svc") continue;
    const box = layout.boxes.get(node.id);
    if (box) nodes.push({ node, box });
  }
  return { layout, edges, edgeById, incidentEdges, bgBatches: [...batchMap.values()], nodes };
}

let gridTile: HTMLCanvasElement | null = null;
let gridCache: { key: string; pattern: CanvasPattern | null } = { key: "", pattern: null };
const GRID_PITCHES = [20, 24, 28, 34, 40, 48] as const;

function quantizePitch(raw: number): number {
  let best: number = GRID_PITCHES[0];
  let diff = Math.abs(raw - best);
  for (const p of GRID_PITCHES) {
    const d = Math.abs(raw - p);
    if (d < diff) {
      diff = d;
      best = p;
    }
  }
  return best;
}

export function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, 10, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function drawDraftingGrid(ctx: CanvasRenderingContext2D, view: View, width: number, height: number, dpr: number, pal: CanvasPalette): void {
  ctx.fillStyle = pal.sunken;
  ctx.fillRect(0, 0, width, height);

  let step = 28;
  while (step * view.k < 20) step *= 2;
  while (step * view.k > 48) step /= 2;
  const pitch = quantizePitch(step * view.k);
  const dotColor = pal.hairline;
  const key = `${pitch}|${dpr}|${dotColor}`;

  if (gridCache.key !== key && typeof document !== "undefined") {
    if (!gridTile) gridTile = document.createElement("canvas");
    gridTile.width = Math.round(pitch * dpr);
    gridTile.height = Math.round(pitch * dpr);
    const tctx = gridTile.getContext("2d");
    if (tctx) {
      tctx.clearRect(0, 0, gridTile.width, gridTile.height);
      tctx.fillStyle = dotColor;
      const dotPx = Math.max(1, Math.round(1.25 * dpr));
      tctx.fillRect(0, 0, dotPx, dotPx);
      gridCache = { key, pattern: ctx.createPattern(gridTile, "repeat") };
    }
  }
  if (!gridCache.pattern) return;
  const ox = ((view.x % pitch) + pitch) % pitch;
  const oy = ((view.y % pitch) + pitch) % pitch;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(1 / dpr, 1 / dpr);
  ctx.fillStyle = gridCache.pattern;
  ctx.fillRect(-ox * dpr, -oy * dpr, (width + pitch) * dpr, (height + pitch) * dpr);
  ctx.restore();
}

export function drawGuides(ctx: CanvasRenderingContext2D, layout: Layout, view: View, pal: CanvasPalette, vp: ViewportRect): void {
  const k = view.k;
  ctx.save();
  for (const g of layout.guides) {
    if (g.kind === "ring") {
      if (g.r < 1) continue;
      const showLabel = k >= 0.16;
      const label = (k < 0.3 ? g.text.replace(/^layer\s+(\d+)/i, "L$1").replace(/^hop\s+(\d+)/i, "H$1") : g.text).toUpperCase();
      const fontPx = k < 0.3 ? Math.min(8.5 / Math.max(k, 0.2), 34) : Math.max(9.5, Math.min(10 / k, 22));
      let gapHalf = 0;
      if (showLabel) {
        ctx.font = `500 ${fontPx}px ${pal.fontMono}`;
        const textW = ctx.measureText(label).width;
        const gapWorld = textW / 2 + 10 / Math.max(k, 0.24);
        gapHalf = Math.min(Math.PI / 3, Math.asin(Math.min(0.92, gapWorld / g.r)));
      }
      ctx.strokeStyle = pal.hairlineStrong;
      ctx.lineWidth = 1 / k;
      ctx.setLineDash([4 / k, 8 / k]);
      ctx.beginPath();
      if (gapHalf > 0.01) {
        ctx.arc(0, 0, g.r, -Math.PI / 2 + gapHalf, (3 * Math.PI) / 2 - gapHalf);
      } else {
        ctx.arc(0, 0, g.r, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (showLabel) {
        ctx.font = `500 ${fontPx}px ${pal.fontMono}`;
        ctx.fillStyle = pal.ink3;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, 0, -g.r);
      }
    } else {
      const half = g.width / 2;
      if (g.x + half < vp.minX || g.x - half > vp.maxX) continue;
      ctx.fillStyle = pal.isDark ? "rgb(255 255 255 / 0.04)" : "rgb(0 0 0 / 0.025)";
      const stroke = pal.hairline;
      if (k < 0.25) {
        ctx.fillRect(g.x - half, g.top - 14, g.width, g.bottom - g.top + 24);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1 / k;
        ctx.strokeRect(g.x - half, g.top - 14, g.width, g.bottom - g.top + 24);
      } else {
        roundRectPath(ctx, g.x - half, g.top - 14, g.width, g.bottom - g.top + 24, 10);
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1 / k;
        ctx.stroke();
      }
      const colScreenW = g.width * k;
      if (colScreenW >= 22) {
        const compact = colScreenW < 76 ? g.text.replace(/^layer\s+(\d+).*/i, "L$1") : g.text;
        const fontPx = Math.max(9.5, Math.min(9.5 / k, 22));
        ctx.font = `500 ${fontPx}px ${pal.fontMono}`;
        ctx.fillStyle = pal.ink3;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(compact.toUpperCase(), g.x, g.top - 20);
      }
    }
  }
  ctx.restore();
}

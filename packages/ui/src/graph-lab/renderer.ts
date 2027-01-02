/**
 * High-performance Canvas 2D renderer for the Graph Lab.
 *
 * Measures label width against the live Canvas font (`ctx.measureText`) so long uppercase names
 * never overflow their card, caps all corner radii within the design system (`<= 10px`), and
 * renders dimmed context nodes before active/hovered/selected nodes.
 */
import { CARD_HALO_OUTSET, ringHeadingBox, type Box, type Layout, type Point, type RingGuide, type Route } from "./layout.ts";
import type { Scene, SceneNode } from "./scene.ts";
import { rectsIntersect, sampleRoute, type ViewportRect } from "./spatial.ts";
import { easeSnap, type View } from "./camera.ts";
import { type CanvasPalette, getIconPath } from "./canvas-theme.ts";
import { drawDraftingGrid, drawGuides, type PreparedEdge, type PreparedScene, prepareScene, roundRectPath } from "./renderer-scene.ts";

export { prepareScene, type PreparedEdge, type PreparedScene };

/** Minimum opacity floors for non-focused dimmed context so pills and labels stay legible on light and dark registers. */
export const DIMMED_CARD_ALPHA_FLOOR = 0.44;
export const DIMMED_LABEL_ALPHA_FLOOR = 0.56;
export const DIMMED_DOT_ALPHA_FLOOR = 0.42;
export const DIMMED_EDGE_ALPHA_FLOOR = 0.22;

export function dimmedAlpha(dimAlpha: number, floor: number): number {
  const clamped = Math.max(0, Math.min(1, dimAlpha));
  return Math.max(floor, 1 - clamped * (1 - floor));
}

/** Keep dashed selected seams crisp by scaling dash/gap segments with the thicker selected stroke width. */
export function selectedEdgeDash(dash: readonly number[], lineWidth: number): readonly number[] {
  if (dash.length === 0) return [];
  const scale = Math.max(1, lineWidth / 1.4);
  return dash.map((seg, idx) => {
    const scaled = seg * scale;
    const adjusted = idx % 2 === 1 ? Math.max(scaled, lineWidth + 2.4) : scaled;
    return Math.round(adjusted * 10) / 10;
  });
}

export type DrawFrameInput = {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly view: View;
  readonly palette: CanvasPalette;
  readonly prepared: PreparedScene;
  readonly scene: Scene;
  readonly prevBoxes: ReadonlyMap<string, Box> | null;
  readonly morphT: number;
  readonly litNodes: ReadonlySet<string> | null;
  readonly litEdges: ReadonlySet<string> | null;
  readonly dimAlpha: number;
  readonly cut: ReadonlySet<string> | null;
  readonly lost: ReadonlySet<string> | null;
  readonly selected: string | null;
  readonly selectedEdge: string | null;
  readonly hoverNode: string | null;
  readonly hoverEdge: string | null;
  readonly pulsePhase: number;
  readonly pulseActive: boolean;
  readonly bottomInset?: number | undefined;
  readonly topInset?: number | undefined;
};

/** Fit `text` to `maxWidth` in the context's active font so text can never protrude past a card edge. */
function fitTextToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 8) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  const ellW = ctx.measureText(ellipsis).width;
  if (ellW >= maxWidth) return ellipsis;
  let lo = 1;
  let hi = text.length - 1;
  let best = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(text.slice(0, mid)).width + ellW <= maxWidth) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return `${text.slice(0, best)}${ellipsis}`;
}

function drawArrowhead(ctx: CanvasRenderingContext2D, tip: Point, angle: number, size: number, color: string): void {
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.48);
  ctx.lineTo(-size * 0.78, 0);
  ctx.lineTo(-size, size * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function strokePreparedEdge(ctx: CanvasRenderingContext2D, pe: PreparedEdge, morphPos: ReadonlyMap<string, Point> | null): void {
  if (morphPos !== null) {
    const a = morphPos.get(pe.edge.from);
    const b = morphPos.get(pe.edge.to);
    if (!a || !b) return;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    return;
  }
  if (pe.path) ctx.stroke(pe.path);
}

function drawEdges(input: DrawFrameInput, vp: ViewportRect, morphPos: ReadonlyMap<string, Point> | null): void {
  const { ctx, prepared, palette, view, litEdges, dimAlpha, cut, selectedEdge, hoverEdge, pulsePhase, pulseActive } = input;
  const k = view.k;
  const hasFocus = litEdges !== null;
  const bgOpacityFactor = k < 0.28 ? 0.34 : k < 0.5 ? 0.56 : 0.78;
  const bgDimMult = hasFocus ? dimmedAlpha(dimAlpha, DIMMED_EDGE_ALPHA_FLOOR) : 1;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (morphPos === null && bgDimMult > 0.03) {
    if (k < 0.45) {
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";
      for (const batch of prepared.bgBatches) {
        const alpha = batch.roleAlpha * bgOpacityFactor * bgDimMult;
        if (alpha < 0.02) continue;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = palette.type[batch.type];
        ctx.lineWidth = Math.max(batch.width, 0.85 / Math.max(k, 0.25));
        ctx.stroke(batch.path);
      }
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    } else {
      for (const pe of prepared.edges) {
        if (pe.edge.drift !== null || !pe.path || !rectsIntersect(pe.aabb, vp)) continue;
        const roleAlpha = pe.edge.role === "cross" ? 0.52 : 0.85;
        const alpha = roleAlpha * bgOpacityFactor * bgDimMult;
        if (alpha < 0.02) continue;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = palette.type[pe.edge.type];
        ctx.lineWidth = Math.max(pe.baseWidth, 0.85 / Math.max(k, 0.25));
        ctx.setLineDash([...pe.dash]);
        ctx.stroke(pe.path);
      }
      ctx.setLineDash([]);
    }
    if (k >= 0.55 && !hasFocus) {
      ctx.globalAlpha = 0.78;
      for (const pe of prepared.edges) {
        if (pe.edge.drift !== null || !rectsIntersect(pe.aabb, vp)) continue;
        drawArrowhead(ctx, pe.route.p1, pe.tipAngle, 6.2, palette.type[pe.edge.type]);
      }
    }
  } else if (morphPos !== null) {
    ctx.globalAlpha = 0.45 * bgOpacityFactor;
    for (const pe of prepared.edges) {
      ctx.strokeStyle = palette.type[pe.edge.type];
      ctx.lineWidth = Math.max(pe.baseWidth, 1 / Math.max(k, 0.25));
      strokePreparedEdge(ctx, pe, morphPos);
    }
  }

  const activeEdges: PreparedEdge[] = [];
  let selectedPrepared: PreparedEdge | null = null;
  for (const pe of prepared.edges) {
    const id = pe.edge.id;
    if (selectedEdge === id) {
      selectedPrepared = pe;
    } else if ((litEdges?.has(id) ?? false) || (cut?.has(id) ?? false) || hoverEdge === id || pe.edge.drift !== null) {
      activeEdges.push(pe);
    }
  }
  if (selectedPrepared !== null) activeEdges.push(selectedPrepared);

  const chipDraws: { readonly pe: PreparedEdge; readonly text: string; readonly color: string; readonly isSel: boolean }[] = [];
  for (const pe of activeEdges) {
    if (morphPos === null && !rectsIntersect(pe.aabb, vp)) continue;
    const id = pe.edge.id;
    const isCut = cut?.has(id) ?? false;
    const isSel = selectedEdge === id;
    const isHov = hoverEdge === id;
    const isLit = litEdges?.has(id) ?? false;
    const danger = isCut || pe.edge.drift !== null;
    const color = danger ? palette.danger : palette.type[pe.edge.type];
    const accentColor = danger ? palette.danger : palette.accent;
    const strokeWidth = isSel
      ? Math.max(pe.baseWidth * 2.0, 2.6 / Math.max(k, 0.25))
      : Math.max(pe.baseWidth * (isLit ? 1.32 : 1) * (isHov ? 1.5 : 1), 1.4 / Math.max(k, 0.22));

    if (isSel) {
      ctx.save();
      ctx.globalAlpha = palette.isDark ? 0.36 : 0.24;
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(strokeWidth + 7, 9 / Math.max(k, 0.35));
      ctx.setLineDash([]);
      strokePreparedEdge(ctx, pe, morphPos);
      ctx.restore();
    }

    ctx.globalAlpha = hasFocus && !isLit && !isSel && !isHov && !isCut ? 0.35 : 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.setLineDash(isCut ? (isSel ? [5, 5] : [4, 4]) : isSel ? [...selectedEdgeDash(pe.dash, strokeWidth)] : [...pe.dash]);
    strokePreparedEdge(ctx, pe, morphPos);
    ctx.setLineDash([]);

    if (morphPos === null) {
      if (isSel) {
        const originR = Math.max(3.2, Math.min(5, 3.4 / Math.max(k, 0.45)));
        ctx.fillStyle = accentColor;
        ctx.strokeStyle = palette.panel;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(pe.route.p0.x, pe.route.p0.y, originR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const arrowSize = isSel
        ? Math.max(8.5, Math.min(12, 8.5 / Math.max(k, 0.45)))
        : Math.max(7, Math.min(10.5, 7 / Math.max(k, 0.45)));
      drawArrowhead(ctx, pe.route.p1, pe.tipAngle, arrowSize, color);
      if (pulseActive && (isLit || isSel || isHov) && !isCut && activeEdges.length <= 80) {
        const pt = sampleRoute(pe.route, pulsePhase);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(2.6, Math.min(4.6, 3 / Math.max(k, 0.45))), 0, Math.PI * 2);
        ctx.fill();
      }
      const chipText = pe.chipText !== "" ? pe.chipText : isSel ? pe.edge.type : "";
      if (chipText !== "" && (k >= 1.15 || isSel || isHov || (isLit && activeEdges.length <= 16))) {
        chipDraws.push({ pe, text: chipText, color: isSel ? accentColor : color, isSel });
      }
    }
  }

  if (chipDraws.length > 0) {
    const placedChips: ViewportRect[] = prepared.nodes.map(({ box: { x, y, w, h } }) => ({
      minX: x - w / 2,
      minY: y - h / 2,
      maxX: x + w / 2,
      maxY: y + h / 2,
    }));
    // Prioritize the selected seam's chip ahead of crossing active edges so its badge is never displaced.
    const prioritizedChips = chipDraws.toSorted((a, b) => Number(b.isSel) - Number(a.isSel));
    for (const chip of prioritizedChips) {
      drawEdgeChip(ctx, chip.pe.route.mid, chip.text, chip.color, k, palette, placedChips, chip.isSel);
    }
  }
  ctx.restore();
}

function drawEdgeChip(
  ctx: CanvasRenderingContext2D,
  mid: Point,
  text: string,
  color: string,
  k: number,
  pal: CanvasPalette,
  placed: ViewportRect[],
  selected = false,
): void {
  const invK = 1 / Math.max(k, 0.85);
  ctx.font = `${selected ? 600 : 500} 10px ${pal.fontMono}`;
  const rw = Math.ceil(ctx.measureText(text).width) + 12;
  const w = (rw + 2) * invK;
  const h = 16 * invK;
  const rect: ViewportRect = { minX: mid.x - w / 2 - 2 * invK, minY: mid.y - h / 2 - 2 * invK, maxX: mid.x + w / 2 + 2 * invK, maxY: mid.y + h / 2 + 2 * invK };
  for (const prev of placed) if (rectsIntersect(prev, rect)) return;
  placed.push(rect);

  ctx.save();
  ctx.translate(mid.x, mid.y);
  ctx.scale(invK, invK);
  ctx.fillStyle = selected ? pal.raised : pal.panel;
  ctx.strokeStyle = color;
  ctx.lineWidth = selected ? 1.5 : 1;
  roundRectPath(ctx, -rw / 2, -8, rw, 16, 4);
  ctx.globalAlpha = 1;
  ctx.fill();
  ctx.globalAlpha = selected ? 1 : 0.65;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.font = `${selected ? 600 : 500} 10px ${pal.fontMono}`;
  ctx.fillStyle = selected ? pal.ink : pal.ink2;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
}

type NodeFlags = {
  readonly root: boolean;
  readonly selected: boolean;
  readonly hovered: boolean;
  readonly seamEndpoint?: boolean | undefined;
  readonly lost: boolean;
  readonly lit: boolean | null;
  readonly dimAlpha: number;
};

function drawNodeCard(ctx: CanvasRenderingContext2D, n: SceneNode, x: number, y: number, w: number, h: number, k: number, pal: CanvasPalette, flags: NodeFlags): void {
  const service = n.kind === "svc";
  const secret = n.secrets > 0;
  const accent = pal.kind[n.kind];
  const seamEndpoint = flags.seamEndpoint === true;
  const dimmed = flags.lit === false && !flags.selected && !flags.hovered && !flags.lost && !seamEndpoint;
  const cardAlpha = dimmed ? dimmedAlpha(flags.dimAlpha, DIMMED_CARD_ALPHA_FLOOR) : 1;
  const labelAlpha = dimmed ? dimmedAlpha(flags.dimAlpha, DIMMED_LABEL_ALPHA_FLOOR) : 1;
  const rx = service ? 8 : 6;

  ctx.save();
  ctx.globalAlpha = cardAlpha;
  if (k < 0.32 && !service && !flags.selected && !flags.hovered && !flags.lost && !seamEndpoint) {
    ctx.fillStyle = pal.panel;
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = accent;
    ctx.globalAlpha = cardAlpha * 0.62;
    ctx.fillRect(x - w / 2 + 4, y - 3, w - 8, 6);
    if (n.drift !== null) {
      ctx.globalAlpha = cardAlpha;
      ctx.fillStyle = pal.danger;
      ctx.fillRect(x + w / 2 - 7, y - h / 2 - 2, 9, 9);
    }
    ctx.restore();
    return;
  }

  if (flags.lost) {
    ctx.fillStyle = pal.lostHalo;
    ctx.strokeStyle = pal.danger;
    ctx.lineWidth = 1.8;
    roundRectPath(
      ctx,
      x - w / 2 - CARD_HALO_OUTSET,
      y - h / 2 - CARD_HALO_OUTSET,
      w + CARD_HALO_OUTSET * 2,
      h + CARD_HALO_OUTSET * 2,
      Math.min(10, rx + 2),
    );
    ctx.fill();
    ctx.stroke();
  }
  if (flags.selected || flags.hovered || seamEndpoint) {
    ctx.strokeStyle = flags.selected || seamEndpoint ? pal.accent : pal.ink2;
    ctx.lineWidth = flags.selected ? 2 : seamEndpoint ? 1.8 : 1.4;
    if (flags.selected) ctx.setLineDash([5, 3]);
    roundRectPath(
      ctx,
      x - w / 2 - CARD_HALO_OUTSET,
      y - h / 2 - CARD_HALO_OUTSET,
      w + CARD_HALO_OUTSET * 2,
      h + CARD_HALO_OUTSET * 2,
      Math.min(10, rx + 2),
    );
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (flags.hovered || flags.selected || seamEndpoint) {
    ctx.save();
    ctx.shadowColor = pal.cardShadow;
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = pal.raised;
    roundRectPath(ctx, x - w / 2, y - h / 2, w, h, rx);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.fillStyle = pal.isDark && service ? pal.raised : pal.panel;
    roundRectPath(ctx, x - w / 2, y - h / 2, w, h, rx);
    ctx.fill();
  }

  ctx.strokeStyle = dimmed ? pal.hairlineStrong : flags.root || flags.selected || seamEndpoint ? pal.accent : service ? accent : pal.hairlineStrong;
  ctx.lineWidth = !dimmed && flags.root ? 2.2 : !dimmed && seamEndpoint ? 1.6 : !dimmed && service ? 1.4 : 1;
  if (n.fold) ctx.setLineDash([4, 3]);
  roundRectPath(ctx, x - w / 2, y - h / 2, w, h, rx);
  ctx.stroke();
  ctx.setLineDash([]);

  if (service) {
    ctx.fillStyle = accent;
    roundRectPath(ctx, x - w / 2 + 1, y - h / 2 + 6, 3.5, h - 12, 2);
    ctx.fill();
  }

  if (k >= 0.32) {
    const iconKey = n.fold ? "fold" : n.kind;
    const icon = k >= 0.36 ? getIconPath(iconKey) : null;
    if (icon) {
      const iconSize = service ? 13.5 : 11.5;
      ctx.save();
      ctx.translate(x - w / 2 + (service ? 11 : 8.5), y - iconSize / 2);
      ctx.scale(iconSize / 24, iconSize / 24);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke(icon);
      ctx.restore();
    } else {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(x - w / 2 + (service ? 14 : 12), y, service ? 3.2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = labelAlpha;
    const fontSize = service ? 12.6 : 11.5;
    ctx.font = `${service ? 600 : 400} ${fontSize}px ${pal.fontSans}`;
    ctx.fillStyle = service ? pal.ink : pal.ink2;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const leftPad = service ? 29 : 23;
    const rightPad = n.fold && secret ? 26 : 10;
    const label = fitTextToWidth(ctx, n.name, w - leftPad - rightPad);
    ctx.fillText(label, x - w / 2 + leftPad, y + 0.5);

    if (n.fold && secret) {
      ctx.font = `500 10px ${pal.fontMono}`;
      ctx.fillStyle = pal.secret;
      ctx.textAlign = "right";
      ctx.fillText(String(n.secrets), x + w / 2 - 8, y + 0.5);
    }
  }

  if (n.drift !== null) {
    ctx.globalAlpha = cardAlpha;
    ctx.fillStyle = pal.danger;
    ctx.strokeStyle = pal.ground;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x + w / 2 - 3, y - h / 2 + 3, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawNodeDot(ctx: CanvasRenderingContext2D, n: SceneNode, x: number, y: number, r: number, k: number, pal: CanvasPalette, flags: NodeFlags): void {
  const service = n.kind === "svc";
  const accent = pal.kind[n.kind];
  const seamEndpoint = flags.seamEndpoint === true;
  const dimmed = flags.lit === false && !flags.selected && !flags.hovered && !flags.lost && !seamEndpoint;
  ctx.save();
  ctx.globalAlpha = dimmed ? dimmedAlpha(flags.dimAlpha, DIMMED_DOT_ALPHA_FLOOR) : 1;

  const emphasized = flags.root || flags.hovered || flags.selected || seamEndpoint || flags.lit === true;
  const drawR = emphasized ? Math.max(r, 6 / Math.max(k, 0.35)) : Math.max(r, 3.6 / Math.max(k, 0.4));

  if (flags.lost) {
    ctx.fillStyle = pal.lostDotHalo;
    ctx.strokeStyle = pal.danger;
    ctx.lineWidth = 1.6 / Math.max(k, 0.45);
    ctx.beginPath();
    ctx.arc(x, y, drawR + 5 / Math.max(k, 0.45), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (flags.selected || flags.hovered || seamEndpoint) {
    ctx.strokeStyle = flags.selected || seamEndpoint ? pal.accent : pal.ink2;
    ctx.lineWidth = 1.8 / Math.max(k, 0.45);
    if (flags.selected) ctx.setLineDash([4 / Math.max(k, 0.45), 3 / Math.max(k, 0.45)]);
    ctx.beginPath();
    ctx.arc(x, y, drawR + 5 / Math.max(k, 0.45), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = service ? accent : pal.panel;
  ctx.strokeStyle = flags.root ? pal.accent : accent;
  ctx.lineWidth = (flags.root ? 2.8 : 1.5) / Math.max(k, 0.5);
  if (n.fold) ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.arc(x, y, drawR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

export type RadialLabelInput = {
  readonly id: string;
  readonly kind: SceneNode["kind"];
  readonly depth: number;
  readonly text: string;
  readonly pos: Point;
  readonly box: Box;
  readonly bw: number;
  readonly bh: number;
  readonly isPriority: boolean;
  readonly isLit: boolean;
  readonly isDimmed?: boolean | undefined;
};

export type PlannedRadialLabel = {
  readonly id: string;
  readonly text: string;
  readonly cx: number;
  readonly cy: number;
  readonly bw: number;
  readonly bh: number;
  readonly rect: ViewportRect;
  readonly anchor: Point;
  readonly leader: boolean;
};

type EdgeSample = {
  readonly aabb: ViewportRect;
  readonly route: Route;
};

function clockwiseFromNorth(p: Point): number {
  const a = Math.atan2(p.y, p.x);
  return a < -Math.PI / 2 ? a + Math.PI * 2 : a;
}

function countEdgeOverlaps(rect: ViewportRect, edges: readonly EdgeSample[]): number {
  if (edges.length === 0 || edges.length > 160) return 0;
  let hits = 0;
  for (const e of edges) {
    if (!rectsIntersect(e.aabb, rect)) continue;
    for (let i = 1; i <= 7; i++) {
      const pt = sampleRoute(e.route, i / 8);
      if (pt.x >= rect.minX && pt.x <= rect.maxX && pt.y >= rect.minY && pt.y <= rect.maxY) {
        hits += 1;
        break;
      }
    }
  }
  return hits;
}

function radialCandidatesFor(
  item: RadialLabelInput,
  hw: number,
  hh: number,
  pad: number,
  dotClear: number,
  invK: number,
  visibleRect: ViewportRect | null,
): readonly { readonly x: number; readonly y: number; readonly penalty: number; readonly leader: boolean }[] {
  const r = Math.hypot(item.pos.x, item.pos.y);
  if (r <= 1) {
    return [
      { x: item.pos.x + dotClear + hw, y: item.pos.y, penalty: 0, leader: false },
      { x: item.pos.x, y: item.pos.y + dotClear + hh, penalty: 0.5, leader: false },
      { x: item.pos.x - dotClear - hw, y: item.pos.y, penalty: 1, leader: false },
      { x: item.pos.x, y: item.pos.y - dotClear - hh, penalty: 1.5, leader: false },
    ];
  }
  const angle = Math.atan2(item.pos.y, item.pos.x);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const sx = item.pos.x >= 0 ? 1 : -1;
  const sy = item.pos.y >= 0 ? 1 : -1;
  const outwardPenalty = item.depth === 0 ? 0.6 : 0;
  const inwardPenalty = item.depth === 0 ? 0 : 2.2;
  const innerStaggerBias = item.depth === 0 ? 5.2 : 6.4;
  const candidates: { readonly x: number; readonly y: number; readonly penalty: number; readonly leader: boolean }[] = [
    { x: item.pos.x + sx * (dotClear + hw), y: item.pos.y, penalty: outwardPenalty, leader: false },
    { x: item.pos.x - sx * (dotClear + hw), y: item.pos.y, penalty: inwardPenalty, leader: false },
    { x: item.pos.x + sx * (dotClear * 0.72 + hw * Math.max(0.35, Math.abs(cosA))), y: item.pos.y + sinA * (dotClear + hh), penalty: 0.8, leader: false },
    { x: item.pos.x, y: item.pos.y + sy * (dotClear + hh), penalty: 1.2, leader: false },
    { x: item.pos.x, y: item.pos.y - sy * (dotClear + hh), penalty: 2.0, leader: false },
    { x: item.pos.x - sx * Math.max(0, hw - dotClear * 0.4), y: item.pos.y - sy * (dotClear + hh), penalty: 2.6, leader: false },
    { x: item.pos.x - sx * Math.max(0, hw - dotClear * 0.4), y: item.pos.y + sy * (dotClear + hh), penalty: 2.8, leader: false },
  ];
  if (
    visibleRect !== null &&
    item.pos.x >= visibleRect.minX &&
    item.pos.x <= visibleRect.maxX &&
    item.pos.y >= visibleRect.minY &&
    item.pos.y <= visibleRect.maxY
  ) {
    const minCx = visibleRect.minX + hw + pad;
    const maxCx = visibleRect.maxX - hw - pad;
    if (minCx <= maxCx) {
      const clampedX = Math.max(minCx, Math.min(maxCx, item.pos.x));
      const edgeX = sx < 0 ? minCx : maxCx;
      const nearEdge = Math.abs(edgeX - item.pos.x) <= hw + dotClear + 48 * invK;
      const narrow = (visibleRect.maxX - visibleRect.minX) * (1 / invK) < 560;
      candidates.push(
        { x: clampedX, y: item.pos.y - (dotClear + hh), penalty: 2.3, leader: false },
        { x: clampedX, y: item.pos.y + (dotClear + hh), penalty: 2.5, leader: false },
        { x: clampedX, y: item.pos.y - (dotClear + hh + (item.bh + 4) * invK), penalty: 4.6, leader: true },
        { x: clampedX, y: item.pos.y + (dotClear + hh + (item.bh + 4) * invK), penalty: 4.8, leader: true },
      );
      if (nearEdge || narrow) {
        candidates.push(
          { x: edgeX, y: item.pos.y - (dotClear + hh), penalty: 2.9, leader: false },
          { x: edgeX, y: item.pos.y + (dotClear + hh), penalty: 3.1, leader: false },
          { x: edgeX, y: item.pos.y - (dotClear + hh + (item.bh + 4) * invK), penalty: 4.9, leader: true },
          { x: edgeX, y: item.pos.y + (dotClear + hh + (item.bh + 4) * invK), penalty: 5.1, leader: true },
        );
      }
    }
  }
  candidates.push(
    { x: item.pos.x + sx * (dotClear + 4 * invK + hw), y: item.pos.y + sy * (item.bh + 5) * invK, penalty: 5.0, leader: true },
    { x: item.pos.x + sx * (dotClear + 4 * invK + hw), y: item.pos.y - sy * (item.bh + 5) * invK, penalty: 5.3, leader: true },
    { x: item.pos.x - sx * (dotClear + 4 * invK + hw), y: item.pos.y + sy * (item.bh + 5) * invK, penalty: innerStaggerBias, leader: true },
    { x: item.pos.x - sx * (dotClear + 4 * invK + hw), y: item.pos.y - sy * (item.bh + 5) * invK, penalty: innerStaggerBias + 0.3, leader: true },
    { x: item.pos.x + sx * (dotClear + 18 * invK + hw), y: item.pos.y + sy * (item.bh * 1.5) * invK, penalty: 7.0, leader: true },
    { x: item.pos.x + sx * (dotClear + 18 * invK + hw), y: item.pos.y - sy * (item.bh * 1.5) * invK, penalty: 7.3, leader: true },
    { x: item.pos.x, y: item.pos.y + sy * (dotClear + hh + (item.bh + 4) * invK), penalty: 7.6, leader: true },
  );
  return candidates;
}

function viewportOverflowPenalty(rect: ViewportRect, pos: Point, visible: ViewportRect | null): number {
  if (visible === null) return 0;
  if (pos.x < visible.minX || pos.x > visible.maxX || pos.y < visible.minY || pos.y > visible.maxY) return 0;
  const over =
    Math.max(0, visible.minX - rect.minX) +
    Math.max(0, rect.maxX - visible.maxX) +
    Math.max(0, visible.minY - rect.minY) +
    Math.max(0, rect.maxY - visible.maxY);
  return over > 0 ? 40 + over * 0.1 : 0;
}

/**
 * Deterministically place radial dot labels clear of all ring headings, node dots, and previously
 * placed labels, keeping labels inside the visible viewport when possible and breaking ties among
 * clear candidates by minimum edge overlap.
 */
export function planRadialLabels(
  items: readonly RadialLabelInput[],
  layout: Layout,
  k: number,
  vp: ViewportRect,
  edges: readonly EdgeSample[] = [],
  morphPos: ReadonlyMap<string, Point> | null = null,
  visibleRect: ViewportRect | null = null,
): readonly PlannedRadialLabel[] {
  const safeK = Math.max(k, 0.08);
  const invK = 1 / safeK;
  const hardObstacles: ViewportRect[] = [];

  for (const g of layout.guides) {
    if (g.kind !== "ring" || g.r < 1) continue;
    const hb = ringHeadingBox(g as RingGuide);
    const pad = 4 * invK;
    hardObstacles.push({
      minX: hb.x - hb.w / 2 - pad,
      minY: hb.y - hb.h / 2 - pad,
      maxX: hb.x + hb.w / 2 + pad,
      maxY: hb.y + hb.h / 2 + pad,
    });
  }
  for (const [id, box] of layout.boxes) {
    const pos = morphPos?.get(id) ?? box;
    const dr = Math.max(box.w / 2, 4.5 / Math.max(safeK, 0.4)) + 2.5 * invK;
    hardObstacles.push({ minX: pos.x - dr, minY: pos.y - dr, maxX: pos.x + dr, maxY: pos.y + dr });
  }

  const rankItem = (item: RadialLabelInput) =>
    item.isPriority ? 0 : item.isLit ? 1 : item.isDimmed ? (item.kind === "svc" ? 3 : 4) : item.kind === "svc" ? 1 : 2;
  const ordered = [...items].toSorted(
    (a, b) =>
      rankItem(a) - rankItem(b) ||
      (a.kind === "svc" && b.kind === "svc" ? b.depth - a.depth : a.depth - b.depth) ||
      clockwiseFromNorth(a.pos) - clockwiseFromNorth(b.pos) ||
      a.id.localeCompare(b.id),
  );

  const placedRects: ViewportRect[] = [];
  const results: PlannedRadialLabel[] = [];

  for (const item of ordered) {
    if (item.pos.x < vp.minX || item.pos.x > vp.maxX || item.pos.y < vp.minY || item.pos.y > vp.maxY) continue;
    const hw = (item.bw / 2) * invK;
    const hh = (item.bh / 2) * invK;
    const pad = 2.5 * invK;
    const dotClear = Math.max(item.box.w / 2, 6 / Math.max(safeK, 0.35)) + 6 * invK;
    const candidates = radialCandidatesFor(item, hw, hh, pad, dotClear, invK, visibleRect);

    let best: { readonly x: number; readonly y: number; readonly rect: ViewportRect; readonly leader: boolean; readonly score: number } | null = null;
    for (const c of candidates) {
      const rect: ViewportRect = { minX: c.x - hw - pad, minY: c.y - hh - pad, maxX: c.x + hw + pad, maxY: c.y + hh + pad };
      if (hardObstacles.some((o) => rectsIntersect(o, rect)) || placedRects.some((p) => rectsIntersect(p, rect))) continue;
      const overflow = viewportOverflowPenalty(rect, item.pos, visibleRect);
      // On narrow mobile viewports, skip non-priority labels that cannot fit inside the screen at all
      // rather than chopping them off half-way across the canvas border.
      if (overflow > 0 && !item.isPriority && visibleRect !== null && (visibleRect.maxX - visibleRect.minX) * safeK < 560) continue;
      const score = c.penalty + countEdgeOverlaps(rect, edges) * 1.1 + overflow;
      if (best === null || score < best.score) best = { x: c.x, y: c.y, rect, leader: c.leader, score };
    }

    if (best === null) {
      if (!item.isPriority) continue;
      const fallback = candidates[0]!;
      const rect: ViewportRect = {
        minX: fallback.x - hw - pad,
        minY: fallback.y - hh - pad,
        maxX: fallback.x + hw + pad,
        maxY: fallback.y + hh + pad,
      };
      best = { x: fallback.x, y: fallback.y, rect, leader: false, score: 0 };
    }

    placedRects.push(best.rect);
    results.push({
      id: item.id,
      text: item.text,
      cx: best.x,
      cy: best.y,
      bw: item.bw,
      bh: item.bh,
      rect: best.rect,
      anchor: item.pos,
      leader: best.leader,
    });
  }
  return results;
}

function drawLabelLeader(
  ctx: CanvasRenderingContext2D,
  label: PlannedRadialLabel,
  dotR: number,
  invK: number,
  color: string,
  alpha = 0.72,
): void {
  const hw = (label.bw / 2) * invK;
  const hh = (label.bh / 2) * invK;
  const targetX = Math.max(label.cx - hw, Math.min(label.anchor.x, label.cx + hw));
  const targetY = Math.max(label.cy - hh, Math.min(label.anchor.y, label.cy + hh));
  const dx = targetX - label.anchor.x;
  const dy = targetY - label.anchor.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= dotR + 2 * invK) return;
  const sx = label.anchor.x + (dx / dist) * dotR;
  const sy = label.anchor.y + (dy / dist) * dotR;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 0.85 * invK;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(targetX, targetY);
  ctx.stroke();
  ctx.restore();
}

function drawRadialLabels(input: DrawFrameInput, vp: ViewportRect, morphPos: ReadonlyMap<string, Point> | null): void {
  const { ctx, prepared, view, palette, litNodes, dimAlpha, scene, selected, selectedEdge, hoverNode, lost } = input;
  if (prepared.layout.shape !== "dot") return;
  const k = view.k;
  const invK = 1 / k;
  const selectedEdgeObj = selectedEdge !== null ? (prepared.edgeById.get(selectedEdge) ?? null) : null;

  const metaById = new Map<
    string,
    { readonly node: SceneNode; readonly box: Box; readonly isPriority: boolean; readonly isLit: boolean; readonly dimmed: boolean; readonly fontPx: number }
  >();
  const labelInputs: RadialLabelInput[] = [];
  ctx.save();
  for (const { node, box } of prepared.nodes) {
    const pos = morphPos?.get(node.id) ?? box;
    if (pos.x < vp.minX || pos.x > vp.maxX || pos.y < vp.minY || pos.y > vp.maxY) continue;
    const isSeamEndpoint = selectedEdgeObj !== null && (node.id === selectedEdgeObj.from || node.id === selectedEdgeObj.to);
    const isPriority = node.id === hoverNode || node.id === selected || node.id === scene.root || isSeamEndpoint || lost?.has(node.id) === true;
    const lit = litNodes === null ? null : litNodes.has(node.id);
    const isLit = lit === true;
    const dimmed = lit === false && !isPriority;

    const service = node.kind === "svc";
    const emphasized = service || isPriority || isLit;
    const compact = k < 0.3 && !isPriority && !isLit;
    const fontPx = emphasized ? (compact ? 10.5 : 11.5) : compact ? 9.5 : 10;
    ctx.font = `${emphasized ? 600 : 400} ${fontPx}px ${palette.fontSans}`;
    const text = fitTextToWidth(ctx, node.name, 148);
    const bw = Math.ceil(ctx.measureText(text).width) + (compact ? 10 : 12);
    const bh = service || isLit ? (compact ? 16 : 18) : compact ? 14 : 15;
    metaById.set(node.id, { node, box, isPriority, isLit, dimmed, fontPx });
    labelInputs.push({
      id: node.id,
      kind: node.kind,
      depth: node.depth,
      text,
      pos,
      box,
      bw,
      bh,
      isPriority,
      isLit,
      isDimmed: dimmed,
    });
  }

  const topMargin = Math.max(8, input.topInset ?? 0);
  const bottomMargin = Math.max(8, input.bottomInset ?? 0);
  const visibleRect: ViewportRect = {
    minX: (-view.x + 8) / k,
    minY: (-view.y + topMargin) / k,
    maxX: (input.width - view.x - 8) / k,
    maxY: (input.height - bottomMargin - view.y) / k,
  };
  const planned = planRadialLabels(
    labelInputs,
    prepared.layout,
    k,
    vp,
    morphPos === null ? prepared.edges : [],
    morphPos,
    visibleRect,
  );

  for (const item of planned) {
    const meta = metaById.get(item.id);
    if (!meta) continue;
    const service = meta.node.kind === "svc";
    const emphasized = service || meta.isPriority || meta.isLit;
    const cardAlpha = meta.dimmed ? dimmedAlpha(dimAlpha, DIMMED_CARD_ALPHA_FLOOR) : 1;
    const labelAlpha = meta.dimmed ? dimmedAlpha(dimAlpha, DIMMED_LABEL_ALPHA_FLOOR) : 1;
    let labelText = item.text;
    let labelBw = item.bw;
    let labelCx = item.cx;
    if (
      !item.leader &&
      item.anchor.x >= visibleRect.minX &&
      item.anchor.x <= visibleRect.maxX &&
      (item.rect.minX < visibleRect.minX || item.rect.maxX > visibleRect.maxX)
    ) {
      const goingLeft = item.cx < item.anchor.x;
      const dotEdge = Math.max(meta.box.w / 2, 6 / Math.max(k, 0.35)) + 6 * invK;
      const availWorld = goingLeft
        ? item.anchor.x - dotEdge - visibleRect.minX
        : visibleRect.maxX - (item.anchor.x + dotEdge);
      const availPx = Math.floor(availWorld * k) - 4;
      if (availPx >= 64 && availPx < item.bw) {
        ctx.font = `${emphasized ? 600 : 400} ${meta.fontPx}px ${palette.fontSans}`;
        labelText = fitTextToWidth(ctx, meta.node.name, availPx - 12);
        labelBw = Math.ceil(ctx.measureText(labelText).width) + 12;
        labelCx = goingLeft
          ? item.anchor.x - dotEdge - (labelBw / 2) * invK
          : item.anchor.x + dotEdge + (labelBw / 2) * invK;
      }
    }
    if (item.leader) {
      const dotR = Math.max(meta.box.w / 2, 6 / Math.max(k, 0.35)) + 1.5 * invK;
      drawLabelLeader(ctx, item, dotR, invK, palette.hairlineStrong, 0.72 * cardAlpha);
    }

    ctx.save();
    ctx.translate(labelCx, item.cy);
    ctx.scale(invK, invK);
    ctx.fillStyle = palette.panel;
    ctx.globalAlpha = 0.94 * cardAlpha;
    roundRectPath(ctx, -labelBw / 2, -item.bh / 2, labelBw, item.bh, 5);
    ctx.fill();
    ctx.strokeStyle = meta.dimmed
      ? palette.hairlineStrong
      : meta.isPriority
        ? palette.accent
        : meta.isLit
          ? palette.kind[meta.node.kind]
          : service
            ? palette.kind.svc
            : palette.hairlineStrong;
    ctx.lineWidth = meta.isPriority || meta.isLit ? 1.4 : 0.9;
    ctx.globalAlpha = cardAlpha;
    ctx.stroke();
    ctx.globalAlpha = labelAlpha;
    ctx.font = `${emphasized ? 600 : 400} ${meta.fontPx}px ${palette.fontSans}`;
    ctx.fillStyle = emphasized ? palette.ink : palette.ink2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(labelText, 0, 0.5);
    ctx.restore();
  }
  ctx.restore();
}

function drawMacroServiceCallouts(input: DrawFrameInput, vp: ViewportRect, morphPos: ReadonlyMap<string, Point> | null): void {
  const { ctx, prepared, view, palette, litNodes, dimAlpha, scene, selected, selectedEdge, hoverNode } = input;
  const k = view.k;
  if (k >= 0.32 || prepared.layout.shape === "dot") return;
  const placed: ViewportRect[] = [];
  const invK = 1 / k;
  const selectedEdgeObj = selectedEdge !== null ? (prepared.edgeById.get(selectedEdge) ?? null) : null;
  const isSeamEndpoint = (id: string) => selectedEdgeObj !== null && (id === selectedEdgeObj.from || id === selectedEdgeObj.to);

  const rankCallout = (id: string) => (id === hoverNode || id === selected || id === scene.root || isSeamEndpoint(id) ? 0 : litNodes?.has(id) ? 1 : 2);
  const candidates = prepared.nodes
    .filter(({ node }) => node.kind === "svc" || node.id === scene.root || node.id === selected || node.id === hoverNode || isSeamEndpoint(node.id))
    .toSorted((a, b) => rankCallout(a.node.id) - rankCallout(b.node.id));

  ctx.save();
  ctx.font = `600 11px ${palette.fontSans}`;
  for (const { node, box } of candidates) {
    const pos = morphPos?.get(node.id) ?? box;
    if (pos.x + box.w < vp.minX || pos.x - box.w > vp.maxX || pos.y + box.h < vp.minY || pos.y - box.h > vp.maxY) continue;
    const isHero = node.id === scene.root || node.id === selected || node.id === hoverNode || isSeamEndpoint(node.id);
    const lit = litNodes === null ? null : litNodes.has(node.id);
    const dimmed = lit === false && !isHero;
    const cardAlpha = dimmed ? dimmedAlpha(dimAlpha, DIMMED_CARD_ALPHA_FLOOR) : 1;
    const labelAlpha = dimmed ? dimmedAlpha(dimAlpha, DIMMED_LABEL_ALPHA_FLOOR) : 1;

    const label = fitTextToWidth(ctx, node.name, 140);
    const bw = Math.ceil(ctx.measureText(label).width) + 16;
    const sw = (bw + 2) * invK;
    const sh = 20 * invK;
    const rect: ViewportRect = { minX: pos.x - sw / 2 - 5 * invK, minY: pos.y - sh / 2 - 5 * invK, maxX: pos.x + sw / 2 + 5 * invK, maxY: pos.y + sh / 2 + 5 * invK };
    let overlaps = false;
    for (const prev of placed) {
      if (rectsIntersect(prev, rect)) {
        overlaps = true;
        break;
      }
    }
    if (overlaps && !isHero) continue;
    placed.push(rect);

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.scale(invK, invK);
    ctx.globalAlpha = cardAlpha;
    ctx.fillStyle = palette.panel;
    ctx.strokeStyle = dimmed ? palette.hairlineStrong : isHero ? palette.accent : palette.kind.svc;
    ctx.lineWidth = isHero ? 1.8 : 1.15;
    roundRectPath(ctx, -bw / 2, -10, bw, 20, 6);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = labelAlpha;
    ctx.font = `600 11px ${palette.fontSans}`;
    ctx.fillStyle = palette.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 0.5);
    ctx.restore();
  }
  ctx.restore();
}

export function drawGraphFrame(input: DrawFrameInput): void {
  const { ctx, width, height, dpr, view, palette, prepared, scene, prevBoxes, morphT, litNodes, dimAlpha, lost, selected, hoverNode } = input;
  if (width <= 0 || height <= 0) return;

  drawDraftingGrid(ctx, view, width, height, dpr, palette);

  const pad = 160 / Math.max(view.k, 0.1);
  const vp: ViewportRect = {
    minX: -view.x / view.k - pad,
    minY: -view.y / view.k - pad,
    maxX: (width - view.x) / view.k + pad,
    maxY: (height - view.y) / view.k + pad,
  };

  let morphPos: Map<string, Point> | null = null;
  if (prevBoxes !== null && morphT < 1) {
    const t = easeSnap(morphT);
    morphPos = new Map();
    for (const { node, box } of prepared.nodes) {
      const old = prevBoxes.get(node.id);
      if (old) morphPos.set(node.id, { x: old.x + (box.x - old.x) * t, y: old.y + (box.y - old.y) * t });
      else morphPos.set(node.id, { x: box.x, y: box.y });
    }
  }

  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.k, view.k);

  if (morphPos === null) drawGuides(ctx, prepared.layout, view, palette, vp);
  drawEdges(input, vp, morphPos);

  const isDot = prepared.layout.shape === "dot";
  const drawOne = (node: SceneNode, box: Box, p: Point, flags: NodeFlags) => {
    if (isDot) drawNodeDot(ctx, node, p.x, p.y, box.w / 2, view.k, palette, flags);
    else drawNodeCard(ctx, node, p.x, p.y, box.w, box.h, view.k, palette, flags);
  };

  const selectedEdgeObj = input.selectedEdge !== null ? (prepared.edgeById.get(input.selectedEdge) ?? null) : null;
  const activePass: { node: SceneNode; box: Box; p: Point; flags: NodeFlags }[] = [];
  const topPass: { node: SceneNode; box: Box; p: Point; flags: NodeFlags }[] = [];
  for (const { node, box } of prepared.nodes) {
    const p = morphPos?.get(node.id) ?? box;
    if (p.x + box.w / 2 < vp.minX || p.x - box.w / 2 > vp.maxX || p.y + box.h / 2 < vp.minY || p.y - box.h / 2 > vp.maxY) continue;
    const seamEndpoint = selectedEdgeObj !== null && (node.id === selectedEdgeObj.from || node.id === selectedEdgeObj.to);
    const flags: NodeFlags = {
      root: node.id === scene.root,
      selected: node.id === selected,
      hovered: node.id === hoverNode,
      seamEndpoint,
      lost: lost?.has(node.id) ?? false,
      lit: litNodes === null ? null : litNodes.has(node.id),
      dimAlpha,
    };
    if (flags.hovered || flags.selected || seamEndpoint) topPass.push({ node, box, p, flags });
    else if (flags.lit === false && !flags.lost) drawOne(node, box, p, flags);
    else activePass.push({ node, box, p, flags });
  }
  for (const item of activePass) drawOne(item.node, item.box, item.p, item.flags);
  for (const item of topPass) drawOne(item.node, item.box, item.p, item.flags);

  drawRadialLabels(input, vp, morphPos);
  drawMacroServiceCallouts(input, vp, morphPos);
  ctx.restore();
}

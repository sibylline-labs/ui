/**
 * Imperative camera physics for the graph canvas: smooth exponential ease-out glides, gentle drag
 * momentum, trackpad-native pan & pinch-zoom, and clean framing helpers across desktop, laptop,
 * and phone viewports (never clipping layer-band borders).
 */
import { columnBandRect, ringHeadingBox, type Box, type ColumnGuide, type Guide, type Layout, type Point, type RingGuide } from "./layout.ts";

export type View = { x: number; y: number; k: number };

export const MIN_K = 0.08;
export const MAX_K = 3.8;
const DESKTOP_READABLE_K = 0.72;
const MOBILE_READABLE_K = 0.6;
const CONTEXT_TRAY_MIN_READABLE_K = 0.55;
const COLUMN_TOP_PAD_WITH_TRAY = 54;

/** Bottom clearance (px) reserved above the bottom HUD when ContextTray is active. */
export const CONTEXT_TRAY_BOTTOM_INSET = 64;

/** Minimum available canvas width (px) where FocusBanner and LayerCue share the top row without stacking. */
export const TOP_HUD_SIDE_BY_SIDE_MIN_W = 960;

/** Top clearance (px) reserved below the floating FocusBanner HUD strip. */
export const FOCUS_BANNER_TOP_INSET = 64;

/** Top clearance (px) reserved below FocusBanner + stacked LayerCue in Bands view. */
export const STACKED_TOP_HUD_INSET = 104;

/** Top clearance (px) reserved below standalone top-right LayerCue in Bands view (top-3 + 34px cue + 10px gap). */
export const LAYER_CUE_TOP_INSET = 56;

/** Minimum top canvas clearance inset (px) for visible Bands column eyebrow headings when no top HUD renders. */
const BANDS_HEADING_TOP_PAD = 12;

/** Minimum canvas width (px) where standalone LayerCue remains visible beside a floating desktop Inspector (`@2xl`). */
const LAYER_CUE_INSPECTOR_MIN_CANVAS_W = 672;

/** Top safety margin (px) above y=0 beyond which a column eyebrow heading sits cleanly off-screen. */
const HEADING_OFFSCREEN_MARGIN = 4;

export type BandWindow = {
  readonly total: number;
  readonly firstVisible: number;
  readonly lastVisible: number;
  readonly offLeft: number;
  readonly offRight: number;
};

export type CameraAnim = {
  readonly from: View;
  readonly to: View;
  readonly startMs: number;
  readonly durationMs: number;
};

export type CameraState = {
  view: View;
  vx: number;
  vy: number;
  anim: CameraAnim | null;
};

export function createCamera(): CameraState {
  return { view: { x: 0, y: 0, k: 1 }, vx: 0, vy: 0, anim: null };
}

export const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

/** Exponential ease-out with zero overshoot. */
export function easeSnap(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) ** 4;
}

export function screenToWorld(view: View, sx: number, sy: number): Point {
  return { x: (sx - view.x) / view.k, y: (sy - view.y) / view.k };
}

function sortedColumnGuides(guides?: readonly Guide[]): ColumnGuide[] {
  if (!guides || guides.length === 0) return [];
  return guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
}

function columnVerticalBounds(cols: readonly ColumnGuide[]): { readonly top: number; readonly bottom: number; readonly height: number } {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const c of cols) {
    const rect = columnBandRect(c);
    top = Math.min(top, c.top - 34);
    bottom = Math.max(bottom, rect.y + rect.h);
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return { top: 0, bottom: 1, height: 1 };
  return { top, bottom, height: Math.max(1, bottom - top) };
}

function bandSliceMinReadableK(cols: readonly ColumnGuide[], h: number, pad: number, narrow: boolean, bottomInset: number, topInset = 0): number {
  const minReadable = narrow ? MOBILE_READABLE_K : DESKTOP_READABLE_K;
  if (bottomInset <= 0) return minReadable;
  const topPad = Math.max(COLUMN_TOP_PAD_WITH_TRAY, topInset);
  const botPad = Math.max(narrow ? 56 : Math.max(pad, 48), bottomInset);
  const availH = Math.max(80, h - topPad - botPad);
  const kH = clampK(Math.min(availH / columnVerticalBounds(cols).height, 1.15));
  return Math.min(minReadable, Math.max(CONTEXT_TRAY_MIN_READABLE_K, kH));
}

/** Fit the entire graph bounds inside the viewport (used by explicit Fit / `F` actions). */
export function fitFullBounds(b: Layout["bounds"], w: number, h: number, pad = 28, rightInset = 0, bottomInset = 0, topInset = 0): View {
  if (w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const effectiveW = Math.max(240, w - rightInset);
  const usableW = Math.max(80, effectiveW - pad * 2);
  const topPad = topInset > 0 ? Math.max(pad, topInset) : pad;
  const botPad = bottomInset > 0 ? Math.max(pad, bottomInset) : pad;
  const usableH = Math.max(80, h - topPad - botPad);
  const centerY = topInset > 0 || bottomInset > 0 ? topPad + usableH / 2 : h / 2;
  const fitK = clampK(Math.min(usableW / bw, usableH / bh, 1.25));
  return {
    k: fitK,
    x: effectiveW / 2 - fitK * (b.minX + bw / 2),
    y: centerY - fitK * (b.minY + bh / 2),
  };
}

function expandSliceRight(cols: readonly ColumnGuide[], startIdx: number, availW: number, minReadableK: number): number {
  const startLeft = cols[startIdx]!.x - cols[startIdx]!.width / 2;
  for (let i = cols.length - 1; i > startIdx; i--) {
    const spanW = Math.max(1, cols[i]!.x + cols[i]!.width / 2 - startLeft);
    if (availW / spanW >= minReadableK) return i;
  }
  return startIdx;
}

function expandSliceLeft(cols: readonly ColumnGuide[], endIdx: number, availW: number, minReadableK: number): number {
  const endRight = cols[endIdx]!.x + cols[endIdx]!.width / 2;
  for (let i = 0; i < endIdx; i++) {
    const spanW = Math.max(1, endRight - (cols[i]!.x - cols[i]!.width / 2));
    if (availW / spanW >= minReadableK) return i;
  }
  return endIdx;
}

function frameColumnSlice(
  cols: readonly ColumnGuide[],
  startIdx: number,
  endIdx: number,
  b: Layout["bounds"],
  w: number,
  h: number,
  pad: number,
  rightInset: number,
  bottomInset = 0,
  topInset = 0,
): View {
  const effectiveW = Math.max(240, w - rightInset);
  const narrow = effectiveW < 640;
  const hPad = narrow ? 16 : pad;
  const hasBottomInset = bottomInset > 0;
  const topPad = Math.max(hasBottomInset ? COLUMN_TOP_PAD_WITH_TRAY : narrow ? 48 : Math.max(pad, 44), topInset);
  const botPad = Math.max(narrow ? 56 : Math.max(pad, 48), bottomInset);
  const availW = Math.max(80, effectiveW - hPad * 2);
  const availH = Math.max(80, h - topPad - botPad);
  const bh = Math.max(1, b.maxY - b.minY);
  const colV = hasBottomInset ? columnVerticalBounds(cols) : null;
  const first = cols[startIdx]!;
  const last = cols[endIdx]!;
  const leftWorld = first.x - first.width / 2;
  const rightWorld = last.x + last.width / 2;
  const midWorld = (leftWorld + rightWorld) / 2;
  const spanW = Math.max(1, rightWorld - leftWorld);
  const minReadable = narrow ? MOBILE_READABLE_K : DESKTOP_READABLE_K;

  const kMaxW = clampK(Math.min(availW / spanW, 1.15));
  const kH = clampK(Math.min(availH / (colV ? colV.height : bh), 1.15));
  const effectiveMin = hasBottomInset ? Math.min(minReadable, Math.max(CONTEXT_TRAY_MIN_READABLE_K, kH)) : minReadable;
  const kUpper = hasBottomInset ? Math.min(kMaxW, Math.max(kH, effectiveMin)) : kMaxW;
  let k = Math.min(kUpper, Math.max(kH, Math.min(kUpper, effectiveMin)));

  // Raise zoom symmetrically within kUpper so adjacent off-screen columns clear both edges while centered.
  let kNeeded = k;
  if (endIdx < cols.length - 1) {
    const nextLeftWorld = cols[endIdx + 1]!.x - cols[endIdx + 1]!.width / 2;
    const kNoCropRight = (effectiveW / 2 + 2) / Math.max(1, nextLeftWorld - midWorld);
    if (kNoCropRight > kNeeded) kNeeded = kNoCropRight;
  }
  if (startIdx > 0) {
    const prevRightWorld = cols[startIdx - 1]!.x + cols[startIdx - 1]!.width / 2;
    const kNoCropLeft = (effectiveW / 2 + 2) / Math.max(1, midWorld - prevRightWorld);
    if (kNoCropLeft > kNeeded) kNeeded = kNoCropLeft;
  }
  if (kNeeded > k) k = Math.min(kUpper, kNeeded);

  let x = effectiveW / 2 - k * midWorld;
  const minXPos = hPad - k * leftWorld;
  const maxXPos = effectiveW - hPad - k * rightWorld;
  x = Math.max(minXPos, Math.min(maxXPos, x));
  if (endIdx < cols.length - 1) {
    const nextLeftWorld = cols[endIdx + 1]!.x - cols[endIdx + 1]!.width / 2;
    const needRight = effectiveW + 2 - k * nextLeftWorld;
    if (x < needRight) x = Math.min(maxXPos, needRight);
  }
  if (startIdx > 0) {
    const prevRightWorld = cols[startIdx - 1]!.x + cols[startIdx - 1]!.width / 2;
    const needLeft = -2 - k * prevRightWorld;
    if (x > needLeft) x = Math.max(minXPos, needLeft);
  }

  const vertTop = colV ? colV.top : b.minY;
  const vertH = colV ? colV.height : bh;
  let y: number;
  if (vertH * k <= availH) {
    y = topPad + availH / 2 - k * (vertTop + vertH / 2);
  } else {
    const yTop = topPad - k * vertTop;
    let sliceTop = Number.POSITIVE_INFINITY;
    let sliceBottom = Number.NEGATIVE_INFINITY;
    for (let i = startIdx; i <= endIdx; i++) {
      const col = cols[i]!;
      if (col.contentTop !== undefined && col.contentBottom !== undefined) {
        sliceTop = Math.min(sliceTop, col.contentTop);
        sliceBottom = Math.max(sliceBottom, col.contentBottom);
      }
    }
    const hasSliceContent = Number.isFinite(sliceTop) && Number.isFinite(sliceBottom);
    if (hasSliceContent && yTop + sliceBottom * k > h - botPad) {
      const colHeadingTop = first.top - 20 - bandHeadingFontPx(k);
      const colHeadingBottom = first.top - 20;
      const yClearHead = topPad + 8 - k * colHeadingTop;
      const sliceH = Math.max(1, sliceBottom - sliceTop);
      if (yClearHead + sliceBottom * k <= h - botPad) {
        y = yClearHead;
      } else if (sliceH * k <= availH) {
        let yCentered = topPad + availH / 2 - k * ((sliceTop + sliceBottom) / 2);
        const headTopPx = yCentered + colHeadingTop * k;
        const headBotPx = yCentered + colHeadingBottom * k;
        if (headBotPx > 0 && headTopPx < topPad + 8) {
          const yScrollHeadOut = -2 - colHeadingBottom * k;
          if (yScrollHeadOut + sliceTop * k >= topPad) yCentered = yScrollHeadOut;
        }
        y = yCentered;
      } else {
        y = yClearHead;
      }
    } else {
      y = yTop;
    }
  }
  return { x, y, k };
}

export function fitViewForBounds(
  b: Layout["bounds"],
  w: number,
  h: number,
  kind: Layout["kind"],
  pad = 28,
  rightInset = 0,
  guides?: readonly Guide[],
  bottomInset = 0,
  topInset = 0,
): View {
  if (w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const effectiveW = Math.max(240, w - rightInset);
  const usableW = Math.max(80, effectiveW - pad * 2);
  const topPad = topInset > 0 ? Math.max(pad, topInset) : pad;
  const botPad = bottomInset > 0 ? Math.max(pad, bottomInset) : pad;
  const usableH = Math.max(80, h - topPad - botPad);
  const centerY = topInset > 0 || bottomInset > 0 ? topPad + usableH / 2 : h / 2;
  const fitK = clampK(Math.min(usableW / bw, usableH / bh, 1.25));
  const minReadableK = effectiveW < 640 ? MOBILE_READABLE_K : DESKTOP_READABLE_K;

  if (kind === "bands" && fitK < minReadableK) {
    const cols = sortedColumnGuides(guides);
    if (cols.length >= 2) {
      const narrow = effectiveW < 640;
      const hPad = narrow ? 16 : pad;
      const availW = Math.max(80, effectiveW - hPad * 2);
      const sliceMinK = bandSliceMinReadableK(cols, h, pad, narrow, bottomInset, topInset);
      const endIdx = expandSliceRight(cols, 0, availW, sliceMinK);
      return frameColumnSlice(cols, 0, endIdx, b, w, h, pad, rightInset, bottomInset, topInset);
    }
    if (effectiveW < 640) {
      const k = Math.min(1.15, Math.max(fitK, DESKTOP_READABLE_K));
      const x = 16 - k * b.minX;
      const y = Math.max(Math.max(16, topInset) - k * b.minY, centerY - k * (b.minY + bh / 2));
      return { x, y, k };
    }
  }

  if (kind === "radial" && effectiveW < 640) {
    const mobilePad = Math.min(pad, 12);
    const mobileTopPad = topInset > 0 ? Math.max(mobilePad, topInset) : mobilePad;
    const mobileBotPad = bottomInset > 0 ? Math.max(mobilePad, bottomInset) : mobilePad;
    const mobileW = Math.max(80, effectiveW - mobilePad * 2);
    const mobileH = Math.max(80, h - mobileTopPad - mobileBotPad);
    const mobileCenterY = topInset > 0 || bottomInset > 0 ? mobileTopPad + mobileH / 2 : h / 2;
    const outerR = guides?.reduce((max, g) => (g.kind === "ring" ? Math.max(max, g.r) : max), 0) ?? 0;
    const radialSpanW = outerR > 0 ? Math.min(bw, (outerR + 48) * 2) : bw;
    const radialSpanH = outerR > 0 ? Math.min(bh, (outerR + 56) * 2) : bh;
    const radialK = clampK(Math.min(mobileW / radialSpanW, mobileH / radialSpanH, 1.25));
    return {
      k: radialK,
      x: effectiveW / 2 - radialK * (b.minX + bw / 2),
      y: mobileCenterY - radialK * (b.minY + bh / 2),
    };
  }

  if (effectiveW < 640 && fitK < 0.55) {
    const k = Math.min(1.15, Math.max(fitK, DESKTOP_READABLE_K));
    return {
      x: effectiveW / 2 - k * (b.minX + bw / 2),
      y: centerY - k * (b.minY + bh / 2),
      k,
    };
  }
  return {
    k: fitK,
    x: effectiveW / 2 - fitK * (b.minX + bw / 2),
    y: centerY - fitK * (b.minY + bh / 2),
  };
}

/** Report which band columns are currently inside the canvas and how many lie off-screen left/right. */
export function visibleBandWindow(view: View, w: number, guides: readonly Guide[], rightInset = 0): BandWindow | null {
  const cols = sortedColumnGuides(guides);
  if (cols.length < 2 || w <= 0) return null;
  const effectiveW = Math.max(240, w - rightInset);
  let offLeft = 0;
  let offRight = 0;
  let firstVisible = -1;
  let lastVisible = -1;
  for (let i = 0; i < cols.length; i++) {
    const g = cols[i]!;
    const sLeft = view.x + (g.x - g.width / 2) * view.k;
    const sRight = view.x + (g.x + g.width / 2) * view.k;
    const sCenter = view.x + g.x * view.k;
    const visibleW = Math.max(0, Math.min(effectiveW, sRight) - Math.max(0, sLeft));
    const colW = Math.max(1, sRight - sLeft);
    const inView = (sCenter >= 0 && sCenter <= effectiveW) || visibleW / colW >= 0.45;
    if (!inView && sCenter < 0) offLeft += 1;
    else if (!inView && sCenter > effectiveW) offRight += 1;
    else {
      if (firstVisible === -1) firstVisible = i;
      lastVisible = i;
    }
  }
  if (firstVisible === -1) {
    const firstCenter = view.x + cols[0]!.x * view.k;
    return firstCenter > effectiveW
      ? { total: cols.length, firstVisible: 0, lastVisible: 0, offLeft: 0, offRight: cols.length }
      : { total: cols.length, firstVisible: cols.length - 1, lastVisible: cols.length - 1, offLeft: cols.length, offRight: 0 };
  }
  return { total: cols.length, firstVisible, lastVisible, offLeft, offRight };
}

/** Frame the next or previous group of off-screen band columns cleanly without mid-column cropping. */
export function frameBandStepView(
  b: Layout["bounds"],
  w: number,
  h: number,
  guides: readonly Guide[],
  current: BandWindow,
  dir: -1 | 1,
  pad = 28,
  rightInset = 0,
  bottomInset = 0,
  topInset = 0,
): View | null {
  const cols = sortedColumnGuides(guides);
  if (cols.length < 2 || w <= 0 || h <= 0) return null;
  const effectiveW = Math.max(240, w - rightInset);
  const narrow = effectiveW < 640;
  const hPad = narrow ? 16 : pad;
  const availW = Math.max(80, effectiveW - hPad * 2);
  const minReadableK = bandSliceMinReadableK(cols, h, pad, narrow, bottomInset, topInset);

  if (dir === 1) {
    let startIdx = Math.min(cols.length - 1, current.offRight === cols.length ? 0 : current.lastVisible + 1);
    const endIdx = expandSliceRight(cols, startIdx, availW, minReadableK);
    if (endIdx === cols.length - 1 && startIdx > 0) startIdx = expandSliceLeft(cols, endIdx, availW, minReadableK);
    return frameColumnSlice(cols, startIdx, endIdx, b, w, h, pad, rightInset, bottomInset, topInset);
  }
  let endIdx = Math.max(0, current.offLeft === cols.length ? cols.length - 1 : current.firstVisible - 1);
  const startIdx = expandSliceLeft(cols, endIdx, availW, minReadableK);
  if (startIdx === 0 && endIdx < cols.length - 1) endIdx = expandSliceRight(cols, startIdx, availW, minReadableK);
  return frameColumnSlice(cols, startIdx, endIdx, b, w, h, pad, rightInset, bottomInset, topInset);
}

export function frameBoxesView(boxes: readonly Box[], w: number, h: number, maxK = 1.25, rightInset = 0, bottomInset = 0, topInset = 0): View | null {
  if (boxes.length === 0 || w <= 0 || h <= 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
  }
  const usableW = Math.max(240, w - rightInset);
  const topPad = Math.max(32, topInset);
  const botPad = Math.max(32, bottomInset);
  const availH = topInset > 0 || bottomInset > 0 ? Math.max(80, h - topPad - botPad) : h - 64;
  const centerY = topInset > 0 || bottomInset > 0 ? topPad + availH / 2 : h / 2;
  const pad = boxes.length === 1 ? 140 : 72;
  const bw = Math.max(120, maxX - minX + pad * 2);
  const bh = Math.max(100, maxY - minY + pad * 2);
  const k = clampK(Math.min((usableW - 48) / bw, availH / bh, maxK));
  return {
    k,
    x: usableW / 2 - k * ((minX + maxX) / 2),
    y: centerY - k * ((minY + maxY) / 2),
  };
}

export function zoomAroundPoint(view: View, sx: number, sy: number, factor: number): View {
  const k = clampK(view.k * factor);
  const ratio = k / view.k;
  return { k, x: sx - (sx - view.x) * ratio, y: sy - (sy - view.y) * ratio };
}

export function startCameraGlide(cam: CameraState, to: View, nowMs: number, reducedMotion: boolean, durationMs = 280): void {
  cam.vx = 0;
  cam.vy = 0;
  if (reducedMotion || durationMs <= 0) {
    cam.view = { ...to };
    cam.anim = null;
    return;
  }
  const same = Math.abs(cam.view.x - to.x) < 0.5 && Math.abs(cam.view.y - to.y) < 0.5 && Math.abs(cam.view.k - to.k) < 0.002;
  if (same) {
    cam.view = { ...to };
    cam.anim = null;
    return;
  }
  cam.anim = { from: { ...cam.view }, to: { ...to }, startMs: nowMs, durationMs };
}

/** Advance camera glide or drag inertia by one frame. Returns true if another frame is needed. */
export function stepCamera(cam: CameraState, nowMs: number, dtMs: number): boolean {
  if (cam.anim !== null) {
    const raw = (nowMs - cam.anim.startMs) / cam.anim.durationMs;
    if (raw >= 1) {
      cam.view = { ...cam.anim.to };
      cam.anim = null;
      return false;
    }
    const t = easeSnap(raw);
    const { from, to } = cam.anim;
    const k = from.k * (to.k / from.k) ** t;
    cam.view = {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t,
      k,
    };
    return true;
  }
  if (Math.abs(cam.vx) > 0.05 || Math.abs(cam.vy) > 0.05) {
    const step = Math.min(dtMs, 32) / 16.67;
    cam.view = { x: cam.view.x + cam.vx * step, y: cam.view.y + cam.vy * step, k: cam.view.k };
    const decay = 0.86 ** step;
    cam.vx *= decay;
    cam.vy *= decay;
    if (Math.abs(cam.vx) <= 0.05 && Math.abs(cam.vy) <= 0.05) {
      cam.vx = 0;
      cam.vy = 0;
      return false;
    }
    return true;
  }
  return false;
}

const TIP_MAX_W = 304;
const TIP_MAX_H = 128;

export function positionTooltipEl(el: HTMLDivElement | null, x: number, y: number, vw: number, vh: number): void {
  if (!el) return;
  const left = Math.max(12, Math.min(x + 16, Math.max(12, vw - TIP_MAX_W - 12)));
  const top = Math.max(12, Math.min(y + 16, Math.max(12, vh - TIP_MAX_H - 12)));
  el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

const DESKTOP_INSPECTOR_MIN_W = 1024;
const DOCKED_INSPECTOR_MIN_W = 1536;

export type InspectorCloseRefitInput = {
  readonly wasInspectorOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly viewportWidth: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly layout: Layout;
  readonly focusNodeIds?: readonly string[] | undefined;
  readonly pad?: number | undefined;
  readonly bottomInset?: number | undefined;
  readonly topInset?: number | undefined;
};

function boxesFitInView(boxes: readonly Box[], view: View, w: number, h: number, margin = 20, bottomInset = 0, topInset = 0): boolean {
  const topMargin = Math.max(margin, topInset);
  const bottomMargin = Math.max(margin, bottomInset);
  for (const b of boxes) {
    const left = view.x + (b.x - b.w / 2) * view.k;
    const right = view.x + (b.x + b.w / 2) * view.k;
    const top = view.y + (b.y - b.h / 2) * view.k;
    const bottom = view.y + (b.y + b.h / 2) * view.k;
    if (left < margin || right > w - margin || top < topMargin || bottom > h - bottomMargin) return false;
  }
  return true;
}

function clampOffscreenBandPeek(view: View, boxes: readonly Box[], guides: readonly Guide[], w: number, margin = 20): View {
  const cols = sortedColumnGuides(guides);
  if (cols.length < 2 || boxes.length === 0) return view;
  let minBoxX = Number.POSITIVE_INFINITY;
  let maxBoxX = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    minBoxX = Math.min(minBoxX, b.x - b.w / 2);
    maxBoxX = Math.max(maxBoxX, b.x + b.w / 2);
  }
  const minX = margin - minBoxX * view.k;
  const maxX = w - margin - maxBoxX * view.k;
  if (minX > maxX) return view;
  let x = view.x;
  for (const c of cols) {
    const colLeftWorld = c.x - c.width / 2;
    const colRightWorld = c.x + c.width / 2;
    const cLeft = x + colLeftWorld * view.k;
    const cRight = x + colRightWorld * view.k;
    if (cLeft < 0 && cRight > -2 && colRightWorld < minBoxX) {
      const pushLeft = -2 - colRightWorld * view.k;
      if (pushLeft >= minX) x = Math.min(x, pushLeft);
    }
    if (cRight > w && cLeft < w + 2 && colLeftWorld > maxBoxX) {
      const pushRight = w + 2 - colLeftWorld * view.k;
      if (pushRight <= maxX) x = Math.max(x, pushRight);
    }
  }
  return { ...view, x };
}

export function floatingInspectorInset(inspectorOpen: boolean): number {
  return inspectorOpen && typeof window !== "undefined" && window.innerWidth >= DESKTOP_INSPECTOR_MIN_W && window.innerWidth < DOCKED_INSPECTOR_MIN_W ? 372 : 0;
}

/** Return the bottom clearance (px) needed when ContextTray is rendered on screen (docked on < 672px or floating on >= 672px). */
export function floatingContextTrayInset(
  hasContextTray: boolean,
  inspectorOpen: boolean,
  canvasWidth: number,
  viewportWidth: number,
): number {
  if (!hasContextTray || canvasWidth <= 0) return 0;
  if (inspectorOpen) return viewportWidth >= DOCKED_INSPECTOR_MIN_W ? CONTEXT_TRAY_BOTTOM_INSET : 0;
  return CONTEXT_TRAY_BOTTOM_INSET;
}

/**
 * Return true when `FocusBanner` and a Bands `LayerCue` stack onto two top rows rather than
 * sharing a single top row (`>= 960px` available canvas width outside the floating Inspector).
 */
export function isLayerCueStacked(
  hasFocusBanner: boolean,
  layoutKind: Layout["kind"],
  columnCount: number,
  inspectorOpen: boolean,
  canvasWidth: number,
  viewportWidth: number,
): boolean {
  if (!hasFocusBanner || layoutKind !== "bands" || columnCount < 2 || canvasWidth <= 0) return false;
  if (inspectorOpen) {
    if (viewportWidth > 0 && viewportWidth < DESKTOP_INSPECTOR_MIN_W) return false;
    if (viewportWidth < DOCKED_INSPECTOR_MIN_W) return true;
  }
  return canvasWidth < TOP_HUD_SIDE_BY_SIDE_MIN_W;
}

/** Return the top clearance (px) needed when the floating FocusBanner (and optional stacked LayerCue) is rendered over the canvas. */
export function floatingFocusBannerInset(hasFocusBanner: boolean, canvasHeight: number, stackedLayerCue = false): number {
  if (!hasFocusBanner || canvasHeight <= 0) return 0;
  return stackedLayerCue ? STACKED_TOP_HUD_INSET : FOCUS_BANNER_TOP_INSET;
}

/**
 * Return true when any 12 o'clock ring heading in `guides` intersects the centered top `FocusBanner`
 * clearance strip (`[0, topInset]`) under `view`.
 */
export function radialHeadingHitsTopInset(
  view: View,
  guides: readonly Guide[],
  canvasWidth: number,
  rightInset = 0,
  topInset = 0,
): boolean {
  if (topInset <= 0 || canvasWidth <= 0) return false;
  const effectiveW = Math.max(240, canvasWidth - rightInset);
  const bannerHalfW = Math.min(224, Math.max(80, (effectiveW - 24) / 2));
  const bannerLeft = effectiveW / 2 - bannerHalfW;
  const bannerRight = effectiveW / 2 + bannerHalfW;
  const k = Math.max(view.k, MIN_K);
  for (const g of guides) {
    if (g.kind !== "ring" || g.r < 1) continue;
    const hb = ringHeadingBox(g as RingGuide);
    const cx = view.x + hb.x * k;
    const cy = view.y + hb.y * k;
    const fontPx = k < 0.3 ? Math.min(8.5 / Math.max(k, 0.2), 34) : Math.max(9.5, Math.min(10 / k, 22));
    const halfW = (hb.w * k) / 2;
    const halfH = (fontPx * k) / 2 + 4;
    if (cx + halfW > bannerLeft && cx - halfW < bannerRight && cy + halfH > 0 && cy - halfH < topInset) {
      return true;
    }
  }
  return false;
}

/**
 * Try shifting a radial focused view horizontally so no 12 o'clock ring heading intersects the
 * centered `FocusBanner` clearance strip `[0, topInset]`, while keeping all focused boxes inside
 * `[edgeMargin, effectiveW - edgeMargin]`. Returns `null` when no horizontal shift keeps every
 * focused box comfortably in view.
 */
export function shiftRadialViewClearOfTopInset(
  view: View,
  boxes: readonly Box[],
  guides: readonly Guide[],
  canvasWidth: number,
  rightInset = 0,
  topInset = 0,
): View | null {
  if (topInset <= 0 || canvasWidth <= 0 || boxes.length === 0) return null;
  const effectiveW = Math.max(240, canvasWidth - rightInset);
  const bannerHalfW = Math.min(224, Math.max(80, (effectiveW - 24) / 2));
  const bannerLeft = effectiveW / 2 - bannerHalfW;
  const bannerRight = effectiveW / 2 + bannerHalfW;
  const k = Math.max(view.k, MIN_K);

  let maxHeadingHalfW = 0;
  for (const g of guides) {
    if (g.kind !== "ring" || g.r < 1) continue;
    const hb = ringHeadingBox(g as RingGuide);
    const cy = view.y + hb.y * k;
    const fontPx = k < 0.3 ? Math.min(8.5 / Math.max(k, 0.2), 34) : Math.max(9.5, Math.min(10 / k, 22));
    const halfH = (fontPx * k) / 2 + 4;
    if (cy + halfH > 0 && cy - halfH < topInset) {
      maxHeadingHalfW = Math.max(maxHeadingHalfW, (hb.w * k) / 2);
    }
  }
  if (maxHeadingHalfW === 0) return view;

  let minBoxX = Number.POSITIVE_INFINITY;
  let maxBoxX = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    minBoxX = Math.min(minBoxX, b.x - b.w / 2);
    maxBoxX = Math.max(maxBoxX, b.x + b.w / 2);
  }
  const edgeMargin = Math.min(96, effectiveW * 0.14);
  const minValidX = edgeMargin - minBoxX * k;
  const maxValidX = effectiveW - edgeMargin - maxBoxX * k;
  if (minValidX > maxValidX) return null;

  const leftTargetX = bannerLeft - maxHeadingHalfW - 12;
  const rightTargetX = bannerRight + maxHeadingHalfW + 12;
  const candidates: number[] = [];
  if (leftTargetX >= minValidX && leftTargetX <= maxValidX) candidates.push(leftTargetX);
  if (rightTargetX >= minValidX && rightTargetX <= maxValidX) candidates.push(rightTargetX);
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => Math.abs(a - view.x) - Math.abs(b - view.x));
  const nextView: View = { ...view, x: candidates[0]! };
  return radialHeadingHitsTopInset(nextView, guides, canvasWidth, rightInset, topInset) ? null : nextView;
}

function bandHeadingFontPx(k: number): number {
  return Math.max(9.5, Math.min(9.5 / Math.max(k, MIN_K), 22));
}

/**
 * Screen-space top Y coordinate (px) of a Bands column's painted eyebrow heading under `view`,
 * matching `drawGuides()` in `renderer-scene.ts`.
 */
export function bandHeadingTopScreenY(view: View, col: ColumnGuide): number {
  const k = Math.max(view.k, MIN_K);
  return view.y + (col.top - 20 - bandHeadingFontPx(k)) * k;
}

/**
 * Adjust a focused Bands camera view so every column eyebrow heading clears the floating top HUD
 * strip (`[0, topInset]`) with breathing room while keeping all focused boxes inside the vertical
 * viewport and above `bottomInset`. Returns `view` unchanged when `topInset <= 0`, when the layout
 * carries no column guides, or when headings already clear `topInset`.
 */
export function clearBandsTopInset(
  view: View,
  boxes: readonly Box[],
  guides: readonly Guide[],
  canvasWidth: number,
  canvasHeight: number,
  rightInset = 0,
  bottomInset = 0,
  topInset = 0,
): View {
  if (topInset <= 0 || boxes.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) return view;
  const cols = sortedColumnGuides(guides);
  if (cols.length === 0) return view;

  const targetTopPx = topInset + 4;
  let minHeadingY = Number.POSITIVE_INFINITY;
  let minColTop = Number.POSITIVE_INFINITY;
  let maxColBottom = Number.NEGATIVE_INFINITY;
  for (const col of cols) {
    minHeadingY = Math.min(minHeadingY, bandHeadingTopScreenY(view, col));
    minColTop = Math.min(minColTop, col.top);
    const rect = columnBandRect(col);
    maxColBottom = Math.max(maxColBottom, rect.y + rect.h);
  }
  if (minHeadingY >= targetTopPx) return view;

  const usableW = Math.max(240, canvasWidth - rightInset);
  const botPad = Math.max(32, bottomInset);
  const availH = Math.max(80, canvasHeight - targetTopPx - botPad);
  let minBoxX = Number.POSITIVE_INFINITY;
  let maxBoxX = Number.NEGATIVE_INFINITY;
  let maxBoxBottom = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    minBoxX = Math.min(minBoxX, b.x - b.w / 2);
    maxBoxX = Math.max(maxBoxX, b.x + b.w / 2);
    maxBoxBottom = Math.max(maxBoxBottom, b.y + b.h / 2);
  }

  const headingWorldTopAt = (scale: number) => minColTop - 20 - bandHeadingFontPx(scale);
  const solveScale = (worldBottom: number): number => {
    let scale = view.k;
    for (let i = 0; i < 3; i++) {
      const span = Math.max(1, worldBottom - headingWorldTopAt(scale));
      scale = clampK(Math.min(view.k, availH / span));
    }
    return scale;
  };

  const minReadable = usableW < 640 ? CONTEXT_TRAY_MIN_READABLE_K : DESKTOP_READABLE_K;
  const kCol = solveScale(maxColBottom);
  const kBoxes = solveScale(maxBoxBottom + 24);
  const k = kCol >= minReadable ? kCol : Math.min(view.k, kBoxes);
  const hTopWorld = headingWorldTopAt(k);
  const colSpanPx = (maxColBottom - hTopWorld) * k;
  const y = colSpanPx <= availH ? targetTopPx + (availH - colSpanPx) / 2 - hTopWorld * k : targetTopPx - hTopWorld * k;
  const x = k === view.k ? view.x : usableW / 2 - k * ((minBoxX + maxBoxX) / 2);
  return { x, y, k };
}

/**
 * Resolve the top clearance inset (px) needed for visible Bands column eyebrow headings under `view`.
 * Preserves any explicit `topInset` (such as `FocusBanner` or stacked `LayerCue`); when `topInset <= 0`,
 * reserves `LAYER_CUE_TOP_INSET` whenever standalone `LayerCue` renders over the canvas and
 * `BANDS_HEADING_TOP_PAD` otherwise so eyebrow headings never slice across the top canvas border.
 */
export function bandsTopClearanceInset(
  view: View,
  guides: readonly Guide[],
  canvasWidth: number,
  rightInset = 0,
  topInset = 0,
): number {
  if (topInset > 0) return topInset;
  if (canvasWidth <= 0) return 0;
  const cols = sortedColumnGuides(guides);
  if (cols.length === 0) return 0;
  const cueHiddenBehindInspector = rightInset > 0 && canvasWidth < LAYER_CUE_INSPECTOR_MIN_CANVAS_W;
  const win = cols.length >= 2 && !cueHiddenBehindInspector ? visibleBandWindow(view, canvasWidth, guides, rightInset) : null;
  const hasLayerCue = win !== null && (win.offLeft > 0 || win.offRight > 0);
  return hasLayerCue ? LAYER_CUE_TOP_INSET : BANDS_HEADING_TOP_PAD;
}

/**
 * Keep visible Bands column eyebrow headings clear of the top canvas edge, standalone `LayerCue`,
 * and active `FocusBanner` HUDs while keeping all focused `boxes` legible and clear of `bottomInset`.
 * When `topInset <= 0`, leaves views unchanged if headings already clear the top clearance target
 * or sit cleanly off-screen above `y = -4px`, and avoids crushing zoom below readable thresholds on
 * tall wrapped columns by scrolling a grazing heading cleanly off-screen when boxes still fit.
 */
export function clearBandsHeadingTop(
  view: View,
  boxes: readonly Box[],
  guides: readonly Guide[],
  canvasWidth: number,
  canvasHeight: number,
  rightInset = 0,
  bottomInset = 0,
  topInset = 0,
): View {
  if (boxes.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) return view;
  if (topInset > 0) return clearBandsTopInset(view, boxes, guides, canvasWidth, canvasHeight, rightInset, bottomInset, topInset);
  const cols = sortedColumnGuides(guides);
  if (cols.length === 0) return view;

  const clearanceInset = bandsTopClearanceInset(view, guides, canvasWidth, rightInset, 0);
  if (clearanceInset <= 0) return view;
  const targetTopPx = clearanceInset + 4;
  const k = Math.max(view.k, MIN_K);
  let minHeadingTop = Number.POSITIVE_INFINITY;
  let maxHeadingBottom = Number.NEGATIVE_INFINITY;
  let minColTop = Number.POSITIVE_INFINITY;
  for (const col of cols) {
    minHeadingTop = Math.min(minHeadingTop, bandHeadingTopScreenY(view, col));
    maxHeadingBottom = Math.max(maxHeadingBottom, view.y + (col.top - 20) * k);
    minColTop = Math.min(minColTop, col.top);
  }
  if (minHeadingTop >= targetTopPx || maxHeadingBottom <= -HEADING_OFFSCREEN_MARGIN) return view;

  const cleared = clearBandsTopInset(view, boxes, guides, canvasWidth, canvasHeight, rightInset, bottomInset, clearanceInset);
  const usableW = Math.max(240, canvasWidth - rightInset);
  const minReadable = usableW < 640 ? CONTEXT_TRAY_MIN_READABLE_K : DESKTOP_READABLE_K;
  if (view.k >= minReadable && cleared.k < minReadable) {
    const yScrollOut = -HEADING_OFFSCREEN_MARGIN - (minColTop - 20) * view.k;
    const botLimit = canvasHeight - Math.max(32, bottomInset);
    const topLimit = Math.max(28, targetTopPx);
    const boxesFit = boxes.every(
      (b) => yScrollOut + (b.y - b.h / 2) * view.k >= topLimit && yScrollOut + (b.y + b.h / 2) * view.k <= botLimit,
    );
    if (boxesFit) return { ...view, y: yScrollOut };
  }
  return cleared;
}

/**
 * Compute the full-width camera target when the desktop Node Inspector closes (`true -> false`),
 * returning `null` on non-closing renders or mobile/tablet full-screen overlays (`< 1024px`).
 * When an explicit focus selection remains active and extends past the default full-width view,
 * re-frame the focused subgraph across the reclaimed width without overlapping top HUD strips or
 * peeking off-screen band borders.
 */
export function inspectorCloseRefitView(input: InspectorCloseRefitInput): View | null {
  if (!input.wasInspectorOpen || input.inspectorOpen) return null;
  if (input.viewportWidth < DESKTOP_INSPECTOR_MIN_W) return null;
  if (input.canvasWidth <= 0 || input.canvasHeight <= 0) return null;
  const bottomInset = input.bottomInset ?? 0;
  const topInset = input.topInset ?? 0;
  const full = fitViewForBounds(input.layout.bounds, input.canvasWidth, input.canvasHeight, input.layout.kind, input.pad ?? 28, 0, input.layout.guides, bottomInset, topInset);
  if (!input.focusNodeIds || input.focusNodeIds.length === 0) return full;
  const focusBoxes: Box[] = [];
  for (const id of input.focusNodeIds) {
    const box = input.layout.boxes.get(id);
    if (box) focusBoxes.push(box);
  }
  if (focusBoxes.length === 0 || boxesFitInView(focusBoxes, full, input.canvasWidth, input.canvasHeight, 20, bottomInset, topInset)) return full;
  const framed = frameBoxesView(focusBoxes, input.canvasWidth, input.canvasHeight, 1.25, 0, bottomInset, topInset);
  if (!framed) return full;
  if (input.layout.kind === "radial" && radialHeadingHitsTopInset(framed, input.layout.guides, input.canvasWidth, 0, topInset)) return full;
  if (input.layout.kind === "bands") {
    const cleared = clearBandsHeadingTop(framed, focusBoxes, input.layout.guides, input.canvasWidth, input.canvasHeight, 0, bottomInset, topInset);
    return clampOffscreenBandPeek(cleared, focusBoxes, input.layout.guides, input.canvasWidth);
  }
  return framed;
}

/**
 * Imperative camera physics for the graph canvas: smooth exponential ease-out glides, gentle drag
 * momentum, trackpad-native pan & pinch-zoom, and clean framing helpers across desktop, laptop,
 * and phone viewports (never clipping layer-band borders).
 */
import type { Box, ColumnGuide, Guide, Layout, Point } from "./layout.ts";

export type View = { x: number; y: number; k: number };

export const MIN_K = 0.08;
export const MAX_K = 3.8;
const DESKTOP_READABLE_K = 0.72;
const MOBILE_READABLE_K = 0.6;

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

/** Fit the entire graph bounds inside the viewport (used by explicit Fit / `F` actions). */
export function fitFullBounds(b: Layout["bounds"], w: number, h: number, pad = 28, rightInset = 0): View {
  if (w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const effectiveW = Math.max(240, w - rightInset);
  const usableW = Math.max(80, effectiveW - pad * 2);
  const usableH = Math.max(80, h - pad * 2);
  const fitK = clampK(Math.min(usableW / bw, usableH / bh, 1.25));
  return {
    k: fitK,
    x: effectiveW / 2 - fitK * (b.minX + bw / 2),
    y: h / 2 - fitK * (b.minY + bh / 2),
  };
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
): View {
  const effectiveW = Math.max(240, w - rightInset);
  const narrow = effectiveW < 640;
  const hPad = narrow ? 16 : pad;
  const topPad = narrow ? 48 : Math.max(pad, 44);
  const botPad = narrow ? 56 : Math.max(pad, 48);
  const availW = Math.max(80, effectiveW - hPad * 2);
  const availH = Math.max(80, h - topPad - botPad);
  const bh = Math.max(1, b.maxY - b.minY);
  const first = cols[startIdx]!;
  const last = cols[endIdx]!;
  const leftWorld = first.x - first.width / 2;
  const rightWorld = last.x + last.width / 2;
  const spanW = Math.max(1, rightWorld - leftWorld);
  const minReadable = narrow ? MOBILE_READABLE_K : DESKTOP_READABLE_K;

  const kMaxW = clampK(Math.min(availW / spanW, 1.15));
  const kH = clampK(Math.min(availH / bh, 1.15));
  let k = Math.min(kMaxW, Math.max(kH, Math.min(kMaxW, minReadable)));

  if (endIdx < cols.length - 1) {
    const nextCol = cols[endIdx + 1]!;
    const distToNext = Math.max(1, nextCol.x - nextCol.width / 2 - leftWorld);
    const kNoCropRight = (effectiveW + 2 - hPad) / distToNext;
    if (k < kNoCropRight && kNoCropRight <= kMaxW) k = kNoCropRight;
  }

  let x = effectiveW / 2 - k * ((leftWorld + rightWorld) / 2);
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

  const y = bh * k <= availH ? topPad + availH / 2 - k * (b.minY + bh / 2) : topPad - k * b.minY;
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
): View {
  if (w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const effectiveW = Math.max(240, w - rightInset);
  const usableW = Math.max(80, effectiveW - pad * 2);
  const usableH = Math.max(80, h - pad * 2);
  const fitK = clampK(Math.min(usableW / bw, usableH / bh, 1.25));
  const minReadableK = effectiveW < 640 ? MOBILE_READABLE_K : DESKTOP_READABLE_K;

  if (kind === "bands" && fitK < minReadableK) {
    const cols = sortedColumnGuides(guides);
    if (cols.length >= 2) {
      const hPad = effectiveW < 640 ? 16 : pad;
      const availW = Math.max(80, effectiveW - hPad * 2);
      const firstLeft = cols[0]!.x - cols[0]!.width / 2;
      let endIdx = 0;
      for (let i = cols.length - 1; i >= 0; i--) {
        const spanW = Math.max(1, cols[i]!.x + cols[i]!.width / 2 - firstLeft);
        if (availW / spanW >= minReadableK) {
          endIdx = i;
          break;
        }
      }
      return frameColumnSlice(cols, 0, endIdx, b, w, h, pad, rightInset);
    }
    if (effectiveW < 640) {
      const k = Math.min(1.15, Math.max(fitK, DESKTOP_READABLE_K));
      const x = 16 - k * b.minX;
      const y = Math.max(16 - k * b.minY, h / 2 - k * (b.minY + bh / 2));
      return { x, y, k };
    }
  }

  if (kind === "radial" && effectiveW < 640) {
    const mobilePad = Math.min(pad, 12);
    const mobileW = Math.max(80, effectiveW - mobilePad * 2);
    const mobileH = Math.max(80, h - mobilePad * 2);
    const outerR = guides?.reduce((max, g) => (g.kind === "ring" ? Math.max(max, g.r) : max), 0) ?? 0;
    const radialSpanW = outerR > 0 ? Math.min(bw, (outerR + 48) * 2) : bw;
    const radialSpanH = outerR > 0 ? Math.min(bh, (outerR + 56) * 2) : bh;
    const radialK = clampK(Math.min(mobileW / radialSpanW, mobileH / radialSpanH, 1.25));
    return {
      k: radialK,
      x: effectiveW / 2 - radialK * (b.minX + bw / 2),
      y: h / 2 - radialK * (b.minY + bh / 2),
    };
  }

  if (effectiveW < 640 && fitK < 0.55) {
    const k = Math.min(1.15, Math.max(fitK, DESKTOP_READABLE_K));
    return {
      x: effectiveW / 2 - k * (b.minX + bw / 2),
      y: h / 2 - k * (b.minY + bh / 2),
      k,
    };
  }
  return {
    k: fitK,
    x: effectiveW / 2 - fitK * (b.minX + bw / 2),
    y: h / 2 - fitK * (b.minY + bh / 2),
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
): View | null {
  const cols = sortedColumnGuides(guides);
  if (cols.length < 2 || w <= 0 || h <= 0) return null;
  const effectiveW = Math.max(240, w - rightInset);
  const hPad = effectiveW < 640 ? 16 : pad;
  const availW = Math.max(80, effectiveW - hPad * 2);
  const minReadableK = effectiveW < 640 ? MOBILE_READABLE_K : DESKTOP_READABLE_K;

  if (dir === 1) {
    const startIdx = Math.min(cols.length - 1, current.offRight === cols.length ? 0 : current.lastVisible + 1);
    const startLeft = cols[startIdx]!.x - cols[startIdx]!.width / 2;
    let endIdx = startIdx;
    for (let i = cols.length - 1; i >= startIdx; i--) {
      const spanW = Math.max(1, cols[i]!.x + cols[i]!.width / 2 - startLeft);
      if (availW / spanW >= minReadableK) {
        endIdx = i;
        break;
      }
    }
    return frameColumnSlice(cols, startIdx, endIdx, b, w, h, pad, rightInset);
  }
  const endIdx = Math.max(0, current.offLeft === cols.length ? cols.length - 1 : current.firstVisible - 1);
  const endRight = cols[endIdx]!.x + cols[endIdx]!.width / 2;
  let startIdx = endIdx;
  for (let i = 0; i <= endIdx; i++) {
    const spanW = Math.max(1, endRight - (cols[i]!.x - cols[i]!.width / 2));
    if (availW / spanW >= minReadableK) {
      startIdx = i;
      break;
    }
  }
  return frameColumnSlice(cols, startIdx, endIdx, b, w, h, pad, rightInset);
}

export function frameBoxesView(boxes: readonly Box[], w: number, h: number, maxK = 1.25, rightInset = 0): View | null {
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
  const pad = boxes.length === 1 ? 140 : 72;
  const bw = Math.max(120, maxX - minX + pad * 2);
  const bh = Math.max(100, maxY - minY + pad * 2);
  const k = clampK(Math.min((usableW - 48) / bw, (h - 64) / bh, maxK));
  return {
    k,
    x: usableW / 2 - k * ((minX + maxX) / 2),
    y: h / 2 - k * ((minY + maxY) / 2),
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
};

function boxesFitInView(boxes: readonly Box[], view: View, w: number, h: number, margin = 20): boolean {
  for (const b of boxes) {
    const left = view.x + (b.x - b.w / 2) * view.k;
    const right = view.x + (b.x + b.w / 2) * view.k;
    const top = view.y + (b.y - b.h / 2) * view.k;
    const bottom = view.y + (b.y + b.h / 2) * view.k;
    if (left < margin || right > w - margin || top < margin || bottom > h - margin) return false;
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

/**
 * Compute the full-width camera target when the desktop Node Inspector closes (`true -> false`),
 * returning `null` on non-closing renders or mobile/tablet full-screen overlays (`< 1024px`).
 * When an explicit focus selection remains active and extends past the default full-width view,
 * re-frame the focused subgraph across the reclaimed width without peeking off-screen band borders.
 */
export function inspectorCloseRefitView(input: InspectorCloseRefitInput): View | null {
  if (!input.wasInspectorOpen || input.inspectorOpen) return null;
  if (input.viewportWidth < DESKTOP_INSPECTOR_MIN_W) return null;
  if (input.canvasWidth <= 0 || input.canvasHeight <= 0) return null;
  const full = fitViewForBounds(input.layout.bounds, input.canvasWidth, input.canvasHeight, input.layout.kind, input.pad ?? 28, 0, input.layout.guides);
  if (!input.focusNodeIds || input.focusNodeIds.length === 0) return full;
  const focusBoxes: Box[] = [];
  for (const id of input.focusNodeIds) {
    const box = input.layout.boxes.get(id);
    if (box) focusBoxes.push(box);
  }
  if (focusBoxes.length === 0 || boxesFitInView(focusBoxes, full, input.canvasWidth, input.canvasHeight)) return full;
  const framed = frameBoxesView(focusBoxes, input.canvasWidth, input.canvasHeight, 1.25, 0);
  if (!framed) return full;
  return input.layout.kind === "bands" ? clampOffscreenBandPeek(framed, focusBoxes, input.layout.guides, input.canvasWidth) : framed;
}

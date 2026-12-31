/**
 * Imperative camera physics for the graph canvas: smooth exponential ease-out glides, gentle drag
 * momentum, trackpad-native pan & pinch-zoom, and clean framing helpers across desktop, laptop,
 * and phone viewports (never clipping layer-band borders).
 */
import type { Box, Layout, Point } from "./layout.ts";

export type View = { x: number; y: number; k: number };

export const MIN_K = 0.08;
export const MAX_K = 3.8;
const MOBILE_READABLE_K = 0.72;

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

export function fitViewForBounds(b: Layout["bounds"], w: number, h: number, kind: Layout["kind"], pad = 28, rightInset = 0): View {
  if (w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const effectiveW = Math.max(240, w - rightInset);
  const usableW = Math.max(80, effectiveW - pad * 2);
  const usableH = Math.max(80, h - pad * 2);
  const fitK = clampK(Math.min(usableW / bw, usableH / bh, 1.25));

  // On phones, if full-estate fit would shrink text below legibility, anchor cleanly at the left
  // margin (`16 - k * b.minX`) so Layer 0's left border is never clipped and panning right reveals
  // the rest of the layers.
  if (w < 640 && fitK < 0.55) {
    const k = Math.min(1.15, Math.max(fitK, MOBILE_READABLE_K));
    const x = kind === "bands" ? 16 - k * b.minX : w / 2 - k * (b.minX + bw / 2);
    const y = kind === "bands" ? Math.max(16 - k * b.minY, h / 2 - k * (b.minY + bh / 2)) : h / 2 - k * (b.minY + bh / 2);
    return { x, y, k };
  }
  return {
    k: fitK,
    x: effectiveW / 2 - fitK * (b.minX + bw / 2),
    y: h / 2 - fitK * (b.minY + bh / 2),
  };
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

export function floatingInspectorInset(inspectorOpen: boolean): number {
  return inspectorOpen && typeof window !== "undefined" && window.innerWidth >= 1024 && window.innerWidth < 1536 ? 372 : 0;
}

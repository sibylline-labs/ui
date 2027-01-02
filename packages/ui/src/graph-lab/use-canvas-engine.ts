"use client";

/**
 * Demand-driven RAF engine hook for the Graph Lab HTML5 Canvas 2D surface.
 */
import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import type { Box, Layout, Point } from "./layout.ts";
import type { Scene } from "./scene.ts";
import { buildSpatialIndex } from "./spatial.ts";
import {
  type BandWindow,
  type CameraState,
  clearBandsTopInset,
  createCamera,
  fitFullBounds,
  fitViewForBounds,
  floatingContextTrayInset,
  floatingFocusBannerInset,
  floatingInspectorInset,
  frameBandStepView,
  frameBoxesView,
  inspectorCloseRefitView,
  isLayerCueStacked,
  positionTooltipEl,
  radialHeadingHitsTopInset,
  screenToWorld,
  shiftRadialViewClearOfTopInset,
  startCameraGlide,
  stepCamera,
  type View,
  visibleBandWindow,
  zoomAroundPoint,
} from "./camera.ts";
import type { FocusRequest, Highlight } from "./canvas.tsx";
import type { HoverTipData } from "./canvas-overlays.tsx";
import { type CanvasPalette, resolveCanvasPalette } from "./canvas-theme.ts";
import type { MinimapHandle } from "./minimap.tsx";
import { drawGraphFrame, type PreparedScene, prepareScene } from "./renderer.ts";

const PULSE_BURST_MS = 2200;

type EngineSnapshot = {
  readonly scene: Scene;
  readonly layout: Layout;
  readonly prepared: PreparedScene;
  readonly palette: CanvasPalette | null;
  readonly highlight: Highlight;
  readonly inspectorOpen: boolean;
  readonly bottomInset: number;
  readonly topInset: number;
  readonly cut: ReadonlySet<string> | null;
  readonly lost: ReadonlySet<string> | null;
  readonly selected: string | null;
  readonly selectedEdge: string | null;
  readonly size: { readonly w: number; readonly h: number };
};

type EngineRuntime = {
  cam: CameraState;
  bandWindow: BandWindow | null;
  reducedMotion: boolean;
  hidden: boolean;
  hoverNode: string | null;
  hoverEdge: string | null;
  dimAlpha: number;
  pulseUntilMs: number;
  morph: { prevBoxes: ReadonlyMap<string, Box>; startMs: number } | null;
  rafId: number | null;
  lastFrameMs: number;
  rect: DOMRect | null;
  pointers: Map<number, Point>;
  pinchDist: number | null;
  drag: { id: number; x: number; y: number; vx: number; vy: number; lastMs: number; moving: boolean } | null;
  inspectorCloseRefit: { readonly untilMs: number; readonly w: number; readonly h: number } | null;
  pendingAutoFit: { readonly untilMs: number; readonly w: number; readonly h: number; readonly explicit: boolean } | null;
  userMoved: boolean;
  lastBottomInset: number;
  lastTopInset: number;
};

function createRuntime(): EngineRuntime {
  return {
    cam: createCamera(),
    bandWindow: null,
    reducedMotion: false,
    hidden: false,
    hoverNode: null,
    hoverEdge: null,
    dimAlpha: 0,
    pulseUntilMs: 0,
    morph: null,
    rafId: null,
    lastFrameMs: 0,
    rect: null,
    pointers: new Map(),
    pinchDist: null,
    drag: null,
    inspectorCloseRefit: null,
    pendingAutoFit: null,
    userMoved: false,
    lastBottomInset: 0,
    lastTopInset: 0,
  };
}

function resolveBottomInset(hasContextTray: boolean | undefined, inspectorOpen: boolean, canvasWidth: number): number {
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
  return floatingContextTrayInset(Boolean(hasContextTray), inspectorOpen, canvasWidth, viewportW);
}

function countColumnGuides(layout: Layout): number {
  if (layout.kind !== "bands") return 0;
  let count = 0;
  for (const g of layout.guides) if (g.kind === "column") count += 1;
  return count;
}

function resolveTopInset(hasFocusBanner: boolean, layout: Layout, inspectorOpen: boolean, canvasWidth: number, canvasHeight: number): number {
  const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
  const stacked = isLayerCueStacked(hasFocusBanner, layout.kind, countColumnGuides(layout), inspectorOpen, canvasWidth, viewportW);
  return floatingFocusBannerInset(hasFocusBanner, canvasHeight, stacked);
}

function sameBandWindow(a: BandWindow | null, b: BandWindow | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.total === b.total && a.firstVisible === b.firstVisible && a.lastVisible === b.lastVisible && a.offLeft === b.offLeft && a.offRight === b.offRight;
}

function localNodeHighlight(scene: Scene, prepared: PreparedScene, focus: string): { nodes: Set<string>; edges: Set<string> } {
  const nodes = new Set<string>([focus]);
  const edges = new Set<string>();
  for (const e of prepared.incidentEdges.get(focus) ?? []) {
    edges.add(e.id);
    nodes.add(e.from);
    nodes.add(e.to);
  }
  let cur = scene.nodes.get(focus);
  while (cur?.parent) {
    const first = cur.members[0];
    if (first !== undefined) {
      const p = scene.reach.parent.get(first);
      if (p) edges.add(scene.memberOf.get(p.edge) ?? p.edge);
    }
    nodes.add(cur.parent);
    cur = scene.nodes.get(cur.parent);
  }
  return { nodes, edges };
}

export function resolveLitSets(
  snap: { readonly scene: Scene; readonly prepared: PreparedScene; readonly highlight: Highlight },
  rt: { readonly hoverNode: string | null; readonly hoverEdge: string | null },
): { nodes: ReadonlySet<string> | null; edges: ReadonlySet<string> | null } {
  if (snap.highlight !== null) return { nodes: snap.highlight.nodes, edges: snap.highlight.edges };
  if (rt.hoverEdge !== null) {
    const e = snap.prepared.edgeById.get(rt.hoverEdge);
    if (e) return { nodes: new Set([e.from, e.to]), edges: new Set([e.id]) };
  }
  if (rt.hoverNode !== null && snap.scene.nodes.has(rt.hoverNode)) return localNodeHighlight(snap.scene, snap.prepared, rt.hoverNode);
  return { nodes: null, edges: null };
}

function paintFrameTick(
  canvas: HTMLCanvasElement,
  snap: EngineSnapshot,
  rt: EngineRuntime,
  zoomEl: HTMLSpanElement | null,
  minimap: MinimapHandle | null,
  onBandWindow: (next: BandWindow | null) => void,
  nowMs: number,
): boolean {
  if (rt.hidden || !snap.palette || snap.size.w <= 0 || snap.size.h <= 0) return false;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  const dtMs = rt.lastFrameMs === 0 ? 16.67 : Math.min(48, nowMs - rt.lastFrameMs);
  rt.lastFrameMs = nowMs;
  const reduced = rt.reducedMotion;
  let needsMore = stepCamera(rt.cam, nowMs, dtMs);

  const lit = resolveLitSets(snap, rt);
  const targetDim = lit.nodes !== null ? 1 : 0;
  if (reduced) {
    rt.dimAlpha = targetDim;
  } else if (Math.abs(rt.dimAlpha - targetDim) > 0.01) {
    rt.dimAlpha += (targetDim - rt.dimAlpha) * Math.min(1, dtMs / 130);
    if (Math.abs(rt.dimAlpha - targetDim) <= 0.01) rt.dimAlpha = targetDim;
    else needsMore = true;
  }

  let morphT = 1;
  let prevBoxes: ReadonlyMap<string, Box> | null = null;
  if (rt.morph !== null) {
    const raw = reduced ? 1 : (nowMs - rt.morph.startMs) / 360;
    if (raw >= 1) rt.morph = null;
    else {
      morphT = raw;
      prevBoxes = rt.morph.prevBoxes;
      needsMore = true;
    }
  }

  const hasEdges = (lit.edges !== null && lit.edges.size > 0 && lit.edges.size <= 80) || snap.selectedEdge !== null || rt.hoverEdge !== null;
  const pulseActive = !reduced && hasEdges && nowMs < rt.pulseUntilMs;
  if (pulseActive) needsMore = true;

  const dpr = window.devicePixelRatio || 1;
  const targetW = Math.round(snap.size.w * dpr);
  const targetH = Math.round(snap.size.h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  drawGraphFrame({
    ctx,
    width: snap.size.w,
    height: snap.size.h,
    dpr,
    view: rt.cam.view,
    palette: snap.palette,
    prepared: snap.prepared,
    scene: snap.scene,
    prevBoxes,
    morphT,
    litNodes: lit.nodes,
    litEdges: lit.edges,
    dimAlpha: rt.dimAlpha,
    cut: snap.cut,
    lost: snap.lost,
    selected: snap.selected,
    selectedEdge: snap.selectedEdge,
    hoverNode: rt.hoverNode,
    hoverEdge: rt.hoverEdge,
    pulsePhase: (nowMs % 1500) / 1500,
    pulseActive,
    bottomInset: snap.bottomInset,
    topInset: snap.topInset,
  });

  if (zoomEl) zoomEl.textContent = `${Math.round(rt.cam.view.k * 100)}%`;
  minimap?.draw(rt.cam.view, snap.size);
  const nextWindow = snap.layout.kind === "bands" ? visibleBandWindow(rt.cam.view, snap.size.w, snap.layout.guides, floatingInspectorInset(snap.inspectorOpen)) : null;
  if (!sameBandWindow(rt.bandWindow, nextWindow)) {
    rt.bandWindow = nextWindow;
    onBandWindow(nextWindow);
  }
  return needsMore;
}

function useCanvasPalette(containerRef: React.RefObject<HTMLDivElement | null>): CanvasPalette | null {
  const [palette, setPalette] = useState<CanvasPalette | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const read = () => setPalette(resolveCanvasPalette(el));
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-mode", "data-skin", "class"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", read);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", read);
    };
  }, [containerRef]);
  return palette;
}

export type CanvasEngineInput = {
  readonly scene: Scene;
  readonly layout: Layout;
  readonly fitKey: string;
  readonly fitSignal: number;
  readonly focusRequest: FocusRequest | null;
  readonly focusBanner?: { readonly nodeIds: readonly string[]; readonly preview?: boolean | undefined } | null | undefined;
  readonly highlight: Highlight;
  readonly inspectorOpen: boolean;
  readonly hasContextTray?: boolean | undefined;
  readonly cut: ReadonlySet<string> | null;
  readonly lost: ReadonlySet<string> | null;
  readonly selected: string | null;
  readonly selectedEdge: string | null;
  readonly onSelectNode: (id: string | null, e?: { shift: boolean }) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onOpenNode: (id: string) => void;
};

function focusBoxesFor(layout: Layout, nodeIds: readonly string[] | undefined): Box[] {
  if (!nodeIds || nodeIds.length === 0) return [];
  const boxes: Box[] = [];
  for (const id of nodeIds) {
    const b = layout.boxes.get(id);
    if (b) boxes.push(b);
  }
  return boxes;
}

/**
 * Frames focused nodes legibly across desktop and narrow mobile canvases. On narrow phone viewports
 * (`< 1024px`) where fitting all focused Bands columns would collapse pills below readable card zoom
 * (`k < 0.55`), anchors on the primary focused node and nearby siblings at a readable centered zoom.
 */
export function frameFocusedTarget(
  layout: Layout,
  nodeIds: readonly string[],
  canvasW: number,
  canvasH: number,
  viewportW: number,
  inset: number,
  bottomInset = 0,
  topInset = 0,
): View | null {
  const boxes = focusBoxesFor(layout, nodeIds);
  if (boxes.length === 0 || canvasW <= 0 || canvasH <= 0) return null;
  const framed = frameBoxesView(boxes, canvasW, canvasH, 1.25, inset, bottomInset, topInset);
  if (!framed) return null;
  if (layout.kind === "radial" && topInset > 0 && radialHeadingHitsTopInset(framed, layout.guides, canvasW, inset, topInset)) {
    const shifted = shiftRadialViewClearOfTopInset(framed, boxes, layout.guides, canvasW, inset, topInset);
    return shifted ?? fitViewForBounds(layout.bounds, canvasW, canvasH, "radial", 28, inset, layout.guides, bottomInset, topInset);
  }
  const bandsFramed =
    layout.kind === "bands" && topInset > 0
      ? clearBandsTopInset(framed, boxes, layout.guides, canvasW, canvasH, inset, bottomInset, topInset)
      : framed;
  if (viewportW >= 1024 || layout.kind !== "bands" || bandsFramed.k >= 0.55) return bandsFramed;
  const primary = boxes[0]!;
  const readableK = 0.58;
  const spanWorld = (canvasW - 32) / readableK;
  const near = boxes.filter((b) => Math.abs(b.x - primary.x) <= spanWorld * 0.85);
  const group = near.length > 0 ? near : [primary];
  const nearFramed = frameBoxesView(group, canvasW, canvasH, 0.72, 0, bottomInset, topInset);
  if (nearFramed && nearFramed.k >= 0.52) {
    return topInset > 0 ? clearBandsTopInset(nearFramed, group, layout.guides, canvasW, canvasH, 0, bottomInset, topInset) : nearFramed;
  }
  const minY = Math.min(...group.map((b) => b.y - b.h / 2));
  const maxY = Math.max(...group.map((b) => b.y + b.h / 2));
  const midY = (minY + maxY) / 2;
  const maxRight = Math.max(...group.map((b) => b.x + b.w / 2));
  const minLeft = Math.min(...group.map((b) => b.x - b.w / 2));
  const primaryRight = primary.x + primary.w / 2;
  const usableH = Math.max(48, canvasH - topInset - bottomInset);
  // Pull left-hand adjacent callers into view by anchoring the rightmost focused box near the right margin
  // when adjacent callers sit to the left of primary; otherwise center on the horizontal bounds.
  const x =
    minLeft < primary.x - primary.w / 2
      ? canvasW - 24 - Math.max(primaryRight, maxRight) * readableK
      : canvasW / 2 - ((minLeft + maxRight) / 2) * readableK;
  const fallback: View = {
    k: readableK,
    x,
    y: topInset + usableH / 2 - midY * readableK,
  };
  return topInset > 0 ? clearBandsTopInset(fallback, group, layout.guides, canvasW, canvasH, 0, bottomInset, topInset) : fallback;
}

function boxesFitHorizontally(view: View, boxes: readonly Box[], canvasW: number, inset: number): boolean {
  const rightLimit = Math.max(48, canvasW - inset - 12);
  return boxes.every((b) => view.x + (b.x - b.w / 2) * view.k >= 12 && view.x + (b.x + b.w / 2) * view.k <= rightLimit);
}

/**
 * Return true when a selected seam's endpoints sit below readable zoom (`k < 0.48`) or extend
 * outside the clear canvas region left of a floating desktop Inspector and between top/bottom HUDs.
 */
export function seamNeedsFraming(
  view: View,
  boxes: readonly Box[],
  canvasW: number,
  canvasH: number,
  inset: number,
  bottomInset = 0,
  topInset = 0,
): boolean {
  if (boxes.length === 0 || canvasW <= 0 || canvasH <= 0) return false;
  if (view.k < 0.48) return true;
  const room = Math.max(240, canvasW - inset);
  const marginX = 28;
  const topMargin = Math.max(28, topInset);
  const bottomMargin = Math.max(28, bottomInset);
  return boxes.some((b) => {
    const left = view.x + (b.x - b.w / 2) * view.k;
    const right = view.x + (b.x + b.w / 2) * view.k;
    const top = view.y + (b.y - b.h / 2) * view.k;
    const bottom = view.y + (b.y + b.h / 2) * view.k;
    return left < marginX || right > room - marginX || top < topMargin || bottom > canvasH - bottomMargin;
  });
}

function useCanvasLifecycle(
  input: CanvasEngineInput,
  prepared: PreparedScene,
  containerRef: React.RefObject<HTMLDivElement | null>,
  size: { readonly w: number; readonly h: number },
  setSize: React.Dispatch<React.SetStateAction<{ w: number; h: number }>>,
  getRt: () => EngineRuntime,
  scheduleFrame: () => void,
) {
  const hasFocusBanner = Boolean(input.focusBanner);
  const lastLayoutRef = useRef<{ kind: Layout["kind"]; boxes: ReadonlyMap<string, Box>; sceneRef: Scene } | null>(null);
  const fittedKeyRef = useRef<string | null>(null);
  const prevFitSignalRef = useRef(input.fitSignal);
  const prevInspectorOpenRef = useRef(input.inspectorOpen);
  const prevHasFocusRef = useRef(hasFocusBanner);
  const prevFocusIdRef = useRef<number | null>(null);
  const recentFocusRef = useRef<{ readonly id: number; readonly atMs: number } | null>(null);
  const prevFittedSizeRef = useRef<{ readonly w: number; readonly h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const rt = getRt();
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    rt.reducedMotion = mq.matches;
    rt.hidden = document.hidden;
    const onMotion = () => {
      rt.reducedMotion = mq.matches;
    };
    const onVis = () => {
      rt.hidden = document.hidden;
      if (!rt.hidden) scheduleFrame();
    };
    mq.addEventListener("change", onMotion);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", onMotion);
      document.removeEventListener("visibilitychange", onVis);
      if (rt.rafId !== null) {
        cancelAnimationFrame(rt.rafId);
        rt.rafId = null;
      }
    };
  }, [getRt, scheduleFrame]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      getRt().rect = r;
      setSize((prev) => (Math.abs(prev.w - r.width) < 0.5 && Math.abs(prev.h - r.height) < 0.5 ? prev : { w: r.width, h: r.height }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [containerRef, getRt, setSize]);

  useEffect(() => {
    const rt = getRt();
    const prev = lastLayoutRef.current;
    if (prev !== null && prev.sceneRef === input.scene && prev.kind !== input.layout.kind && !rt.reducedMotion) {
      rt.morph = { prevBoxes: prev.boxes, startMs: performance.now() };
    } else {
      rt.morph = null;
    }
    lastLayoutRef.current = { kind: input.layout.kind, boxes: input.layout.boxes, sceneRef: input.scene };
    scheduleFrame();
  }, [getRt, input.layout, input.scene, scheduleFrame]);

  useEffect(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    const w = rect && rect.width > 0 ? rect.width : size.w;
    const h = rect && rect.height > 0 ? rect.height : size.h;
    if (w <= 0 || h <= 0) return;
    const rt = getRt();
    const explicit = input.fitSignal !== prevFitSignalRef.current;
    prevFitSignalRef.current = input.fitSignal;
    const wasInspectorOpen = prevInspectorOpenRef.current;
    prevInspectorOpenRef.current = input.inspectorOpen;
    const inspectorClosed = wasInspectorOpen && !input.inspectorOpen;
    if (inspectorClosed) recentFocusRef.current = null;
    const hasFocus = Boolean(input.focusBanner && (input.focusBanner.preview || input.focusBanner.nodeIds.length > 0));
    const wasFocused = prevHasFocusRef.current;
    prevHasFocusRef.current = hasFocus;
    const focusCleared = wasFocused && !hasFocus;
    const isInitial = fittedKeyRef.current === null;
    const now = performance.now();
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
    const focusNodeIds = input.focusBanner?.nodeIds;
    const bottomInset = floatingContextTrayInset(Boolean(input.hasContextTray), input.inspectorOpen, w, viewportW);
    const topInset = resolveTopInset(hasFocusBanner, input.layout, input.inspectorOpen, w, h);

    const resolveAutoFitTarget = (cw: number, ch: number, rightInset: number, bInset: number, tInset: number, isExplicit: boolean): View => {
      let target = isExplicit
        ? fitFullBounds(input.layout.bounds, cw, ch, 28, rightInset, bInset, tInset)
        : fitViewForBounds(input.layout.bounds, cw, ch, input.layout.kind, 28, rightInset, input.layout.guides, bInset, tInset);
      if (!isExplicit && input.layout.kind === "bands" && focusNodeIds && focusNodeIds.length > 0) {
        const focusBoxes = focusBoxesFor(input.layout, focusNodeIds);
        if (focusBoxes.length > 0 && !boxesFitHorizontally(target, focusBoxes, cw, rightInset)) {
          target = frameFocusedTarget(input.layout, focusNodeIds, cw, ch, viewportW, rightInset, bInset, tInset) ?? target;
        }
      }
      return target;
    };

    if (explicit || fittedKeyRef.current !== input.fitKey) {
      fittedKeyRef.current = input.fitKey;
      recentFocusRef.current = null;
      rt.inspectorCloseRefit = null;
      rt.userMoved = false;
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
      prevFittedSizeRef.current = { w, h };
      const inset = floatingInspectorInset(input.inspectorOpen);
      const target = resolveAutoFitTarget(w, h, inset, bottomInset, topInset, explicit);
      rt.pendingAutoFit = { untilMs: now + 300, w, h, explicit };
      startCameraGlide(rt.cam, target, now, rt.reducedMotion || isInitial, explicit ? 260 : 340);
      scheduleFrame();
      return;
    }

    if (input.inspectorOpen) {
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      return;
    }

    const computeCloseTarget = (cw: number, ch: number, bInset: number, tInset: number): View | null => {
      if (viewportW >= 1024) {
        return inspectorCloseRefitView({
          wasInspectorOpen: true,
          inspectorOpen: false,
          viewportWidth: viewportW,
          canvasWidth: cw,
          canvasHeight: ch,
          layout: input.layout,
          focusNodeIds,
          bottomInset: bInset,
          topInset: tInset,
        });
      }
      if (focusNodeIds && focusNodeIds.length > 0) {
        return frameFocusedTarget(input.layout, focusNodeIds, cw, ch, viewportW, 0, bInset, tInset);
      }
      return fitViewForBounds(input.layout.bounds, cw, ch, input.layout.kind, 28, 0, input.layout.guides, bInset, tInset);
    };

    if (inspectorClosed) {
      rt.pendingAutoFit = null;
      rt.userMoved = false;
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
      prevFittedSizeRef.current = { w, h };
      const target = computeCloseTarget(w, h, bottomInset, topInset);
      if (target) {
        rt.inspectorCloseRefit = { untilMs: now + 400, w, h };
        startCameraGlide(rt.cam, target, now, rt.reducedMotion, 280);
        scheduleFrame();
      }
      return;
    }

    if (focusCleared && ((viewportW > 0 && viewportW < 1024) || !rt.userMoved)) {
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = false;
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
      prevFittedSizeRef.current = { w, h };
      const target = fitViewForBounds(input.layout.bounds, w, h, input.layout.kind, 28, 0, input.layout.guides, bottomInset, topInset);
      startCameraGlide(rt.cam, target, now, rt.reducedMotion, 260);
      scheduleFrame();
      return;
    }

    const pending = rt.inspectorCloseRefit;
    if (pending !== null) {
      if (now > pending.untilMs) {
        rt.inspectorCloseRefit = null;
      } else {
        const refitBottomInset = floatingContextTrayInset(Boolean(input.hasContextTray), false, size.w, viewportW);
        const refitTopInset = resolveTopInset(hasFocusBanner, input.layout, false, size.w, size.h);
        if (
          Math.abs(size.w - pending.w) >= 0.5 ||
          Math.abs(size.h - pending.h) >= 0.5 ||
          refitBottomInset !== rt.lastBottomInset ||
          refitTopInset !== rt.lastTopInset
        ) {
          const target = computeCloseTarget(size.w, size.h, refitBottomInset, refitTopInset);
          if (target) {
            rt.inspectorCloseRefit = { untilMs: pending.untilMs, w: size.w, h: size.h };
            rt.lastBottomInset = refitBottomInset;
            rt.lastTopInset = refitTopInset;
            prevFittedSizeRef.current = { w: size.w, h: size.h };
            startCameraGlide(rt.cam, target, now, rt.reducedMotion, 240);
            scheduleFrame();
          }
        }
      }
      return;
    }

    const pendingFit = rt.pendingAutoFit;
    if (pendingFit !== null) {
      if (now > pendingFit.untilMs) {
        rt.pendingAutoFit = null;
      } else if (
        Math.abs(w - pendingFit.w) >= 0.5 ||
        Math.abs(h - pendingFit.h) >= 0.5 ||
        bottomInset !== rt.lastBottomInset ||
        topInset !== rt.lastTopInset
      ) {
        rt.pendingAutoFit = { untilMs: pendingFit.untilMs, w, h, explicit: pendingFit.explicit };
        rt.lastBottomInset = bottomInset;
        rt.lastTopInset = topInset;
        prevFittedSizeRef.current = { w, h };
        const target = resolveAutoFitTarget(w, h, 0, bottomInset, topInset, pendingFit.explicit);
        startCameraGlide(rt.cam, target, now, rt.reducedMotion, 240);
        scheduleFrame();
        return;
      }
    }

    const prevFitted = prevFittedSizeRef.current;
    const resized = Math.abs(w - prevFitted.w) >= 1 || Math.abs(h - prevFitted.h) >= 1;
    const insetChanged = bottomInset !== rt.lastBottomInset || topInset !== rt.lastTopInset;
    if (!rt.userMoved && (insetChanged || ((bottomInset > 0 || topInset > 0) && resized))) {
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
      prevFittedSizeRef.current = { w, h };
      const target = resolveAutoFitTarget(w, h, 0, bottomInset, topInset, false);
      startCameraGlide(rt.cam, target, now, rt.reducedMotion, 240);
      scheduleFrame();
    }
  }, [containerRef, getRt, input.fitKey, input.fitSignal, input.focusBanner, input.hasContextTray, input.inspectorOpen, input.layout, scheduleFrame, size.h, size.w]);

  // Keep a selected node legible and clear of any floating inspector panel.
  useEffect(() => {
    if (!input.selected || !input.inspectorOpen || size.w <= 0 || size.h <= 0) return;
    const box = input.layout.boxes.get(input.selected);
    if (!box) return;
    const rt = getRt();
    const inset = floatingInspectorInset(true);
    const bottomInset = resolveBottomInset(input.hasContextTray, true, size.w);
    const topInset = resolveTopInset(hasFocusBanner, input.layout, true, size.w, size.h);
    const room = size.w - inset;
    if (rt.cam.view.k < 0.48) {
      const ids = new Set<string>([input.selected]);
      for (const e of prepared.incidentEdges.get(input.selected) ?? []) {
        ids.add(e.from);
        ids.add(e.to);
      }
      const boxes: Box[] = [];
      for (const id of ids) {
        const b = input.layout.boxes.get(id);
        if (b) boxes.push(b);
      }
      const rawFramed = frameBoxesView(boxes, size.w, size.h, 1.05, inset, bottomInset, topInset);
      const framed =
        rawFramed && input.layout.kind === "bands" && topInset > 0
          ? clearBandsTopInset(rawFramed, boxes, input.layout.guides, size.w, size.h, inset, bottomInset, topInset)
          : rawFramed;
      if (framed) {
        startCameraGlide(rt.cam, framed, performance.now(), rt.reducedMotion, 240);
        scheduleFrame();
        return;
      }
    }
    const sx = rt.cam.view.x + box.x * rt.cam.view.k;
    const halfW = (box.w / 2) * rt.cam.view.k;
    if (sx + halfW > room - 28) {
      const shift = sx - room / 2;
      startCameraGlide(rt.cam, { ...rt.cam.view, x: rt.cam.view.x - shift }, performance.now(), rt.reducedMotion, 240);
      scheduleFrame();
    }
  }, [getRt, hasFocusBanner, input.hasContextTray, input.inspectorOpen, input.layout, input.selected, prepared, scheduleFrame, size.h, size.w]);

  useEffect(() => {
    const req = input.focusRequest;
    if (!req || size.w <= 0 || size.h <= 0) return;
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
    if (input.inspectorOpen && viewportW > 0 && viewportW < 1024) {
      prevFocusIdRef.current = req.id;
      return;
    }
    const now = performance.now();
    const isNew = req.id !== prevFocusIdRef.current;
    const prevFocus = recentFocusRef.current;
    const isFreshResize = !isNew && prevFocus !== null && prevFocus.id === req.id && now - prevFocus.atMs < 400;
    if (!isNew && !isFreshResize) return;
    prevFocusIdRef.current = req.id;
    const bottomInset = resolveBottomInset(input.hasContextTray, input.inspectorOpen, size.w);
    const topInset = resolveTopInset(hasFocusBanner, input.layout, input.inspectorOpen, size.w, size.h);
    if (isNew) {
      recentFocusRef.current = { id: req.id, atMs: now };
      const rt = getRt();
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
    }
    const target = frameFocusedTarget(input.layout, req.nodeIds, size.w, size.h, viewportW, floatingInspectorInset(input.inspectorOpen), bottomInset, topInset);
    if (target) {
      const rt = getRt();
      startCameraGlide(rt.cam, target, now, rt.reducedMotion, isFreshResize ? 200 : 320);
      scheduleFrame();
    }
  }, [getRt, hasFocusBanner, input.focusRequest, input.hasContextTray, input.inspectorOpen, input.layout, scheduleFrame, size.h, size.w]);

  // Keep both endpoints of a selected seam legible and clear of any floating desktop inspector panel.
  useEffect(() => {
    if (!input.selectedEdge || !input.inspectorOpen || size.w <= 0 || size.h <= 0) return;
    const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
    if (viewportW > 0 && viewportW < 1024) return;
    const edge = prepared.edgeById.get(input.selectedEdge);
    if (!edge) return;
    const endpointIds = edge.from === edge.to ? [edge.from] : [edge.from, edge.to];
    const boxes = focusBoxesFor(input.layout, endpointIds);
    if (boxes.length === 0) return;
    const rt = getRt();
    const inset = floatingInspectorInset(true);
    const bottomInset = resolveBottomInset(input.hasContextTray, true, size.w);
    const topInset = resolveTopInset(hasFocusBanner, input.layout, true, size.w, size.h);
    const effectiveView = rt.cam.anim?.to ?? rt.cam.view;
    if (!seamNeedsFraming(effectiveView, boxes, size.w, size.h, inset, bottomInset, topInset)) return;
    const target = frameFocusedTarget(input.layout, endpointIds, size.w, size.h, viewportW, inset, bottomInset, topInset);
    if (!target) return;
    const alreadyTargeting =
      Math.abs(effectiveView.x - target.x) < 0.5 &&
      Math.abs(effectiveView.y - target.y) < 0.5 &&
      Math.abs(effectiveView.k - target.k) < 0.002;
    if (alreadyTargeting) return;
    rt.inspectorCloseRefit = null;
    rt.pendingAutoFit = null;
    rt.lastBottomInset = bottomInset;
    rt.lastTopInset = topInset;
    startCameraGlide(rt.cam, target, performance.now(), rt.reducedMotion, 280);
    scheduleFrame();
  }, [getRt, hasFocusBanner, input.hasContextTray, input.inspectorOpen, input.layout, input.selectedEdge, prepared, scheduleFrame, size.h, size.w]);
}

function applyTwoFingerPinch(rt: EngineRuntime, e: ReactPointerEvent<HTMLCanvasElement>, rect: DOMRect, prev: Point): void {
  const pts = [...rt.pointers.values()];
  const a = pts[0];
  const b = pts[1];
  if (!a || !b) return;
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (rt.pinchDist !== null && rt.pinchDist > 1 && dist > 1) {
    rt.cam.view = zoomAroundPoint(rt.cam.view, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top, dist / rt.pinchDist);
  }
  rt.pinchDist = dist;
  rt.cam.view = { ...rt.cam.view, x: rt.cam.view.x + (e.clientX - prev.x) * 0.5, y: rt.cam.view.y + (e.clientY - prev.y) * 0.5 };
}

function applyDragPan(rt: EngineRuntime, e: ReactPointerEvent<HTMLCanvasElement>, onStartDrag: () => void): boolean {
  const d = rt.drag;
  if (!d || d.id !== e.pointerId) return false;
  const dx = e.clientX - d.x;
  const dy = e.clientY - d.y;
  if (!d.moving) {
    if (Math.hypot(dx, dy) < 4) return true;
    d.moving = true;
    onStartDrag();
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  const now = performance.now();
  const dt = Math.max(4, now - d.lastMs);
  d.vx = d.vx * 0.55 + (dx / dt) * 16.67 * 0.45;
  d.vy = d.vy * 0.55 + (dy / dt) * 16.67 * 0.45;
  d.x = e.clientX;
  d.y = e.clientY;
  d.lastMs = now;
  rt.cam.view = { ...rt.cam.view, x: rt.cam.view.x + dx, y: rt.cam.view.y + dy };
  return true;
}

function applyWheelEvent(rt: EngineRuntime, e: WheelEvent, rect: DOMRect): void {
  rt.cam.anim = null;
  rt.cam.vx = 0;
  rt.cam.vy = 0;
  rt.inspectorCloseRefit = null;
  rt.pendingAutoFit = null;
  rt.userMoved = true;
  const mult = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  const dx = e.deltaX * mult;
  const dy = e.deltaY * mult;
  const isPinch = e.ctrlKey || e.metaKey;
  const isDiscreteWheel = !isPinch && dx === 0 && (e.deltaMode !== 0 || (Number.isInteger(dy) && Math.abs(dy) >= 48));
  if (isPinch || isDiscreteWheel) {
    const factor = Math.exp(-dy * (isPinch ? 0.01 : 0.002));
    rt.cam.view = zoomAroundPoint(rt.cam.view, e.clientX - rect.left, e.clientY - rect.top, factor);
  } else {
    rt.cam.view = { ...rt.cam.view, x: rt.cam.view.x - dx, y: rt.cam.view.y - dy };
  }
}

function buildDegreeMap(scene: Scene): { readonly inDeg: ReadonlyMap<string, number>; readonly outDeg: ReadonlyMap<string, number> } {
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const e of scene.edges) {
    outDeg.set(e.from, (outDeg.get(e.from) ?? 0) + 1);
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
  }
  return { inDeg, outDeg };
}

type PointerOpts = {
  readonly scene: Scene;
  readonly prepared: PreparedScene;
  readonly layout: Layout;
  readonly size: { readonly w: number; readonly h: number };
  readonly inspectorOpen: boolean;
  readonly hasContextTray?: boolean | undefined;
  readonly hasFocusBanner?: boolean | undefined;
  readonly spatial: ReturnType<typeof buildSpatialIndex>;
  readonly degreeMap: { readonly inDeg: ReadonlyMap<string, number>; readonly outDeg: ReadonlyMap<string, number> };
  readonly tipElRef: React.RefObject<HTMLDivElement | null>;
  readonly getRt: () => EngineRuntime;
  readonly scheduleFrame: () => void;
  readonly setTip: (tip: HoverTipData | null) => void;
  readonly setCursorMode: (mode: "grab" | "grabbing" | "pointer") => void;
  readonly onSelectNode: (id: string | null, e?: { shift: boolean }) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onOpenNode: (id: string) => void;
};

function applyHoverHit(opts: PointerOpts, sx: number, sy: number): void {
  const { scene, prepared, size, spatial, degreeMap, tipElRef, getRt, scheduleFrame, setTip, setCursorMode } = opts;
  const rt = getRt();
  const world = screenToWorld(rt.cam.view, sx, sy);
  const hitN = spatial.hitNode(world.x, world.y, 4 / Math.max(rt.cam.view.k, 0.25));
  if (hitN !== null) {
    const changed = rt.hoverNode !== hitN || rt.hoverEdge !== null;
    rt.hoverNode = hitN;
    rt.hoverEdge = null;
    if (changed) {
      rt.pulseUntilMs = performance.now() + PULSE_BURST_MS;
      const node = scene.nodes.get(hitN);
      if (node) setTip({ kind: "node", node, inCount: degreeMap.inDeg.get(hitN) ?? 0, outCount: degreeMap.outDeg.get(hitN) ?? 0, x: sx, y: sy });
      setCursorMode("pointer");
      scheduleFrame();
    }
    positionTooltipEl(tipElRef.current, sx, sy, size.w, size.h);
    return;
  }
  const hitE = spatial.hitEdge(world.x, world.y, Math.min(18, 9 / Math.max(rt.cam.view.k, 0.35)));
  if (hitE !== null) {
    const changed = rt.hoverEdge !== hitE || rt.hoverNode !== null;
    rt.hoverNode = null;
    rt.hoverEdge = hitE;
    if (changed) {
      rt.pulseUntilMs = performance.now() + PULSE_BURST_MS;
      const edge = prepared.edgeById.get(hitE);
      if (edge) setTip({ kind: "edge", edge, x: sx, y: sy });
      setCursorMode("pointer");
      scheduleFrame();
    }
    positionTooltipEl(tipElRef.current, sx, sy, size.w, size.h);
    return;
  }
  if (rt.hoverNode !== null || rt.hoverEdge !== null) {
    rt.hoverNode = null;
    rt.hoverEdge = null;
    setTip(null);
    setCursorMode("grab");
    scheduleFrame();
  }
}

function useCanvasPointer(opts: PointerOpts) {
  const { layout, size, inspectorOpen, hasContextTray, hasFocusBanner, spatial, getRt, scheduleFrame, setTip, setCursorMode, onSelectNode, onSelectEdge, onOpenNode } = opts;

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const rt = getRt();
    rt.cam.anim = null;
    rt.cam.vx = 0;
    rt.cam.vy = 0;
    rt.inspectorCloseRefit = null;
    rt.pendingAutoFit = null;
    rt.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (rt.pointers.size === 2) {
      rt.userMoved = true;
      const pts = [...rt.pointers.values()];
      const a = pts[0];
      const b = pts[1];
      if (a && b) rt.pinchDist = Math.hypot(b.x - a.x, b.y - a.y);
      rt.drag = null;
      setTip(null);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    rt.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: 0, vy: 0, lastMs: performance.now(), moving: false };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rt = getRt();
    const rect = rt.rect ?? e.currentTarget.getBoundingClientRect();
    if (rt.pointers.has(e.pointerId)) {
      const prev = rt.pointers.get(e.pointerId)!;
      rt.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (rt.pointers.size === 2) {
        applyTwoFingerPinch(rt, e, rect, prev);
        scheduleFrame();
        return;
      }
    }
    if (
      applyDragPan(rt, e, () => {
        rt.userMoved = true;
        setTip(null);
        setCursorMode("grabbing");
      })
    ) {
      scheduleFrame();
      return;
    }
    if (e.pointerType === "mouse") applyHoverHit(opts, e.clientX - rect.left, e.clientY - rect.top);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rt = getRt();
    rt.pointers.delete(e.pointerId);
    if (rt.pointers.size < 2) rt.pinchDist = null;
    const d = rt.drag;
    if (d && d.id === e.pointerId) rt.drag = null;
    if (!d || d.id !== e.pointerId) return;
    if (d.moving) {
      if (!rt.reducedMotion && Math.hypot(d.vx, d.vy) > 1.2) {
        rt.cam.vx = Math.max(-36, Math.min(36, d.vx));
        rt.cam.vy = Math.max(-36, Math.min(36, d.vy));
        scheduleFrame();
      }
      setCursorMode("grab");
      return;
    }
    const rect = rt.rect ?? e.currentTarget.getBoundingClientRect();
    const world = screenToWorld(rt.cam.view, e.clientX - rect.left, e.clientY - rect.top);
    const hitN = spatial.hitNode(world.x, world.y, 4 / Math.max(rt.cam.view.k, 0.25));
    if (hitN !== null) return onSelectNode(hitN, { shift: e.shiftKey });
    const hitE = spatial.hitEdge(world.x, world.y, Math.min(18, 9 / Math.max(rt.cam.view.k, 0.35)));
    if (hitE !== null) return onSelectEdge(hitE);
    onSelectNode(null, { shift: false });
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const rt = getRt();
    const rect = rt.rect ?? e.currentTarget.getBoundingClientRect();
    const world = screenToWorld(rt.cam.view, e.clientX - rect.left, e.clientY - rect.top);
    const hitN = spatial.hitNode(world.x, world.y, 4 / Math.max(rt.cam.view.k, 0.25));
    if (hitN !== null) return onOpenNode(hitN);
    rt.inspectorCloseRefit = null;
    rt.pendingAutoFit = null;
    rt.userMoved = false;
    const bottomInset = resolveBottomInset(hasContextTray, inspectorOpen, size.w);
    const topInset = resolveTopInset(Boolean(hasFocusBanner), layout, inspectorOpen, size.w, size.h);
    rt.lastBottomInset = bottomInset;
    rt.lastTopInset = topInset;
    startCameraGlide(rt.cam, fitFullBounds(layout.bounds, size.w, size.h, 28, floatingInspectorInset(inspectorOpen), bottomInset, topInset), performance.now(), rt.reducedMotion, 280);
    scheduleFrame();
  };

  const onPointerLeave = () => {
    const rt = getRt();
    if (rt.drag === null && (rt.hoverNode !== null || rt.hoverEdge !== null)) {
      rt.hoverNode = null;
      rt.hoverEdge = null;
      setTip(null);
      setCursorMode("grab");
      scheduleFrame();
    }
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rt = getRt();
    rt.pointers.delete(e.pointerId);
    rt.pinchDist = null;
    rt.drag = null;
    setCursorMode("grab");
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onPointerLeave, onDoubleClick };
}

export function useCanvasEngine(input: CanvasEngineInput) {
  const { scene, layout, highlight, cut, lost, selected, selectedEdge, onSelectNode, onSelectEdge, onOpenNode } = input;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomTextRef = useRef<HTMLSpanElement | null>(null);
  const minimapRef = useRef<MinimapHandle | null>(null);
  const tipElRef = useRef<HTMLDivElement | null>(null);

  const palette = useCanvasPalette(containerRef);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<HoverTipData | null>(null);
  const [cursorMode, setCursorMode] = useState<"grab" | "grabbing" | "pointer">("grab");
  const [bandWindow, setBandWindow] = useState<BandWindow | null>(null);

  const spatial = useMemo(() => buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id)), [layout, scene]);
  const prepared = useMemo(() => prepareScene(scene, layout, spatial), [scene, layout, spatial]);
  const degreeMap = useMemo(() => buildDegreeMap(scene), [scene]);

  const rtRef = useRef<EngineRuntime | null>(null);
  const getRt = useCallback((): EngineRuntime => {
    if (rtRef.current === null) rtRef.current = createRuntime();
    return rtRef.current;
  }, []);
  const snapshotRef = useRef<EngineSnapshot | null>(null);

  const scheduleFrame = useCallback(() => {
    const rt = getRt();
    if (rt.rafId !== null || rt.hidden) return;
    const step = (nowMs: number) => {
      rt.rafId = null;
      const canvas = canvasRef.current;
      const snap = snapshotRef.current;
      if (!canvas || !snap) return;
      if (paintFrameTick(canvas, snap, rt, zoomTextRef.current, minimapRef.current, setBandWindow, nowMs)) {
        rt.rafId = requestAnimationFrame(step);
      } else {
        rt.lastFrameMs = 0;
      }
    };
    rt.rafId = requestAnimationFrame(step);
  }, [getRt]);

  const hasFocusBanner = Boolean(input.focusBanner);

  useEffect(() => {
    const bottomInset = resolveBottomInset(input.hasContextTray, input.inspectorOpen, size.w);
    const topInset = resolveTopInset(hasFocusBanner, layout, input.inspectorOpen, size.w, size.h);
    snapshotRef.current = { scene, layout, prepared, palette, highlight, inspectorOpen: input.inspectorOpen, bottomInset, topInset, cut, lost, selected, selectedEdge, size };
    scheduleFrame();
  }, [scene, layout, prepared, palette, highlight, hasFocusBanner, input.hasContextTray, input.inspectorOpen, cut, lost, selected, selectedEdge, size, scheduleFrame]);

  useEffect(() => {
    if (highlight !== null || selectedEdge !== null) {
      getRt().pulseUntilMs = performance.now() + PULSE_BURST_MS;
      scheduleFrame();
    }
  }, [getRt, highlight, scheduleFrame, selectedEdge]);

  useCanvasLifecycle(input, prepared, containerRef, size, setSize, getRt, scheduleFrame);

  const onWheelEvent = useEffectEvent((e: WheelEvent) => {
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;
    const rt = getRt();
    applyWheelEvent(rt, e, rt.rect ?? el.getBoundingClientRect());
    scheduleFrame();
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => onWheelEvent(e);
    el.addEventListener("wheel", handler, { passive: false });
    return () => el.removeEventListener("wheel", handler);
  }, []);

  const handlers = useCanvasPointer({
    scene,
    prepared,
    layout,
    size,
    inspectorOpen: input.inspectorOpen,
    hasContextTray: input.hasContextTray,
    hasFocusBanner,
    spatial,
    degreeMap,
    tipElRef,
    getRt,
    scheduleFrame,
    setTip,
    setCursorMode,
    onSelectNode,
    onSelectEdge,
    onOpenNode,
  });

  const zoomBy = useCallback(
    (factor: number) => {
      const rt = getRt();
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      const s = snapshotRef.current?.size ?? { w: 0, h: 0 };
      startCameraGlide(rt.cam, zoomAroundPoint(rt.cam.view, s.w / 2, s.h / 2, factor), performance.now(), rt.reducedMotion, 180);
      scheduleFrame();
    },
    [getRt, scheduleFrame],
  );

  const fit = useCallback(() => {
    const rt = getRt();
    rt.inspectorCloseRefit = null;
    rt.pendingAutoFit = null;
    rt.userMoved = false;
    const s = snapshotRef.current?.size ?? { w: 0, h: 0 };
    const bottomInset = resolveBottomInset(input.hasContextTray, input.inspectorOpen, s.w);
    const topInset = resolveTopInset(hasFocusBanner, layout, input.inspectorOpen, s.w, s.h);
    rt.lastBottomInset = bottomInset;
    rt.lastTopInset = topInset;
    startCameraGlide(rt.cam, fitFullBounds(layout.bounds, s.w, s.h, 28, floatingInspectorInset(input.inspectorOpen), bottomInset, topInset), performance.now(), rt.reducedMotion, 260);
    scheduleFrame();
  }, [getRt, hasFocusBanner, input.hasContextTray, input.inspectorOpen, layout, scheduleFrame]);

  const stepBand = useCallback(
    (dir: -1 | 1) => {
      const rt = getRt();
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      const s = snapshotRef.current?.size ?? { w: 0, h: 0 };
      const inset = floatingInspectorInset(input.inspectorOpen);
      const bottomInset = resolveBottomInset(input.hasContextTray, input.inspectorOpen, s.w);
      const topInset = resolveTopInset(hasFocusBanner, layout, input.inspectorOpen, s.w, s.h);
      const current = visibleBandWindow(rt.cam.view, s.w, layout.guides, inset);
      if (!current) return;
      const target = frameBandStepView(layout.bounds, s.w, s.h, layout.guides, current, dir, 28, inset, bottomInset, topInset);
      if (target) {
        startCameraGlide(rt.cam, target, performance.now(), rt.reducedMotion, 260);
        scheduleFrame();
      }
    },
    [getRt, hasFocusBanner, input.hasContextTray, input.inspectorOpen, layout, scheduleFrame],
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      const rt = getRt();
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      startCameraGlide(rt.cam, { ...rt.cam.view, x: rt.cam.view.x + dx, y: rt.cam.view.y + dy }, performance.now(), rt.reducedMotion, 140);
      scheduleFrame();
    },
    [getRt, scheduleFrame],
  );

  const centreOn = useCallback(
    (wx: number, wy: number) => {
      const rt = getRt();
      const s = snapshotRef.current?.size ?? { w: 0, h: 0 };
      rt.cam.anim = null;
      rt.cam.vx = 0;
      rt.cam.vy = 0;
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      rt.cam.view = { ...rt.cam.view, x: s.w / 2 - wx * rt.cam.view.k, y: s.h / 2 - wy * rt.cam.view.k };
      scheduleFrame();
    },
    [getRt, scheduleFrame],
  );

  const frameNodeIds = useCallback(
    (nodeIds: readonly string[]) => {
      const rt = getRt();
      rt.inspectorCloseRefit = null;
      rt.pendingAutoFit = null;
      rt.userMoved = true;
      const s = snapshotRef.current?.size ?? { w: 0, h: 0 };
      const viewportW = typeof window !== "undefined" ? window.innerWidth : 0;
      const bottomInset = resolveBottomInset(input.hasContextTray, input.inspectorOpen, s.w);
      const topInset = resolveTopInset(hasFocusBanner, layout, input.inspectorOpen, s.w, s.h);
      rt.lastBottomInset = bottomInset;
      rt.lastTopInset = topInset;
      const target = frameFocusedTarget(layout, nodeIds, s.w, s.h, viewportW, floatingInspectorInset(input.inspectorOpen), bottomInset, topInset);
      if (target) {
        startCameraGlide(rt.cam, target, performance.now(), rt.reducedMotion, 320);
        scheduleFrame();
      }
    },
    [getRt, hasFocusBanner, input.hasContextTray, input.inspectorOpen, layout, scheduleFrame],
  );

  return { containerRef, canvasRef, zoomTextRef, minimapRef, tipElRef, palette, size, tip, cursorMode, bandWindow, zoomBy, fit, stepBand, panBy, centreOn, frameNodeIds, handlers };
}

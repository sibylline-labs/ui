"use client";

/**
 * Offscreen-cached HiDPI Canvas minimap. Draws all nodes once per layout/theme into an offscreen
 * bitmap, then blits + paints only the clamped viewport lens reticle on camera movement.
 */
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useImperativeHandle, useRef } from "react";

import type { Layout } from "./layout.ts";
import type { Scene } from "./scene.ts";
import type { View } from "./camera.ts";
import type { CanvasPalette } from "./canvas-theme.ts";

const W = 176;
const H = 108;

export type MinimapHandle = {
  readonly draw: (view: View, size: { readonly w: number; readonly h: number }) => void;
};

export function Minimap({
  layout,
  scene,
  palette,
  onCentre,
  handleRef,
}: {
  readonly layout: Layout;
  readonly scene: Scene;
  readonly palette: CanvasPalette | null;
  readonly onCentre: (wx: number, wy: number) => void;
  readonly handleRef: React.RefObject<MinimapHandle | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const lastViewRef = useRef<{ view: View; size: { w: number; h: number } } | null>(null);

  const b = layout.bounds;
  const bw = Math.max(1, b.maxX - b.minX);
  const bh = Math.max(1, b.maxY - b.minY);
  const scale = Math.min((W - 14) / bw, (H - 14) / bh);
  const ox = (W - bw * scale) / 2;
  const oy = (H - bh * scale) / 2;

  const paintViewport = useCallback(
    (view: View, size: { readonly w: number; readonly h: number }) => {
      lastViewRef.current = { view, size };
      const canvas = canvasRef.current;
      const cache = cacheRef.current;
      if (!canvas || !cache || !palette) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(cache, 0, 0);
      if (size.w <= 0 || size.h <= 0) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const vx = -view.x / view.k;
      const vy = -view.y / view.k;
      const whole = vx <= b.minX && vy <= b.minY && vx + size.w / view.k >= b.maxX && vy + size.h / view.k >= b.maxY;
      canvas.style.visibility = whole && !draggingRef.current ? "hidden" : "visible";
      const rawX = ox + (vx - b.minX) * scale;
      const rawY = oy + (vy - b.minY) * scale;
      const rawW = (size.w / view.k) * scale;
      const rawH = (size.h / view.k) * scale;

      const x1 = Math.max(2, Math.min(W - 6, rawX));
      const y1 = Math.max(2, Math.min(H - 6, rawY));
      const x2 = Math.max(x1 + 4, Math.min(W - 2, rawX + rawW));
      const y2 = Math.max(y1 + 4, Math.min(H - 2, rawY + rawH));

      ctx.fillStyle = palette.isDark ? "rgb(255 255 255 / 0.1)" : "rgb(0 0 0 / 0.06)";
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 1.25;
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    },
    [b.minX, b.minY, b.maxX, b.maxY, ox, oy, palette, scale],
  );

  useImperativeHandle(handleRef, () => ({ draw: paintViewport }), [paintViewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !palette) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    const octx = off.getContext("2d");
    if (!octx) return;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.fillStyle = palette.panel;
    octx.fillRect(0, 0, W, H);

    for (const n of scene.nodes.values()) {
      const box = layout.boxes.get(n.id);
      if (!box) continue;
      const px = ox + (box.x - b.minX) * scale;
      const py = oy + (box.y - b.minY) * scale;
      const pw = Math.max(2, box.w * scale);
      const ph = Math.max(2, Math.min(4, box.h * scale));
      octx.fillStyle = n.id === scene.root ? palette.accent : n.kind === "svc" ? palette.kind.svc : palette.ink3;
      octx.globalAlpha = n.kind === "svc" || n.id === scene.root ? 0.95 : 0.45;
      octx.fillRect(px - pw / 2, py - ph / 2, pw, ph);
    }
    octx.globalAlpha = 1;
    cacheRef.current = off;
    if (lastViewRef.current) paintViewport(lastViewRef.current.view, lastViewRef.current.size);
    else paintViewport({ x: 0, y: 0, k: 1 }, { w: 0, h: 0 });
  }, [b.minX, b.minY, layout, ox, oy, paintViewport, palette, scale, scene]);

  const centreAt = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onCentre((e.clientX - rect.left - ox) / scale + b.minX, (e.clientY - rect.top - oy) / scale + b.minY);
  };

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      aria-label="Graph overview minimap"
      className="hidden h-27 w-44 cursor-crosshair rounded-lg border border-hairline-strong bg-panel shadow-soft sm:block"
      onPointerDown={(e) => {
        draggingRef.current = true;
        centreAt(e);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) centreAt(e);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
    />
  );
}

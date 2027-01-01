/**
 * Resolves live CSS custom properties on `.graph-lab` into Canvas 2D colors and font stacks,
 * and caches vector `Path2D` icons for all 8 Pragma node kinds.
 */
import type { EdgeType, NodeKind } from "./model.ts";

export type CanvasPalette = {
  readonly isDark: boolean;
  readonly ground: string;
  readonly sunken: string;
  readonly panel: string;
  readonly raised: string;
  readonly ink: string;
  readonly ink2: string;
  readonly ink3: string;
  readonly hairline: string;
  readonly hairlineStrong: string;
  readonly rule: string;
  readonly accent: string;
  readonly action: string;
  readonly danger: string;
  readonly ok: string;
  readonly warn: string;
  readonly secret: string;
  readonly viewportFill: string;
  readonly columnTint: string;
  readonly lostHalo: string;
  readonly lostDotHalo: string;
  readonly cardShadow: string;
  readonly fontSans: string;
  readonly fontMono: string;
  readonly kind: Readonly<Record<NodeKind, string>>;
  readonly type: Readonly<Record<EdgeType, string>>;
};

const KIND_VAR: Readonly<Record<NodeKind, string>> = {
  svc: "--gl-svc",
  door: "--gl-door",
  res: "--gl-res",
  obj: "--gl-obj",
  wire: "--gl-wire",
  secret: "--gl-secret",
  flag: "--gl-flag",
  config: "--gl-config",
};

const TYPE_VAR: Readonly<Record<EdgeType, string>> = {
  calls: "--gl-calls",
  reads: "--gl-reads",
};

function readVar(cs: CSSStyleDeclaration, name: string, fallback: string): string {
  const val = cs.getPropertyValue(name).trim();
  return val === "" ? fallback : val;
}

function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

function isDarkSurface(cs: CSSStyleDeclaration, el: HTMLElement): boolean {
  const scheme = readVar(cs, "--scheme", cs.colorScheme);
  if (scheme.includes("dark")) return true;
  if (scheme.includes("light")) return false;
  if (el.closest(".reg-band, .reg-teal, .reg-night, .reg-masthead, [data-theme='dark'], [data-mode='dark']")) return true;
  const root = document.documentElement;
  const theme = root.getAttribute("data-theme") ?? root.getAttribute("data-mode");
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveCanvasPalette(el: HTMLElement): CanvasPalette {
  const cs = getComputedStyle(el);
  const isDark = isDarkSurface(cs, el);
  const kFb = isDark ? "oklch(0.8 0.08 240)" : "oklch(0.44 0.08 240)";
  const tFb = isDark ? "oklch(0.8 0.12 52)" : "oklch(0.44 0.12 52)";
  const kind: Record<NodeKind, string> = {
    svc: readVar(cs, KIND_VAR.svc, isDark ? "oklch(0.8 0.12 52)" : "oklch(0.44 0.12 52)"),
    door: readVar(cs, KIND_VAR.door, isDark ? "oklch(0.79 0.13 278)" : "oklch(0.43 0.13 278)"),
    res: readVar(cs, KIND_VAR.res, isDark ? "oklch(0.79 0.09 205)" : "oklch(0.43 0.09 205)"),
    obj: readVar(cs, KIND_VAR.obj, isDark ? "oklch(0.79 0.13 305)" : "oklch(0.43 0.13 305)"),
    wire: readVar(cs, KIND_VAR.wire, isDark ? "oklch(0.8 0.14 345)" : "oklch(0.44 0.14 345)"),
    secret: readVar(cs, KIND_VAR.secret, isDark ? "oklch(0.8 0.12 78)" : "oklch(0.44 0.12 78)"),
    flag: readVar(cs, KIND_VAR.flag, isDark ? "oklch(0.79 0.12 152)" : "oklch(0.43 0.12 152)"),
    config: readVar(cs, KIND_VAR.config, kFb),
  };
  const type: Record<EdgeType, string> = {
    calls: readVar(cs, TYPE_VAR.calls, tFb),
    reads: readVar(cs, TYPE_VAR.reads, isDark ? "oklch(0.8 0.12 248)" : "oklch(0.44 0.12 248)"),
  };
  const ink = readVar(cs, "--color-ink", isDark ? "rgb(245 242 238)" : "rgb(10 10 10)");
  const danger = readVar(cs, "--color-danger", isDark ? "oklch(0.75 0.15 35)" : "oklch(0.49 0.17 28)");
  const cardShadow = readVar(cs, "--color-fall", isDark ? "rgb(0 0 0 / 0.34)" : "rgb(13 46 43 / 0.13)");
  return {
    isDark,
    ground: readVar(cs, "--color-ground", isDark ? "oklch(0.2 0.03 185)" : "oklch(0.96 0.01 80)"),
    sunken: readVar(cs, "--color-sunken", isDark ? "oklch(0.17 0.03 185)" : "oklch(0.94 0.01 80)"),
    panel: readVar(cs, "--color-panel", isDark ? "oklch(0.24 0.03 185)" : "oklch(0.99 0.005 80)"),
    raised: readVar(cs, "--color-raised", isDark ? "oklch(0.27 0.03 185)" : "oklch(0.99 0.005 80)"),
    ink,
    ink2: readVar(cs, "--color-ink-2", isDark ? "rgb(245 242 238 / 0.82)" : "rgb(10 10 10 / 0.72)"),
    ink3: readVar(cs, "--color-ink-3", isDark ? "rgb(245 242 238 / 0.66)" : "rgb(10 10 10 / 0.6)"),
    hairline: readVar(cs, "--color-hairline", isDark ? "rgb(245 242 238 / 0.12)" : "rgb(10 10 10 / 0.1)"),
    hairlineStrong: readVar(cs, "--color-hairline-strong", isDark ? "rgb(245 242 238 / 0.26)" : "rgb(10 10 10 / 0.2)"),
    rule: readVar(cs, "--color-rule", isDark ? "rgb(245 242 238 / 0.34)" : "rgb(10 10 10 / 0.3)"),
    accent: readVar(cs, "--color-accent", isDark ? "oklch(0.77 0.16 128)" : "oklch(0.45 0.11 152)"),
    action: readVar(cs, "--color-action", "oklch(0.77 0.16 128)"),
    danger,
    ok: readVar(cs, "--color-ok", isDark ? "oklch(0.83 0.14 128)" : "oklch(0.45 0.11 152)"),
    warn: readVar(cs, "--color-warn", isDark ? "oklch(0.84 0.12 85)" : "oklch(0.51 0.12 75)"),
    secret: readVar(cs, "--gl-secret", kind.secret),
    viewportFill: tint(ink, isDark ? 10 : 6),
    columnTint: tint(ink, isDark ? 4 : 2.5),
    lostHalo: tint(danger, isDark ? 16 : 12),
    lostDotHalo: tint(danger, isDark ? 18 : 14),
    cardShadow,
    fontSans: readVar(cs, "--font-sans", '"DM Sans", ui-sans-serif, system-ui, sans-serif'),
    fontMono: readVar(cs, "--font-mono", '"JetBrains Mono", ui-monospace, monospace'),
    kind,
    type,
  };
}

/** 24×24 vector silhouettes for each node kind plus fold. */
const ICON_SVG_PATHS: Readonly<Record<NodeKind | "fold", string>> = {
  svc: "M3 4h18v6H3z M3 14h18v6H3z M7 7h.01 M7 17h.01",
  door: "M13 4h6v16h-6 M4 20h16 M5 20V5l8-2v17 M10 12h.01",
  res: "M4 6c0 1.7 3.6 3 8 3s8-1.3 8-3-3.6-3-8-3-8 1.3-8 3z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  obj: "M12 3l9 9-9 9-9-9z",
  wire: "M3 6h18v12H3z M3 7l9 6 9-6",
  secret: "M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2",
  flag: "M5 3v18 M5 4h12l-2.5 4.5L17 13H5",
  config: "M4 7h6 M14 7h6 M10 5v4 M4 17h10 M18 17h2 M14 15v4",
  fold: "M3 8l9-5 9 5v8l-9 5-9-5z M3 8l9 5 9-5 M12 13v9",
};

type IconKey = NodeKind | "fold";

let iconCache: Map<IconKey, Path2D> | null = null;

export function getIconPath(key: IconKey): Path2D | null {
  if (typeof Path2D === "undefined") return null;
  if (iconCache === null) {
    iconCache = new Map<IconKey, Path2D>([
      ["svc", new Path2D(ICON_SVG_PATHS.svc)],
      ["door", new Path2D(ICON_SVG_PATHS.door)],
      ["res", new Path2D(ICON_SVG_PATHS.res)],
      ["obj", new Path2D(ICON_SVG_PATHS.obj)],
      ["wire", new Path2D(ICON_SVG_PATHS.wire)],
      ["secret", new Path2D(ICON_SVG_PATHS.secret)],
      ["flag", new Path2D(ICON_SVG_PATHS.flag)],
      ["config", new Path2D(ICON_SVG_PATHS.config)],
      ["fold", new Path2D(ICON_SVG_PATHS.fold)],
    ]);
  }
  return iconCache.get(key) ?? null;
}

export function dashArrayOf(type: EdgeType, via: string | undefined, provenance: string | undefined, cut: boolean): readonly number[] {
  if (cut) return [3, 4];
  if (via === "https") return [7, 4];
  if (via === "queue" || via === "queue:push" || via === "queue:pull") return [1.5, 4];
  if (via === "ws" || via === "cron") return [4, 3];
  if (type === "reads") return [3, 3];
  if (provenance !== undefined && provenance === "derived") return [2, 4];
  return [];
}

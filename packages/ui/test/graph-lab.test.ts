import { describe, expect, test } from "bun:test";
import {
  answer,
  BAND_PAD_X,
  boundaryNodeCount,
  buildSpatialIndex,
  CARD_HALO_OUTSET,
  columnBandRect,
  columnHeadingBox,
  CONTEXT_TRAY_BOTTOM_INSET,
  FOCUS_BANNER_TOP_INSET,
  LAYER_CUE_TOP_INSET,
  STACKED_TOP_HUD_INSET,
  TOP_HUD_SIDE_BY_SIDE_MIN_W,
  estateStats,
  fitFullBounds,
  fitViewForBounds,
  floatingContextTrayInset,
  floatingFocusBannerInset,
  frameBandStepView,
  frameBoxesView,
  indexGraph,
  inspectorCloseRefitView,
  isLayerCueStacked,
  labGraphFromPragma,
  layoutScene,
  pillSize,
  planRadialLabels,
  radialHeadingHitsTopInset,
  ringHeadingBox,
  sceneOf,
  scopeToSource,
  shiftRadialViewClearOfTopInset,
  visibleBandWindow,
  walk,
  type BandWindow,
  type Box,
  type ColumnGuide,
  type LabGraph,
  type LabNode,
  type Point,
  type PragmaGraphJson,
  type RadialLabelInput,
  type RingGuide,
  type Route,
  type View,
  type ViewportRect,
} from "../src/graph-lab/index.ts";
import { bandHeadingTopScreenY, bandsTopClearanceInset, clearBandsHeadingTop, clearBandsTopInset, createCamera, startCameraGlide, stepCamera } from "../src/graph-lab/camera.ts";
import { frameFocusedTarget } from "../src/graph-lab/use-canvas-engine.ts";

function samplePragmaGraph(): PragmaGraphJson {
  return {
    schema_version: "2.0.0-alpha5",
    nodes: [
      { id: "srn:svc:edge-gateway", kind: "svc", name: "edge-gateway", owner: "platform", provenance: "authored" },
      { id: "srn:svc:auth-broker", kind: "svc", name: "auth-broker", owner: "identity", provenance: "authored" },
      { id: "srn:svc:ledger-api", kind: "svc", name: "ledger-api", owner: "finance", provenance: "authored" },
      { id: "srn:svc:audit-sink", kind: "svc", name: "audit-sink", owner: "security", provenance: "authored" },
      {
        id: "srn:door:edge-gateway/public",
        kind: "door",
        name: "edge-gateway/public",
        owner: "platform",
        exposure: "public",
        open: { because: "Public storefront entry point" },
        provenance: "authored",
      },
      {
        id: "srn:door:auth-broker/verify",
        kind: "door",
        name: "auth-broker/verify",
        owner: "identity",
        exposure: "binding",
        provenance: "authored",
      },
      {
        id: "srn:door:ledger-api/post",
        kind: "door",
        name: "ledger-api/post",
        owner: "finance",
        exposure: "binding",
        provenance: "authored",
      },
      {
        id: "srn:door:audit-sink/ingest",
        kind: "door",
        name: "audit-sink/ingest",
        owner: "security",
        exposure: "queue",
        provenance: "authored",
      },
      {
        id: "srn:secret:CLOUDFLARE_API_TOKEN",
        kind: "secret",
        name: "CLOUDFLARE_API_TOKEN",
        owner: "platform",
        provenance: "authored",
      },
      {
        id: "srn:res:ledger-db",
        kind: "res",
        name: "ledger-db",
        owner: "finance",
        provenance: "authored",
      },
    ],
    edges: [
      { id: "e-gw-auth", from: "srn:svc:edge-gateway", to: "srn:door:auth-broker/verify", type: "calls", via: "service-binding", provenance: "authored" },
      { id: "e-auth-ledger", from: "srn:door:auth-broker/verify", to: "srn:door:ledger-api/post", type: "calls", via: "https", provenance: "authored" },
      { id: "e-ledger-audit", from: "srn:door:ledger-api/post", to: "srn:svc:audit-sink", type: "calls", via: "queue", provenance: "authored" },
      { id: "e-gw-audit", from: "srn:svc:edge-gateway", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored" },
      { id: "e-gw-secret", from: "srn:svc:edge-gateway", to: "srn:secret:CLOUDFLARE_API_TOKEN", type: "reads", provenance: "authored" },
      { id: "e-ledger-db", from: "srn:svc:ledger-api", to: "srn:res:ledger-db", type: "reads", provenance: "authored" },
    ],
  };
}

function samplePointOnRoute(route: Route, t: number): Point {
  const u = 1 - t;
  if (route.curve === "quad" || !route.c2) {
    return {
      x: u * u * route.p0.x + 2 * u * t * route.c1.x + t * t * route.p1.x,
      y: u * u * route.p0.y + 2 * u * t * route.c1.y + t * t * route.p1.y,
    };
  }
  return {
    x: u * u * u * route.p0.x + 3 * u * u * t * route.c1.x + 3 * u * t * t * route.c2.x + t * t * t * route.p1.x,
    y: u * u * u * route.p0.y + 3 * u * u * t * route.c1.y + 3 * u * t * t * route.c2.y + t * t * t * route.p1.y,
  };
}

function pointInsideBox(p: Point, b: Box, inset = 1): boolean {
  return p.x > b.x - b.w / 2 + inset && p.x < b.x + b.w / 2 - inset && p.y > b.y - b.h / 2 + inset && p.y < b.y + b.h / 2 - inset;
}

function rectsOverlap(a: ViewportRect, b: ViewportRect): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function mkTestNode(id: string, kind: LabNode["kind"], name: string, owner = "platform"): LabNode {
  return {
    id,
    kind,
    name,
    owner,
    provenance: "authored",
    repos: [],
    envs: [],
    drift: null,
    driftCases: 0,
  };
}

function denseFiveLayerGraph(): LabGraph {
  const nodes: LabNode[] = [
    // Layer 0 — 14 nodes (doors, objects, wire, gates, configs).
    mkTestNode("srn:door:edge-gateway/public", "door", "edge-gateway/public", "edge-gateway"),
    mkTestNode("srn:door:webhook-ingest/billing", "door", "billing-hook", "webhook-ingest"),
    mkTestNode("srn:door:webhook-ingest/events", "door", "webhook-events", "webhook-ingest"),
    mkTestNode("srn:door:auth-broker/jwks", "door", "jwks", "auth-broker"),
    mkTestNode("srn:obj:session", "obj", "session", "auth-broker"),
    mkTestNode("srn:obj:order", "obj", "order", "checkout-api"),
    mkTestNode("srn:obj:invoice", "obj", "invoice", "ledger-worker"),
    mkTestNode("srn:wire:api-result@1", "wire", "api-result@1", "edge-gateway"),
    mkTestNode("srn:flag:checkout_v2", "flag", "checkout_v2", "checkout-api"),
    mkTestNode("srn:flag:strict_origin", "flag", "strict_origin", "edge-gateway"),
    mkTestNode("srn:flag:audit_stream", "flag", "audit_stream", "audit-sink"),
    mkTestNode("srn:config:rate_limit_per_minute", "config", "rate_limit_per_minute", "edge-gateway"),
    mkTestNode("srn:config:session_ttl_days", "config", "session_ttl_days", "auth-broker"),
    mkTestNode("srn:config:trial_days", "config", "trial_days", "checkout-api"),
    // Layer 1 — 2 edge services.
    mkTestNode("srn:svc:edge-gateway", "svc", "edge-gateway"),
    mkTestNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"),
    // Layer 2 — 3 broker/secret/queue nodes.
    mkTestNode("srn:svc:auth-broker", "svc", "auth-broker", "identity"),
    mkTestNode("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY"),
    mkTestNode("srn:res:queue/events", "res", "queue/events"),
    // Layer 3 — 6 commerce/audit/secret/config nodes (after topological layering).
    mkTestNode("srn:svc:checkout-api", "svc", "checkout-api", "commerce"),
    mkTestNode("srn:svc:catalog-api", "svc", "catalog-api", "commerce"),
    mkTestNode("srn:door:checkout-api/orders", "door", "checkout-api/orders", "checkout-api"),
    mkTestNode("srn:config:APP_ORIGIN", "config", "APP_ORIGIN", "commerce"),
    // Layer 4 — settlement, audit, stores & signing secrets.
    mkTestNode("srn:svc:ledger-worker", "svc", "ledger-worker", "finance"),
    mkTestNode("srn:svc:audit-sink", "svc", "audit-sink", "security"),
    mkTestNode("srn:door:audit-sink/ingest", "door", "audit-sink/ingest", "audit-sink"),
    mkTestNode("srn:res:ledger-postgres", "res", "ledger-postgres", "finance"),
    mkTestNode("srn:secret:JWT_SIGNING_PRIVATE_KEY", "secret", "JWT_SIGNING_PRIVATE_KEY", "identity"),
    mkTestNode("srn:secret:LEDGER_SIGNING_KEY", "secret", "LEDGER_SIGNING_KEY", "finance"),
    mkTestNode("srn:config:SETTLEMENT_TTL", "config", "SETTLEMENT_TTL", "finance"),
  ];
  const edges = [
    { id: "e-pub-gw", from: "srn:door:edge-gateway/public", to: "srn:svc:edge-gateway", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-bill-ing", from: "srn:door:webhook-ingest/billing", to: "srn:svc:webhook-ingest", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-ev-ing", from: "srn:door:webhook-ingest/events", to: "srn:svc:webhook-ingest", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-jwks-auth", from: "srn:door:auth-broker/jwks", to: "srn:svc:auth-broker", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-gw-auth", from: "srn:svc:edge-gateway", to: "srn:svc:auth-broker", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-ing-auth", from: "srn:svc:webhook-ingest", to: "srn:svc:auth-broker", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-ing-hmac", from: "srn:svc:webhook-ingest", to: "srn:secret:WEBHOOK_HMAC_KEY", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-ing-queue", from: "srn:svc:webhook-ingest", to: "srn:res:queue/events", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-checkout", from: "srn:svc:auth-broker", to: "srn:svc:checkout-api", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-catalog", from: "srn:svc:auth-broker", to: "srn:svc:catalog-api", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-orders", from: "srn:svc:auth-broker", to: "srn:door:checkout-api/orders", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-origin", from: "srn:svc:auth-broker", to: "srn:config:APP_ORIGIN", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-checkout-ledger", from: "srn:svc:checkout-api", to: "srn:svc:ledger-worker", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-checkout-audit", from: "srn:svc:checkout-api", to: "srn:door:audit-sink/ingest", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-catalog-audit", from: "srn:svc:catalog-api", to: "srn:door:audit-sink/ingest", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-checkout-db", from: "srn:svc:checkout-api", to: "srn:res:ledger-postgres", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-catalog-key", from: "srn:svc:catalog-api", to: "srn:secret:LEDGER_SIGNING_KEY", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-catalog-ttl", from: "srn:svc:catalog-api", to: "srn:config:SETTLEMENT_TTL", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-pub-checkout", from: "srn:door:edge-gateway/public", to: "srn:svc:checkout-api", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-audit", from: "srn:svc:auth-broker", to: "srn:svc:audit-sink", type: "calls" as const, provenance: "authored" as const, drift: null },
    { id: "e-auth-jwt", from: "srn:svc:auth-broker", to: "srn:secret:JWT_SIGNING_PRIVATE_KEY", type: "reads" as const, provenance: "authored" as const, drift: null },
    { id: "e-gw-audit", from: "srn:svc:edge-gateway", to: "srn:door:audit-sink/ingest", type: "calls" as const, provenance: "authored" as const, drift: null },
  ];
  return {
    generatedAt: "2026-12-31T00:00:00Z",
    nodes,
    edges,
    transitions: [],
    anchorObservations: [],
    serviceEnvs: {},
    drift: [],
    unplacedDrift: 0,
    sources: [],
  };
}

function assertAllBandsStrictlyEnclosed(layout: ReturnType<typeof layoutScene>): void {
  const columns = layout.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
  expect(columns.length).toBeGreaterThanOrEqual(2);
  const rects = columns.map(columnBandRect);
  for (let i = 1; i < rects.length; i++) {
    expect(rects[i]!.x).toBeGreaterThan(rects[i - 1]!.x + rects[i - 1]!.w);
  }
  for (const [, box] of layout.boxes) {
    const matches = rects.filter(
      (r) =>
        box.x - box.w / 2 >= r.x + BAND_PAD_X - 0.01 &&
        box.x + box.w / 2 <= r.x + r.w - BAND_PAD_X + 0.01 &&
        box.y - box.h / 2 >= r.y + CARD_HALO_OUTSET + 1 &&
        box.y + box.h / 2 <= r.y + r.h - (CARD_HALO_OUTSET + 1),
    );
    expect(matches.length).toBe(1);
  }
}

function ringHeadingTopScreenY(view: { readonly x: number; readonly y: number; readonly k: number }, ring: RingGuide): number {
  const fontPx = view.k < 0.3 ? Math.min(8.5 / Math.max(view.k, 0.2), 34) : Math.max(9.5, Math.min(10 / view.k, 22));
  return view.y - ring.r * view.k - (fontPx * view.k) / 2;
}

describe("graph-lab", () => {
  // admits: unit: Pragma JSON exports express calls as svc -> door; without adapter + transitive projection, services-only seam maps would be empty.
  test("labGraphFromPragma converts Pragma JSON and projects transitive svc -> door -> svc calls", () => {
    const graph = labGraphFromPragma(samplePragmaGraph());
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc"]),
      types: new Set(["calls", "reads"]),
    });
    expect(reach).not.toBeNull();
    expect(reach?.depth.size).toBe(4);
    const pairs = new Set((reach?.edges ?? []).map((e) => `${e.from}->${e.to}`));
    expect(pairs.has("srn:svc:edge-gateway->srn:svc:auth-broker")).toBe(true);
    expect(pairs.has("srn:svc:auth-broker->srn:svc:ledger-api")).toBe(true);
    expect(pairs.has("srn:svc:ledger-api->srn:svc:audit-sink")).toBe(true);
    expect(pairs.has("srn:svc:edge-gateway->srn:svc:audit-sink")).toBe(true);
    // Underlying edge IDs are preserved so clicking a projected seam resolves in idx.edges.
    for (const e of reach?.edges ?? []) expect(idx.edges.has(e.id)).toBe(true);
    // Rooted walks also traverse door-mediated calls when doors are hidden.
    const rooted = walk(idx, {
      root: "srn:svc:edge-gateway",
      dir: "out",
      depth: 3,
      kinds: new Set(["svc"]),
      types: new Set(["calls"]),
    });
    expect(rooted?.depth.get("srn:svc:ledger-api")).toBe(2);
    expect(rooted?.depth.get("srn:svc:audit-sink")).toBe(1);
  });

  // admits: unit: multi-subcolumn bands previously measured band width from single-subcolumn width, letting wrapped cards spill outside their layer guide.
  test("bands layout encloses every node box strictly inside its layer band guide", () => {
    const nodes = Array.from({ length: 16 }, (_, i) => ({
      id: `srn:svc:worker-${String(i).padStart(2, "0")}`,
      kind: "svc" as const,
      name: i === 3 ? "CLOUDFLARE_EDGE_ROUTER_PRIMARY" : `worker-${String(i).padStart(2, "0")}`,
      owner: "platform",
      provenance: "authored" as const,
      repos: ["platform"],
      envs: [],
      drift: null,
      driftCases: 0,
    }));
    const edges = nodes.slice(1, 12).map((n, i) => ({
      id: `e-${i}`,
      from: nodes[0]!.id,
      to: n.id,
      type: "calls" as const,
      provenance: "authored" as const,
      drift: null,
    }));
    const graph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes,
      edges,
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    };
    const idx = indexGraph(graph);
    const reach = walk(idx, { root: null, dir: "out", depth: 0, kinds: new Set(["svc"]), types: new Set(["calls"]) })!;
    const scene = sceneOf(idx, reach, false, new Set());
    const layout = layoutScene(scene, "bands");

    const columns = layout.guides.filter((g) => g.kind === "column");
    expect(columns.length).toBeGreaterThanOrEqual(2);

    for (const [, box] of layout.boxes) {
      const container = columns.find(
        (g) =>
          box.x - box.w / 2 >= g.x - g.width / 2 - 0.5 &&
          box.x + box.w / 2 <= g.x + g.width / 2 + 0.5 &&
          box.y - box.h / 2 >= g.top - 0.5 &&
          box.y + box.h / 2 <= g.bottom + 0.5,
      );
      expect(container).toBeDefined();
    }
  });

  // admits: unit: skip-layer bezier curves that stay near y-midline slice directly through intermediate-layer node boxes.
  test("skip-layer edges route around unrelated intermediate-layer nodes", () => {
    const graph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes: [
        { id: "a", kind: "svc", name: "ingress-api", owner: "core", provenance: "authored", repos: [], envs: [], drift: null, driftCases: 0 },
        { id: "b", kind: "svc", name: "middle-worker", owner: "core", provenance: "authored", repos: [], envs: [], drift: null, driftCases: 0 },
        { id: "c", kind: "svc", name: "storage-sink", owner: "core", provenance: "authored", repos: [], envs: [], drift: null, driftCases: 0 },
      ],
      edges: [
        { id: "ab", from: "a", to: "b", type: "calls", provenance: "authored", drift: null },
        { id: "bc", from: "b", to: "c", type: "calls", provenance: "authored", drift: null },
        { id: "ac", from: "a", to: "c", type: "calls", provenance: "authored", drift: null },
      ],
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    };
    const idx = indexGraph(graph);
    const reach = walk(idx, { root: null, dir: "out", depth: 0, kinds: new Set(["svc"]), types: new Set(["calls"]) })!;
    const scene = sceneOf(idx, reach, false, new Set());
    const layout = layoutScene(scene, "bands");

    const skipRoute = layout.routes.get("ac");
    const middleBox = layout.boxes.get("b");
    expect(skipRoute).toBeDefined();
    expect(middleBox).toBeDefined();

    for (let i = 1; i < 40; i++) {
      const p = samplePointOnRoute(skipRoute!, i / 40);
      expect(pointInsideBox(p, middleBox!)).toBe(false);
    }
  });

  // admits: unit: monospace uppercase secret names are wider per character than lowercase names and overflowed fixed-coefficient boxes.
  test("pillSize allocates wider boxes for uppercase secret identifiers than equal-length lowercase names", () => {
    const upper = pillSize({
      id: "srn:secret:A",
      kind: "secret",
      name: "CLOUDFLARE_API_TOKEN",
      depth: 1,
      side: 1,
      parent: null,
      fold: false,
      members: ["srn:secret:A"],
      secrets: 1,
      drift: null,
    });
    const lower = pillSize({
      id: "srn:svc:a",
      kind: "svc",
      name: "cloudflare-api-token",
      depth: 1,
      side: 1,
      parent: null,
      fold: false,
      members: ["srn:svc:a"],
      secrets: 0,
      drift: null,
    });
    expect(upper.w).toBeGreaterThan(lower.w);
  });

  // admits: unit: centering wide bands at a minimum readable zoom on a 374px phone pushed Layer 0 off-screen (x < 0); desktop/laptop must fit both edges.
  test("fitViewForBounds anchors Layer 0 inside a 374px mobile viewport with zero left clip and fits full estate at 1024px", () => {
    const bounds = { minX: -520, maxX: 520, minY: -220, maxY: 220 };
    const phone = fitViewForBounds(bounds, 374, 620, "bands");
    const phoneLeft = phone.x + bounds.minX * phone.k;
    expect(phoneLeft).toBeGreaterThanOrEqual(12);
    expect(phone.k).toBeGreaterThanOrEqual(0.55);

    const laptop = fitViewForBounds(bounds, 1024, 680, "bands");
    expect(laptop.x + bounds.minX * laptop.k).toBeGreaterThanOrEqual(0);
    expect(laptop.x + bounds.maxX * laptop.k).toBeLessThanOrEqual(1024);
  });

  // admits: unit: duplicating the count in both row.text and row.figure produced noisy doubled numerals in the Ask panel.
  test("relies Ask lens does not duplicate the figure count inside row text", () => {
    const graph = labGraphFromPragma(samplePragmaGraph());
    const idx = indexGraph(graph);
    const reach = walk(idx, { root: null, dir: "out", depth: 0, kinds: new Set(["svc"]), types: new Set(["calls"]) })!;
    const scene = sceneOf(idx, reach, false, new Set());
    const sections = answer("relies", { idx, scene, target: null });
    const rows = sections.flatMap((s) => s.rows);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      if (row.figure !== undefined) {
        expect(row.text.endsWith(row.figure)).toBe(false);
        expect(row.text.startsWith(`${row.figure} `)).toBe(false);
      }
    }
  });

  // admits: algorithmic: cubic bypass curves whose raw control point sits near bandTop sag into the LAYER heading band and strike through the heading text.
  test("bands skip-layer edges never intersect any column LAYER heading box", () => {
    const nodes = [
      ...Array.from({ length: 24 }, (_, i) => ({
        id: `l0-${i}`,
        kind: (i < 6 ? "door" : "config") as "door" | "config",
        name: i === 20 ? "rate_limit_per_minute" : `ingress-${i}`,
        owner: "core",
        provenance: "authored" as const,
        repos: [],
        envs: [],
        drift: null,
        driftCases: 0,
      })),
      { id: "s1a", kind: "svc" as const, name: "edge-web", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s1b", kind: "svc" as const, name: "edge-ingest", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s2", kind: "svc" as const, name: "core-gateway", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s3a", kind: "svc" as const, name: "core-accounts", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s3b", kind: "svc" as const, name: "core-gates", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s4a", kind: "svc" as const, name: "core-graph", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s4b", kind: "svc" as const, name: "core-events", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
    ];
    const edges = [
      { id: "e0", from: "l0-0", to: "s1a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e1", from: "l0-1", to: "s1b", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e2", from: "s1a", to: "s2", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e3", from: "s1b", to: "s2", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e4", from: "s2", to: "s3a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e5", from: "s2", to: "s3b", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e6", from: "s3a", to: "s4a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e7", from: "s3b", to: "s4b", type: "calls" as const, provenance: "authored" as const, drift: null },
      // Skip-layer arcs that trigger top/bottom bypass corridors across intermediate layers.
      { id: "skip-0-3", from: "l0-0", to: "s3a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "skip-0-4", from: "l0-2", to: "s4a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "skip-2-4", from: "s2", to: "s4a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "skip-1-4", from: "s1a", to: "s4b", type: "calls" as const, provenance: "authored" as const, drift: null },
    ];
    const graph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes,
      edges,
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    };
    const idx = indexGraph(graph);
    const reach = walk(idx, { root: null, dir: "out", depth: 0, kinds: new Set(["svc", "door", "config"]), types: new Set(["calls"]) })!;
    const scene = sceneOf(idx, reach, false, new Set());
    const layout = layoutScene(scene, "bands");
    const headingBoxes = layout.guides.filter((g): g is ColumnGuide => g.kind === "column").map(columnHeadingBox);
    expect(headingBoxes.length).toBe(5);

    for (const route of layout.routes.values()) {
      for (let i = 1; i < 40; i++) {
        const pt = samplePointOnRoute(route, i / 40);
        for (const hbox of headingBoxes) {
          expect(pointInsideBox(pt, hbox, 0)).toBe(false);
        }
      }
    }
  });

  // admits: algorithmic: opening framing across desktop, laptop, and phone viewports must keep zoom legible without slicing the next off-screen layer mid-band.
  test("fitViewForBounds with column guides frames whole readable columns and reports off-screen layers", () => {
    const nodes = [
      ...Array.from({ length: 18 }, (_, i) => ({
        id: `l0-${i}`,
        kind: (i < 6 ? "door" : "config") as "door" | "config",
        name: i === 15 ? "rate_limit_per_minute" : `item-${i}`,
        owner: "core",
        provenance: "authored" as const,
        repos: [],
        envs: [],
        drift: null,
        driftCases: 0,
      })),
      { id: "s1a", kind: "svc" as const, name: "service-web", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s1b", kind: "svc" as const, name: "service-ingest-hook", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s2", kind: "svc" as const, name: "service-gateway", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "k2", kind: "secret" as const, name: "WEBHOOK_SIGNING_SECRET", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s3a", kind: "svc" as const, name: "service-accounts", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      { id: "s3b", kind: "svc" as const, name: "service-gates", owner: "core", provenance: "authored" as const, repos: [], envs: [], drift: null, driftCases: 0 },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `l4-${i}`,
        kind: (i < 2 ? "svc" : "secret") as "svc" | "secret",
        name: i === 3 ? "SESSION_SIGNING_KEY" : `leaf-${i}`,
        owner: "core",
        provenance: "authored" as const,
        repos: [],
        envs: [],
        drift: null,
        driftCases: 0,
      })),
    ];
    const edges = [
      { id: "e1", from: "l0-0", to: "s1a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e2", from: "l0-1", to: "s1b", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e3", from: "s1a", to: "s2", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e4", from: "s1b", to: "k2", type: "reads" as const, provenance: "authored" as const, drift: null },
      { id: "e5", from: "s2", to: "s3a", type: "calls" as const, provenance: "authored" as const, drift: null },
      { id: "e6", from: "s2", to: "s3b", type: "calls" as const, provenance: "authored" as const, drift: null },
      ...Array.from({ length: 7 }, (_, i) => ({
        id: `e4-${i}`,
        from: i % 2 === 0 ? "s3a" : "s3b",
        to: `l4-${i}`,
        type: "calls" as const,
        provenance: "authored" as const,
        drift: null,
      })),
    ];
    const graph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes,
      edges,
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    };
    const idx = indexGraph(graph);
    const reach = walk(idx, { root: null, dir: "out", depth: 0, kinds: new Set(["svc", "door", "secret", "config"]), types: new Set(["calls", "reads"]) })!;
    const scene = sceneOf(idx, reach, false, new Set());
    const layout = layoutScene(scene, "bands");
    const cols = layout.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);

    for (const [w, h, minK] of [
      [880, 790, 0.72],
      [464, 640, 0.6],
      [390, 610, 0.6],
      [375, 580, 0.6],
    ] as const) {
      const view = fitViewForBounds(layout.bounds, w, h, "bands", 28, 0, layout.guides);
      expect(view.k).toBeGreaterThanOrEqual(minK);
      const win = visibleBandWindow(view, w, layout.guides)!;
      expect(win.firstVisible).toBe(0);
      expect(win.lastVisible).toBeGreaterThanOrEqual(1);
      // Framed Layer 0 and Layer 1 sit completely inside the viewport.
      const col0Left = view.x + (cols[0]!.x - cols[0]!.width / 2) * view.k;
      const lastFramedRight = view.x + (cols[win.lastVisible]!.x + cols[win.lastVisible]!.width / 2) * view.k;
      expect(col0Left).toBeGreaterThanOrEqual(12);
      expect(lastFramedRight).toBeLessThanOrEqual(w - 12);
      // The first off-screen column (if any) starts strictly past the right edge instead of being sliced in half.
      if (win.offRight > 0) {
        const nextCol = cols[win.lastVisible + 1]!;
        const nextLeft = view.x + (nextCol.x - nextCol.width / 2) * view.k;
        expect(nextLeft).toBeGreaterThanOrEqual(w);
        const stepped = frameBandStepView(layout.bounds, w, h, layout.guides, win, 1)!;
        const steppedWin = visibleBandWindow(stepped, w, layout.guides)!;
        expect(steppedWin.firstVisible).toBeGreaterThan(win.firstVisible);
        const steppedFirst = cols[steppedWin.firstVisible]!;
        const steppedLast = cols[steppedWin.lastVisible]!;
        expect(stepped.x + (steppedFirst.x - steppedFirst.width / 2) * stepped.k).toBeGreaterThanOrEqual(12);
        expect(stepped.x + (steppedLast.x + steppedLast.width / 2) * stepped.k).toBeLessThanOrEqual(w - 12);
      }
    }

    // Explicit full-bounds fit brings every band into view so the off-screen cue clears.
    const full = fitFullBounds(layout.bounds, 880, 790);
    const fullWin = visibleBandWindow(full, 880, layout.guides)!;
    expect(fullWin.offLeft).toBe(0);
    expect(fullWin.offRight).toBe(0);
  });

  // admits: algorithmic: set-partition conservation ensures header totals equal estate counts plus boundary nodes in All and single-estate scopes.
  test("boundaryNodeCount reconciles total graph nodes with per-estate stats in All and single-estate scopes", () => {
    const graph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes: [
        { id: "a1", kind: "svc", name: "a1", owner: "a", provenance: "authored", repos: ["a"], envs: [], drift: null, driftCases: 0, source: "alpha" },
        { id: "a2", kind: "door", name: "a2", owner: "a", provenance: "authored", repos: ["a"], envs: [], drift: null, driftCases: 0, source: "alpha" },
        { id: "b1", kind: "svc", name: "b1", owner: "b", provenance: "authored", repos: ["b"], envs: [], drift: null, driftCases: 0, source: "beta" },
        { id: "b2", kind: "svc", name: "b2", owner: "b", provenance: "authored", repos: ["b"], envs: [], drift: null, driftCases: 0, source: "beta" },
        { id: "b3", kind: "secret", name: "S", owner: "b", provenance: "authored", repos: ["b"], envs: [], drift: null, driftCases: 0, source: "beta" },
        { id: "x1", kind: "flag", name: "shared_flag", owner: "shared", provenance: "authored", repos: [], envs: [], drift: null, driftCases: 0 },
        { id: "x2", kind: "config", name: "shared_cfg", owner: "shared", provenance: "authored", repos: [], envs: [], drift: null, driftCases: 0 },
      ],
      edges: [
        { id: "e-ab", from: "a1", to: "b1", type: "calls", provenance: "authored", drift: null, source: "alpha" },
        { id: "e-ax", from: "a1", to: "x1", type: "reads", provenance: "authored", drift: null, source: "alpha" },
      ],
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [
        { source: "alpha", appliedAt: "2026-12-21T00:00:00Z", nodeCount: 2 },
        { source: "beta", appliedAt: "2026-12-21T00:00:00Z", nodeCount: 3 },
      ],
    };
    const stats = estateStats(graph);
    const allBoundary = boundaryNodeCount(graph, null);
    expect(allBoundary).toBe(2);
    expect(stats.reduce((sum, s) => sum + s.nodes, 0) + allBoundary).toBe(graph.nodes.length);

    const alphaScoped = scopeToSource(graph, "alpha");
    const alphaBoundary = boundaryNodeCount(alphaScoped, "alpha");
    expect(alphaBoundary).toBe(2); // b1 + x1 across the boundary
    expect((stats.find((s) => s.source === "alpha")?.nodes ?? 0) + alphaBoundary).toBe(alphaScoped.nodes.length);

    // Filtered scene subsets count only boundary nodes actually present in the scene.
    expect(boundaryNodeCount(graph, null, new Set(["a1", "b1"]))).toBe(0);
    expect(boundaryNodeCount(graph, null, new Set(["a1", "x1"]))).toBe(1);

    // Single-source graphs never report boundary nodes.
    const singleSource: LabGraph = { ...graph, sources: [graph.sources[0]!] };
    expect(boundaryNodeCount(singleSource, null)).toBe(0);
  });

  // admits: algorithmic: fixed 120px inner radius previously squeezed 14 Layer-0 nodes into tight 22px screen spacing; numeric ring-radius and chord-distance bounds cannot be held by types or lint.
  test("radial layout allocates proportional inner-ring breathing room for 10+ node Layer 0 on 5-layer graphs", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "radial");
    const rings = layout.guides.filter((g): g is RingGuide => g.kind === "ring");
    expect(rings.length).toBe(5);
    expect(rings[0]!.r).toBeGreaterThanOrEqual(220);

    for (let i = 1; i < rings.length; i++) {
      expect(rings[i]!.r - rings[i - 1]!.r).toBeGreaterThanOrEqual(100);
    }

    // Phone viewport fits all concentric rings inside the 375px width instead of cropping Layers 1-4.
    const outerR = rings.at(-1)!.r;
    const phoneView = fitViewForBounds(layout.bounds, 375, 560, "radial", 28, 0, layout.guides);
    expect(phoneView.x - outerR * phoneView.k).toBeGreaterThanOrEqual(0);
    expect(phoneView.x + outerR * phoneView.k).toBeLessThanOrEqual(375);

    // Adjacent Layer 0 dots stay cleanly separated along the inner ring.
    const l0Points = [...scene.nodes.values()]
      .filter((n) => n.depth === 0)
      .map((n) => layout.boxes.get(n.id)!)
      .toSorted((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
    expect(l0Points.length).toBe(14);
    for (let i = 0; i < l0Points.length; i++) {
      for (let j = i + 1; j < l0Points.length; j++) {
        const dist = Math.hypot(l0Points[i]!.x - l0Points[j]!.x, l0Points[i]!.y - l0Points[j]!.y);
        expect(dist).toBeGreaterThanOrEqual(80);
      }
    }
  });

  // admits: algorithmic: 12 o'clock ring headings previously overlapped Layer 0/1/2 dots and crossing Bezier curves; sampled curve-vs-AABB disjointness requires geometric runtime evaluation.
  test("radial ring headings never overlap node dots or edge routes on a 30+ node 5-layer graph", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "radial");
    const headingBoxes = layout.guides.filter((g): g is RingGuide => g.kind === "ring").map(ringHeadingBox);
    expect(headingBoxes.length).toBe(5);

    for (const [, box] of layout.boxes) {
      const dotRect: ViewportRect = { minX: box.x - box.w / 2, minY: box.y - box.h / 2, maxX: box.x + box.w / 2, maxY: box.y + box.h / 2 };
      for (const hbox of headingBoxes) {
        const headRect: ViewportRect = { minX: hbox.x - hbox.w / 2, minY: hbox.y - hbox.h / 2, maxX: hbox.x + hbox.w / 2, maxY: hbox.y + hbox.h / 2 };
        expect(rectsOverlap(dotRect, headRect)).toBe(false);
      }
    }

    for (const route of layout.routes.values()) {
      for (let i = 1; i < 40; i++) {
        const pt = samplePointOnRoute(route, i / 40);
        for (const hbox of headingBoxes) {
          expect(pointInsideBox(pt, hbox, 0)).toBe(false);
        }
      }
    }
  });

  // admits: algorithmic: rooted angle partitioning previously spanned full 2pi and placed Hop 1 nodes inside the HOP 1 heading box; angular corridor and route clearance are geometric arithmetic.
  test("rooted radial walk keeps hop ring headings clear of node dots and edge routes", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: "srn:svc:auth-broker",
      dir: "both",
      depth: 3,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "radial");
    const headingBoxes = layout.guides.filter((g): g is RingGuide => g.kind === "ring").map(ringHeadingBox);
    expect(headingBoxes.length).toBeGreaterThanOrEqual(2);

    for (const [, box] of layout.boxes) {
      const dotRect: ViewportRect = { minX: box.x - box.w / 2, minY: box.y - box.h / 2, maxX: box.x + box.w / 2, maxY: box.y + box.h / 2 };
      for (const hbox of headingBoxes) {
        const headRect: ViewportRect = { minX: hbox.x - hbox.w / 2, minY: hbox.y - hbox.h / 2, maxX: hbox.x + hbox.w / 2, maxY: hbox.y + hbox.h / 2 };
        expect(rectsOverlap(dotRect, headRect)).toBe(false);
      }
    }

    for (const route of layout.routes.values()) {
      for (let i = 1; i < 40; i++) {
        const pt = samplePointOnRoute(route, i / 40);
        for (const hbox of headingBoxes) {
          expect(pointInsideBox(pt, hbox, 0)).toBe(false);
        }
      }
    }
  });

  // admits: algorithmic: single-slot label placement previously dropped half of Layer 0 and painted over neighboring dots and headings; 2D multi-candidate collision avoidance requires runtime geometry verification.
  test("planRadialLabels places inner-ring labels without label, dot, or ring-heading collisions", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "radial");
    const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
    const headingRects: ViewportRect[] = layout.guides
      .filter((g): g is RingGuide => g.kind === "ring")
      .map((g) => {
        const hb = ringHeadingBox(g);
        return { minX: hb.x - hb.w / 2, minY: hb.y - hb.h / 2, maxX: hb.x + hb.w / 2, maxY: hb.y + hb.h / 2 };
      });
    const edgeSamples = scene.edges
      .map((e) => {
        const route = layout.routes.get(e.id);
        const aabb = spatial.edgeAabbs.get(e.id);
        return route && aabb ? { route, aabb } : null;
      })
      .filter((x): x is { route: Route; aabb: ViewportRect } => x !== null);
    const inputs: RadialLabelInput[] = [...scene.nodes.values()].map((n) => {
      const box = layout.boxes.get(n.id)!;
      const service = n.kind === "svc";
      const fontPx = service ? 11.5 : 10;
      const bw = Math.ceil(Math.min(148, n.name.length * fontPx * 0.58)) + 12;
      return {
        id: n.id,
        kind: n.kind,
        depth: n.depth,
        text: n.name,
        pos: box,
        box,
        bw,
        bh: service ? 18 : 15,
        isPriority: false,
        isLit: false,
      };
    });

    for (const [vw, vh] of [
      [920, 740],
      [704, 620],
    ] as const) {
      const view = fitViewForBounds(layout.bounds, vw, vh, "radial", 28);
      const visibleRect: ViewportRect = {
        minX: (-view.x + 8) / view.k,
        minY: (-view.y + 8) / view.k,
        maxX: (vw - view.x - 8) / view.k,
        maxY: (vh - view.y - 8) / view.k,
      };
      const planned = planRadialLabels(inputs, layout, view.k, { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }, edgeSamples, null, visibleRect);

      const l0Shown = planned.filter((p) => scene.nodes.get(p.id)?.depth === 0).length;
      expect(l0Shown).toBeGreaterThanOrEqual(13);
      expect(planned.length).toBeGreaterThanOrEqual(28);

      for (let i = 0; i < planned.length; i++) {
        const a = planned[i]!;
        for (let j = i + 1; j < planned.length; j++) {
          expect(rectsOverlap(a.rect, planned[j]!.rect)).toBe(false);
        }
        for (const hr of headingRects) {
          expect(rectsOverlap(a.rect, hr)).toBe(false);
        }
        for (const [, box] of layout.boxes) {
          const r = Math.max(box.w / 2, 4.5 / Math.max(view.k, 0.4));
          const dotRect: ViewportRect = { minX: box.x - r, minY: box.y - r, maxX: box.x + r, maxY: box.y + r };
          expect(rectsOverlap(a.rect, dotRect)).toBe(false);
        }
      }
    }

    // On a 375px phone viewport at fitted radial zoom, all 7 primary service landmarks stay labeled inside the screen.
    const phoneView = fitViewForBounds(layout.bounds, 375, 560, "radial", 28, 0, layout.guides);
    const phoneVisible: ViewportRect = {
      minX: (-phoneView.x + 8) / phoneView.k,
      minY: (-phoneView.y + 8) / phoneView.k,
      maxX: (375 - phoneView.x - 8) / phoneView.k,
      maxY: (560 - phoneView.y - 8) / phoneView.k,
    };
    const phoneInputs: RadialLabelInput[] = inputs.map((item) => {
      const service = item.kind === "svc";
      const fontPx = service ? 10.5 : 9.5;
      const bw = Math.ceil(Math.min(148, item.text.length * fontPx * 0.58)) + 10;
      return { ...item, bw, bh: service ? 16 : 14 };
    });
    const phonePlanned = planRadialLabels(phoneInputs, layout, phoneView.k, { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }, edgeSamples, null, phoneVisible);
    const phoneSvcs = phonePlanned.filter((p) => scene.nodes.get(p.id)?.kind === "svc");
    expect(phoneSvcs.length).toBe(7);
    for (const p of phonePlanned) {
      expect(p.rect.minX).toBeGreaterThanOrEqual(phoneVisible.minX - 1);
      expect(p.rect.maxX).toBeLessThanOrEqual(phoneVisible.maxX + 1);
    }

    // Confirm web layout (seeded from radial) continues to converge with zero overlapping pills.
    const webLayout = layoutScene(scene, "web");
    const webBoxes = [...webLayout.boxes.values()];
    expect(webBoxes.length).toBe(30);
    for (let i = 0; i < webBoxes.length; i++) {
      for (let j = i + 1; j < webBoxes.length; j++) {
        const a = webBoxes[i]!;
        const b = webBoxes[j]!;
        expect(Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2).toBe(false);
      }
    }
  });

  // admits: algorithmic: camera target geometry, Layer 0 left-edge clearance, column-window offLeft=0, and smooth glide interpolation across 1024/1280/1600px desktop viewports cannot be held by types or lint.
  test("inspectorCloseRefitView restores full-width desktop Bands framing from inspector-clipped views across lg, xl, and 2xl breakpoints", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "bands");
    const cols = layout.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);

    // Reproduce the inspector-open focus framing for audit-sink/ingest callers inside the floating 372px inset.
    const focusIds = [
      "srn:door:audit-sink/ingest",
      "srn:svc:edge-gateway",
      "srn:svc:checkout-api",
      "srn:svc:catalog-api",
      "srn:svc:auth-broker",
    ];
    const focusBoxes = focusIds.map((id) => layout.boxes.get(id)).filter((b): b is Box => b !== undefined);
    const clippedOpen = frameBoxesView(focusBoxes, 960, 726, 1.25, 372)!;
    expect(clippedOpen.k).toBeLessThan(0.6);
    expect(clippedOpen.x + (cols[0]!.x - cols[0]!.width / 2) * clippedOpen.k).toBeLessThan(0);

    for (const [viewportWidth, canvasWidth, canvasHeight, expectAllVisible] of [
      [1024, 704, 629, false],
      [1280, 960, 726, false],
      [1600, 1280, 786, true],
    ] as const) {
      const target = inspectorCloseRefitView({
        wasInspectorOpen: true,
        inspectorOpen: false,
        viewportWidth,
        canvasWidth,
        canvasHeight,
        layout,
      });
      expect(target).not.toBeNull();
      const expected = fitViewForBounds(layout.bounds, canvasWidth, canvasHeight, "bands", 28, 0, layout.guides);
      expect(target).toEqual(expected);
      expect(target!.k).toBeGreaterThanOrEqual(0.72);

      const win = visibleBandWindow(target!, canvasWidth, layout.guides, 0)!;
      expect(win.firstVisible).toBe(0);
      expect(win.offLeft).toBe(0);
      if (expectAllVisible) expect(win.offRight).toBe(0);

      const col0Left = target!.x + (cols[0]!.x - cols[0]!.width / 2) * target!.k;
      const lastFramedRight = target!.x + (cols[win.lastVisible]!.x + cols[win.lastVisible]!.width / 2) * target!.k;
      expect(col0Left).toBeGreaterThanOrEqual(12);
      expect(lastFramedRight).toBeLessThanOrEqual(canvasWidth - 12);
    }

    // Smooth ease-out glide transitions cleanly from clipped view to full-width target; reduced motion snaps immediately.
    const desktopTarget = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1280,
      canvasWidth: 960,
      canvasHeight: 726,
      layout,
    })!;
    const camMotion = createCamera();
    camMotion.view = { ...clippedOpen };
    startCameraGlide(camMotion, desktopTarget, 1000, false, 280);
    expect(camMotion.anim).not.toBeNull();
    expect(stepCamera(camMotion, 1140, 16.67)).toBe(true);
    expect(camMotion.view.k).toBeGreaterThan(clippedOpen.k);
    expect(camMotion.view.k).toBeLessThan(desktopTarget.k);
    expect(stepCamera(camMotion, 1300, 16.67)).toBe(false);
    expect(camMotion.view).toEqual(desktopTarget);

    const camReduced = createCamera();
    camReduced.view = { ...clippedOpen };
    startCameraGlide(camReduced, desktopTarget, 1000, true, 280);
    expect(camReduced.anim).toBeNull();
    expect(camReduced.view).toEqual(desktopTarget);

    // Closing via the close button while keeping a Layer 4 Ask row focused re-frames all focused nodes
    // across the reclaimed desktop width without pushing Layer 4 off-screen or peeking Layer 0 on the left.
    const focusedClose = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1280,
      canvasWidth: 960,
      canvasHeight: 726,
      layout,
      focusNodeIds: focusIds,
    })!;
    expect(focusedClose.k).toBeGreaterThanOrEqual(0.72);
    for (const box of focusBoxes) {
      expect(focusedClose.x + (box.x - box.w / 2) * focusedClose.k).toBeGreaterThanOrEqual(20);
      expect(focusedClose.x + (box.x + box.w / 2) * focusedClose.k).toBeLessThanOrEqual(940);
    }
    const col0RightAfterFocusedClose = focusedClose.x + (cols[0]!.x + cols[0]!.width / 2) * focusedClose.k;
    expect(col0RightAfterFocusedClose).toBeLessThanOrEqual(-1);

    // When all focused nodes already fit inside the default full-width Bands framing (e.g. 1600px 2xl), use full fit.
    const wideFocusedClose = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1600,
      canvasWidth: 1280,
      canvasHeight: 786,
      layout,
      focusNodeIds: focusIds,
    });
    expect(wideFocusedClose).toEqual(fitViewForBounds(layout.bounds, 1280, 786, "bands", 28, 0, layout.guides));
  });

  // admits: algorithmic: breakpoint threshold branching at 1023 vs 1024px, state-transition gating, and horizontal centering arithmetic across layout kinds cannot be held by types or lint.
  test("inspectorCloseRefitView ignores non-closing transitions and mobile/tablet overlays while re-centering sibling Rings and Web layouts on desktop close", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const bands = layoutScene(scene, "bands");

    // Non-closing inspector states never trigger a re-fit.
    expect(inspectorCloseRefitView({ wasInspectorOpen: false, inspectorOpen: false, viewportWidth: 1280, canvasWidth: 960, canvasHeight: 726, layout: bands })).toBeNull();
    expect(inspectorCloseRefitView({ wasInspectorOpen: false, inspectorOpen: true, viewportWidth: 1280, canvasWidth: 960, canvasHeight: 726, layout: bands })).toBeNull();
    expect(inspectorCloseRefitView({ wasInspectorOpen: true, inspectorOpen: true, viewportWidth: 1280, canvasWidth: 960, canvasHeight: 726, layout: bands })).toBeNull();

    // Non-desktop viewports (< 1024px) and zero-dimension canvases fail closed to null.
    for (const vw of [375, 768, 1023]) {
      expect(inspectorCloseRefitView({ wasInspectorOpen: true, inspectorOpen: false, viewportWidth: vw, canvasWidth: vw, canvasHeight: 640, layout: bands })).toBeNull();
    }
    expect(inspectorCloseRefitView({ wasInspectorOpen: true, inspectorOpen: false, viewportWidth: 1280, canvasWidth: 0, canvasHeight: 726, layout: bands })).toBeNull();
    expect(inspectorCloseRefitView({ wasInspectorOpen: true, inspectorOpen: false, viewportWidth: 1280, canvasWidth: 960, canvasHeight: 0, layout: bands })).toBeNull();

    // Sibling radial and web layouts also re-center cleanly across the reclaimed full desktop width.
    for (const kind of ["radial", "web"] as const) {
      const layout = layoutScene(scene, kind);
      const target = inspectorCloseRefitView({
        wasInspectorOpen: true,
        inspectorOpen: false,
        viewportWidth: 1280,
        canvasWidth: 960,
        canvasHeight: 726,
        layout,
      });
      expect(target).not.toBeNull();
      const midWorldX = (layout.bounds.minX + layout.bounds.maxX) / 2;
      const screenMidX = target!.x + midWorldX * target!.k;
      expect(Math.abs(screenMidX - 480)).toBeLessThan(0.5);
    }
  });

  // admits: algorithmic: multi-column horizontal padding arithmetic, uppercase-aware glyph-width summation, and camera projection screen-space margin checks across desktop/laptop/wide/phone cannot be held by TypeScript types or ast-grep.
  test("bands layout keeps every long node pill, halo, and shadow strictly inside its columnBandRect across desktop and phone viewports", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const layout = layoutScene(scene, "bands");
    const columns = layout.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
    expect(columns.length).toBe(5);
    expect(BAND_PAD_X).toBeGreaterThanOrEqual(24);

    // Interactive focus/hover/lost halo outer extent (CARD_HALO_OUTSET + max stroke half-width = 5)
    // and card shadowBlur (14) must sit strictly inside BAND_PAD_X with positive clearance.
    const haloExtent = CARD_HALO_OUTSET + 1;
    const shadowExtent = 14;
    expect(BAND_PAD_X).toBeGreaterThan(haloExtent);
    expect(BAND_PAD_X).toBeGreaterThan(shadowExtent);

    const longNames = new Set([
      "edge-gateway/public",
      "rate_limit_per_minute",
      "WEBHOOK_HMAC_KEY",
      "JWT_SIGNING_PRIVATE_KEY",
      "LEDGER_SIGNING_KEY",
    ]);
    let checkedLong = 0;

    for (const [id, box] of layout.boxes) {
      const node = scene.nodes.get(id)!;
      const col = columns[node.depth]!;
      const rect = columnBandRect(col);
      const padLeft = box.x - box.w / 2 - rect.x;
      const padRight = rect.x + rect.w - (box.x + box.w / 2);
      const padTop = box.y - box.h / 2 - rect.y;
      const padBottom = rect.y + rect.h - (box.y + box.h / 2);

      expect(padLeft).toBeGreaterThanOrEqual(BAND_PAD_X);
      expect(padRight).toBeGreaterThanOrEqual(BAND_PAD_X);
      expect(padLeft).toBeGreaterThan(shadowExtent);
      expect(padRight).toBeGreaterThan(shadowExtent);
      expect(padTop).toBeGreaterThanOrEqual(haloExtent);
      expect(padBottom).toBeGreaterThanOrEqual(haloExtent);
      if (longNames.has(node.name)) checkedLong += 1;
    }
    expect(checkedLong).toBe(longNames.size);

    // Adjacent column container rects never overlap and preserve clean horizontal separation.
    for (let i = 1; i < columns.length; i++) {
      const prev = columnBandRect(columns[i - 1]!);
      const cur = columnBandRect(columns[i]!);
      expect(cur.x - (prev.x + prev.w)).toBeGreaterThanOrEqual(60);
    }

    // Screen-space horizontal padding stays cleanly legible (>= 14px) on phone (both initial L0-1 and stepped L2-3),
    // laptop, desktop, and wide desktop while keeping opening zoom above readable floors.
    const phoneView = fitViewForBounds(layout.bounds, 375, 580, "bands", 28, 0, layout.guides);
    const phoneWin = visibleBandWindow(phoneView, 375, layout.guides)!;
    const phoneStep = frameBandStepView(layout.bounds, 375, 580, layout.guides, phoneWin, 1)!;
    const views = [
      { name: "phone-L0-1", view: phoneView, minK: 0.6 },
      { name: "phone-L2-3", view: phoneStep, minK: 0.6 },
      { name: "laptop", view: fitViewForBounds(layout.bounds, 704, 629, "bands", 28, 0, layout.guides), minK: 0.72 },
      { name: "desktop", view: fitViewForBounds(layout.bounds, 960, 726, "bands", 28, 0, layout.guides), minK: 0.72 },
      { name: "wide", view: fitViewForBounds(layout.bounds, 1280, 786, "bands", 28, 0, layout.guides), minK: 0.72 },
    ] as const;
    for (const { view, minK } of views) {
      expect(view.k).toBeGreaterThanOrEqual(minK);
      for (const [id, box] of layout.boxes) {
        const col = columns[scene.nodes.get(id)!.depth]!;
        const rect = columnBandRect(col);
        const screenPadL = (box.x - box.w / 2 - rect.x) * view.k;
        const screenPadR = (rect.x + rect.w - (box.x + box.w / 2)) * view.k;
        expect(screenPadL).toBeGreaterThanOrEqual(14);
        expect(screenPadR).toBeGreaterThanOrEqual(14);
      }
    }
  });

  // admits: algorithmic: subcolumn wrapping, bidirectional root negative/positive layer keys, fold badge padding, and adjacent column spacing arithmetic require runtime geometry verification.
  test("bands layout encloses multi-subcolumn, rooted bidirectional, folded secret, and extreme-length pills inside columnBandRect without adjacent column overlap", () => {
    // 1. Multi-subcolumn wrapped layer (> wrapAt = 20 nodes in Layer 1) with extreme uppercase/underscore/slash names.
    const wrappedNodes: LabNode[] = [
      mkTestNode("srn:svc:root", "svc", "CLOUDFLARE_EDGE_ROUTER_PRIMARY_GATEWAY_SERVICE_V2"),
      ...Array.from({ length: 26 }, (_, i) =>
        mkTestNode(
          `srn:secret:key-${i}`,
          i % 3 === 0 ? "secret" : i % 3 === 1 ? "config" : "door",
          i === 0
            ? "JWT_SIGNING_PRIVATE_KEY_ROTATION_ARCHIVE_2027"
            : i === 13
              ? "WEBHOOK_HMAC_KEY"
              : i === 25
                ? "edge-gateway/public/rate_limit_per_minute"
                : `node-${i}`,
        ),
      ),
    ];
    const wrappedEdges = wrappedNodes.slice(1).map((n, i) => ({
      id: `we-${i}`,
      from: "srn:svc:root",
      to: n.id,
      type: "reads" as const,
      provenance: "authored" as const,
      drift: null,
    }));
    const wrappedGraph: LabGraph = {
      generatedAt: "2026-12-31T00:00:00Z",
      nodes: wrappedNodes,
      edges: wrappedEdges,
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    };
    const wIdx = indexGraph(wrappedGraph);
    const wReach = walk(wIdx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "secret", "config", "door"]),
      types: new Set(["reads"]),
    })!;
    assertAllBandsStrictlyEnclosed(layoutScene(sceneOf(wIdx, wReach, false, new Set()), "bands"));

    // 2. Folded secret fan node (fold=true, secrets=4) alongside long service/secret names.
    const foldedScene = sceneOf(wIdx, wReach, true, new Set());
    expect([...foldedScene.nodes.values()].some((n) => n.fold && n.secrets >= 3)).toBe(true);
    assertAllBandsStrictlyEnclosed(layoutScene(foldedScene, "bands"));

    // 3. Rooted bidirectional walk (negative upstream columns, root column 0, positive downstream columns).
    const dense = denseFiveLayerGraph();
    const dIdx = indexGraph(dense);
    const rooted = walk(dIdx, {
      root: "srn:svc:auth-broker",
      dir: "both",
      depth: 3,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    assertAllBandsStrictlyEnclosed(layoutScene(sceneOf(dIdx, rooted, true, new Set()), "bands"));
  });

  // admits: algorithmic: ContextTray visibility thresholds (< 672px docked mobile footer, >= 672px floating @2xl card, 1536px 2xl docked inspector), screen-space vertical clearance projection against kNoCropRight, and zero-inset backward compatibility across Bands/Rings/Web cannot be held by types or lint.
  test("floatingContextTrayInset and camera framing reserve bottom clearance above ContextTray without overlapping LAYER 0 nodes or clipping off-screen columns", () => {
    // 1. Visibility contract matches ContextTray (all positive widths when inspector closed; >= 2xl viewport when inspector open).
    expect(floatingContextTrayInset(false, false, 704, 1024)).toBe(0);
    expect(floatingContextTrayInset(true, false, 0, 1024)).toBe(0);
    expect(floatingContextTrayInset(true, false, 375, 375)).toBe(CONTEXT_TRAY_BOTTOM_INSET);
    expect(floatingContextTrayInset(true, false, 671, 1024)).toBe(CONTEXT_TRAY_BOTTOM_INSET);
    expect(floatingContextTrayInset(true, false, 672, 1024)).toBe(CONTEXT_TRAY_BOTTOM_INSET);
    expect(floatingContextTrayInset(true, false, 704, 1024)).toBe(CONTEXT_TRAY_BOTTOM_INSET);
    expect(floatingContextTrayInset(true, true, 375, 375)).toBe(0);
    expect(floatingContextTrayInset(true, true, 1280, 1535)).toBe(0);
    expect(floatingContextTrayInset(true, true, 928, 1536)).toBe(CONTEXT_TRAY_BOTTOM_INSET);

    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const bands = layoutScene(scene, "bands");
    const cols = bands.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
    const colRect0 = columnBandRect(cols[0]!);
    const sessionBox = bands.boxes.get("srn:config:session_ttl_days")!;
    const trialBox = bands.boxes.get("srn:config:trial_days")!;

    // 2. Bands framing across phone (375x464 controls open, 375x504 controls hidden), narrow split (640x482),
    //    laptop 1024x768 (704x559, Ask closed 1024x559), short desktop 1280x720 (960x541), 1024x640 (704x431),
    //    desktop 1280x840 (960x661), and wide 1600x900 (1280x751).
    for (const [w, h, minK] of [
      [375, 464, 0.6],
      [375, 504, 0.6],
      [640, 482, 0.6],
      [704, 559, 0.72],
      [1024, 559, 0.72],
      [960, 541, 0.72],
      [704, 431, 0.55],
      [960, 661, 0.72],
      [1280, 751, 0.72],
    ] as const) {
      const hudTop = h - (w < 672 ? 48 : w >= 1024 ? 46 : 39);
      const view = fitViewForBounds(bands.bounds, w, h, "bands", 28, 0, bands.guides, CONTEXT_TRAY_BOTTOM_INSET);
      expect(view.k).toBeGreaterThanOrEqual(minK);

      // LAYER 0 column bottom and bottom-most pills clear bottom HUD (Key+/ZoomBar on mobile, ContextTray on desktop).
      const colBottomY = view.y + (colRect0.y + colRect0.h) * view.k;
      const sessionBottomY = view.y + (sessionBox.y + sessionBox.h / 2) * view.k;
      const trialBottomY = view.y + (trialBox.y + trialBox.h / 2) * view.k;
      const headingTopY = view.y + (cols[0]!.top - 34) * view.k;
      expect(headingTopY).toBeGreaterThanOrEqual(50);
      expect(colBottomY).toBeLessThanOrEqual(h - CONTEXT_TRAY_BOTTOM_INSET + 0.5);
      expect(hudTop - colBottomY).toBeGreaterThanOrEqual(15);
      expect(hudTop - sessionBottomY).toBeGreaterThanOrEqual(30);
      expect(hudTop - trialBottomY).toBeGreaterThanOrEqual(30);

      // Off-screen right band (if any) starts strictly past the canvas edge (zero mid-column cropping).
      const win = visibleBandWindow(view, w, bands.guides, 0)!;
      if (win.offRight > 0) {
        const nextCol = cols[win.lastVisible + 1]!;
        expect(view.x + (nextCol.x - nextCol.width / 2) * view.k).toBeGreaterThanOrEqual(w);
        const stepped = frameBandStepView(bands.bounds, w, h, bands.guides, win, 1, 28, 0, CONTEXT_TRAY_BOTTOM_INSET)!;
        expect(stepped.y + (colRect0.y + colRect0.h) * stepped.k).toBeLessThanOrEqual(h - CONTEXT_TRAY_BOTTOM_INSET + 0.5);
      }
    }

    // 3. Explicit full fit, focus framing, inspector-close refit, Rings, and Web all honor bottomInset.
    const full = fitFullBounds(bands.bounds, 704, 559, 28, 0, CONTEXT_TRAY_BOTTOM_INSET);
    expect(full.y + bands.bounds.maxY * full.k).toBeLessThanOrEqual(559 - CONTEXT_TRAY_BOTTOM_INSET + 0.5);

    const focused = frameBoxesView([sessionBox, trialBox], 704, 559, 1.25, 0, CONTEXT_TRAY_BOTTOM_INSET)!;
    expect(focused.y + (trialBox.y + trialBox.h / 2) * focused.k).toBeLessThanOrEqual(559 - CONTEXT_TRAY_BOTTOM_INSET + 0.5);

    const afterInspector = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1024,
      canvasWidth: 704,
      canvasHeight: 559,
      layout: bands,
      bottomInset: CONTEXT_TRAY_BOTTOM_INSET,
    })!;
    expect(afterInspector.y + (colRect0.y + colRect0.h) * afterInspector.k).toBeLessThanOrEqual(559 - CONTEXT_TRAY_BOTTOM_INSET + 0.5);

    for (const kind of ["radial", "web"] as const) {
      const layout = layoutScene(scene, kind);
      const view = fitViewForBounds(layout.bounds, 704, 559, kind, 28, 0, layout.guides, CONTEXT_TRAY_BOTTOM_INSET);
      expect(view.y + layout.bounds.maxY * view.k).toBeLessThanOrEqual(559 - CONTEXT_TRAY_BOTTOM_INSET + 0.5);
    }

    // 4. Zero bottomInset stays bit-for-bit identical to omitted parameter.
    expect(fitViewForBounds(bands.bounds, 704, 629, "bands", 28, 0, bands.guides, 0)).toEqual(
      fitViewForBounds(bands.bounds, 704, 629, "bands", 28, 0, bands.guides),
    );
    expect(fitFullBounds(bands.bounds, 704, 629, 28, 0, 0)).toEqual(fitFullBounds(bands.bounds, 704, 629, 28, 0));
  });

  // admits: algorithmic: screen-space affine projection of 12 o'clock ring headings against FocusBanner bounds, dual topInset+bottomInset clamping, radial heading collision fallback in frameFocusedTarget, and zero-inset bit-for-bit identity cannot be held by TypeScript types or ast-grep.
  test("floatingFocusBannerInset, radialHeadingHitsTopInset, and camera framing reserve top clearance below FocusBanner in Rings without overlapping LAYER/HOP headings or regressing zero-inset views", () => {
    // 1. Top inset helper returns 0 when inactive or canvas has zero height, and FOCUS_BANNER_TOP_INSET when active.
    expect(floatingFocusBannerInset(false, 732)).toBe(0);
    expect(floatingFocusBannerInset(true, 0)).toBe(0);
    expect(floatingFocusBannerInset(true, -10)).toBe(0);
    expect(floatingFocusBannerInset(true, 732)).toBe(FOCUS_BANNER_TOP_INSET);
    expect(FOCUS_BANNER_TOP_INSET).toBeGreaterThanOrEqual(60);

    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const radial = layoutScene(scene, "radial");
    const rings = radial.guides.filter((g): g is RingGuide => g.kind === "ring");
    const outerRing = rings.at(-1)!;
    const bannerBottomPx = 50; // top-3 (12px) + 38px FocusBanner height

    // 2. Rings fitViewForBounds and fitFullBounds keep outermost LAYER heading strictly clear of FocusBanner
    // across desktop, short desktop, laptop, wide, mobile, and simultaneous topInset + bottomInset (ContextTray).
    for (const [w, h, bottomInset] of [
      [960, 732, 0],
      [960, 661, CONTEXT_TRAY_BOTTOM_INSET],
      [960, 612, 0],
      [960, 541, CONTEXT_TRAY_BOTTOM_INSET],
      [704, 660, 0],
      [704, 559, CONTEXT_TRAY_BOTTOM_INSET],
      [1280, 792, 0],
      [375, 586, 0],
      [375, 441, 0],
    ] as const) {
      const view = fitViewForBounds(radial.bounds, w, h, "radial", 28, 0, radial.guides, bottomInset, FOCUS_BANNER_TOP_INSET);
      const topY = ringHeadingTopScreenY(view, outerRing);
      expect(topY - bannerBottomPx).toBeGreaterThanOrEqual(20);
      expect(radialHeadingHitsTopInset(view, radial.guides, w, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
      if (bottomInset > 0) {
        expect(view.y + radial.bounds.maxY * view.k).toBeLessThanOrEqual(h - bottomInset + 0.5);
      }

      const full = fitFullBounds(radial.bounds, w, h, 28, 0, bottomInset, FOCUS_BANNER_TOP_INSET);
      expect(ringHeadingTopScreenY(full, outerRing) - bannerBottomPx).toBeGreaterThanOrEqual(20);
      expect(radialHeadingHitsTopInset(full, radial.guides, w, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
    }

    // 3. inspectorCloseRefitView in Rings preserves FocusBanner clearance across desktop widths.
    const focusIds = [
      "srn:door:audit-sink/ingest",
      "srn:svc:edge-gateway",
      "srn:svc:checkout-api",
      "srn:svc:catalog-api",
    ];
    for (const [vw, cw, ch] of [
      [1024, 704, 660],
      [1280, 960, 732],
      [1600, 1280, 792],
    ] as const) {
      const closed = inspectorCloseRefitView({
        wasInspectorOpen: true,
        inspectorOpen: false,
        viewportWidth: vw,
        canvasWidth: cw,
        canvasHeight: ch,
        layout: radial,
        focusNodeIds: focusIds,
        topInset: FOCUS_BANNER_TOP_INSET,
      })!;
      expect(ringHeadingTopScreenY(closed, outerRing) - bannerBottomPx).toBeGreaterThanOrEqual(20);
      expect(radialHeadingHitsTopInset(closed, radial.guides, cw, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
    }

    // 4. frameFocusedTarget in Rings shifts horizontally to keep off-center subgraphs (audit-sink/ingest)
    // zoomed in with zero ring-heading collision, falls back to top-cleared full Rings for wide spanning
    // subgraphs (Services / auth-broker), and preserves tight zoom for off-axis clusters (Secrets).
    const auditFramed = frameFocusedTarget(radial, focusIds, 960, 732, 1280, 0, 0, FOCUS_BANNER_TOP_INSET)!;
    const ringsFit = fitViewForBounds(radial.bounds, 960, 732, "radial", 28, 0, radial.guides, 0, FOCUS_BANNER_TOP_INSET);
    expect(auditFramed.k).toBeGreaterThan(ringsFit.k);
    expect(radialHeadingHitsTopInset(auditFramed, radial.guides, 960, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
    expect(shiftRadialViewClearOfTopInset(auditFramed, focusIds.map((id) => radial.boxes.get(id)!), radial.guides, 960, 0, FOCUS_BANNER_TOP_INSET)).not.toBeNull();

    const allServiceIds = [...scene.nodes.values()].filter((n) => n.kind === "svc").map((n) => n.id);
    const servicesView = frameFocusedTarget(radial, allServiceIds, 960, 732, 1280, 0, 0, FOCUS_BANNER_TOP_INSET)!;
    expect(radialHeadingHitsTopInset(servicesView, radial.guides, 960, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
    expect(ringHeadingTopScreenY(servicesView, outerRing) - bannerBottomPx).toBeGreaterThanOrEqual(20);

    const authBrokerIds = [
      "srn:svc:auth-broker",
      "srn:door:auth-broker/jwks",
      "srn:svc:edge-gateway",
      "srn:svc:webhook-ingest",
    ];
    const inspectorOpenView = frameFocusedTarget(radial, authBrokerIds, 960, 732, 1280, 372, 0, FOCUS_BANNER_TOP_INSET)!;
    expect(radialHeadingHitsTopInset(inspectorOpenView, radial.guides, 960, 372, FOCUS_BANNER_TOP_INSET)).toBe(false);
    expect(ringHeadingTopScreenY(inspectorOpenView, outerRing) - bannerBottomPx).toBeGreaterThanOrEqual(20);

    const secretIds = [...scene.nodes.values()].filter((n) => n.kind === "secret").map((n) => n.id);
    const secretsView = frameFocusedTarget(radial, secretIds, 960, 732, 1280, 0, 0, FOCUS_BANNER_TOP_INSET)!;
    expect(secretsView.k).toBeGreaterThan(0.8);
    expect(radialHeadingHitsTopInset(secretsView, radial.guides, 960, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);
    for (const id of secretIds) {
      const box = radial.boxes.get(id)!;
      expect(secretsView.y + (box.y - box.h / 2) * secretsView.k).toBeGreaterThanOrEqual(FOCUS_BANNER_TOP_INSET - 1);
    }

    // 5. Rooted radial walk (HOP ring headings) and radial label placement honor topInset cleanly.
    const rootedReach = walk(idx, {
      root: "srn:svc:auth-broker",
      dir: "both",
      depth: 3,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const rootedRadial = layoutScene(sceneOf(idx, rootedReach, true, new Set()), "radial");
    const rootedOuter = rootedRadial.guides.filter((g): g is RingGuide => g.kind === "ring").at(-1)!;
    const rootedView = fitViewForBounds(rootedRadial.bounds, 960, 692, "radial", 28, 0, rootedRadial.guides, 0, FOCUS_BANNER_TOP_INSET);
    expect(ringHeadingTopScreenY(rootedView, rootedOuter) - bannerBottomPx).toBeGreaterThanOrEqual(20);
    expect(radialHeadingHitsTopInset(rootedView, rootedRadial.guides, 960, 0, FOCUS_BANNER_TOP_INSET)).toBe(false);

    // A radial dot positioned near the top clearance boundary steers its planned label below FOCUS_BANNER_TOP_INSET.
    const topEdgeView = fitViewForBounds(radial.bounds, 960, 732, "radial", 28, 0, radial.guides, 0, FOCUS_BANNER_TOP_INSET);
    const topVisibleRect: ViewportRect = {
      minX: (-topEdgeView.x + 8) / topEdgeView.k,
      minY: (-topEdgeView.y + FOCUS_BANNER_TOP_INSET) / topEdgeView.k,
      maxX: (960 - topEdgeView.x - 8) / topEdgeView.k,
      maxY: (732 - 8 - topEdgeView.y) / topEdgeView.k,
    };
    const topInputs: RadialLabelInput[] = [...scene.nodes.values()].map((n) => {
      const box = radial.boxes.get(n.id)!;
      return {
        id: n.id,
        kind: n.kind,
        depth: n.depth,
        text: n.name,
        pos: box,
        box,
        bw: Math.ceil(Math.min(148, n.name.length * 6.5)) + 12,
        bh: n.kind === "svc" ? 18 : 15,
        isPriority: false,
        isLit: false,
      };
    });
    const topPlanned = planRadialLabels(topInputs, radial, topEdgeView.k, { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }, [], null, topVisibleRect);
    for (const label of topPlanned) {
      expect(topEdgeView.y + label.rect.minY * topEdgeView.k).toBeGreaterThanOrEqual(FOCUS_BANNER_TOP_INSET - 1);
    }

    // 6. Zero topInset stays bit-for-bit identical to omitted parameter across all camera helpers.
    const bands = layoutScene(scene, "bands");
    expect(fitViewForBounds(radial.bounds, 960, 732, "radial", 28, 0, radial.guides, 0, 0)).toEqual(
      fitViewForBounds(radial.bounds, 960, 732, "radial", 28, 0, radial.guides, 0),
    );
    expect(fitFullBounds(radial.bounds, 960, 732, 28, 0, 0, 0)).toEqual(fitFullBounds(radial.bounds, 960, 732, 28, 0, 0));
    expect(fitViewForBounds(bands.bounds, 960, 732, "bands", 28, 0, bands.guides, 0, 0)).toEqual(
      fitViewForBounds(bands.bounds, 960, 732, "bands", 28, 0, bands.guides, 0),
    );
    expect(frameBoxesView(focusIds.map((id) => radial.boxes.get(id)!), 960, 732, 1.25, 0, 0, 0)).toEqual(
      frameBoxesView(focusIds.map((id) => radial.boxes.get(id)!), 960, 732, 1.25, 0, 0),
    );
  });

  // admits: algorithmic: pure breakpoint/viewport predicate across Bands/Rings/Web, floating vs docked Inspector width thresholds, 2-arg backward compatibility, and affine Bands column-heading screen-space clearance math cannot be held by TypeScript types or ast-grep.
  test("isLayerCueStacked, floatingFocusBannerInset, and Bands framing reserve stacked top clearance without oscillation", () => {
    // 1. Stacking holds only for multi-column Bands with FocusBanner active below side-by-side threshold or beside floating Inspector.
    expect(isLayerCueStacked(false, "bands", 5, false, 375, 375)).toBe(false);
    expect(isLayerCueStacked(true, "radial", 5, false, 375, 375)).toBe(false);
    expect(isLayerCueStacked(true, "web", 5, false, 375, 375)).toBe(false);
    expect(isLayerCueStacked(true, "bands", 1, false, 375, 375)).toBe(false);
    expect(isLayerCueStacked(true, "bands", 5, false, 0, 375)).toBe(false);

    // Inspector closed: stacks strictly below TOP_HUD_SIDE_BY_SIDE_MIN_W (960px), shares row 1 at >= 960px.
    expect(isLayerCueStacked(true, "bands", 5, false, 320, 320)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, false, 375, 375)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, false, 704, 1024)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, false, TOP_HUD_SIDE_BY_SIDE_MIN_W - 1, 1279)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, false, TOP_HUD_SIDE_BY_SIDE_MIN_W, 1280)).toBe(false);
    expect(isLayerCueStacked(true, "bands", 5, false, 1280, 1600)).toBe(false);

    // Inspector open: fullscreen (< 1024) hides LayerCue; floating (1024..1535) stacks; docked (>= 1536) follows canvasWidth.
    expect(isLayerCueStacked(true, "bands", 5, true, 375, 375)).toBe(false);
    expect(isLayerCueStacked(true, "bands", 5, true, 1024, 1024)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, true, 960, 1280)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, true, 864, 1536)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, true, 928, 1600)).toBe(true);
    expect(isLayerCueStacked(true, "bands", 5, true, TOP_HUD_SIDE_BY_SIDE_MIN_W, 1632)).toBe(false);

    // 2. floatingFocusBannerInset keeps 2-arg backward compatibility and returns STACKED_TOP_HUD_INSET when stacked.
    expect(floatingFocusBannerInset(true, 732)).toBe(FOCUS_BANNER_TOP_INSET);
    expect(floatingFocusBannerInset(true, 732, false)).toBe(FOCUS_BANNER_TOP_INSET);
    expect(floatingFocusBannerInset(true, 732, true)).toBe(STACKED_TOP_HUD_INSET);
    expect(floatingFocusBannerInset(false, 732, true)).toBe(0);
    expect(floatingFocusBannerInset(true, 0, true)).toBe(0);
    expect(STACKED_TOP_HUD_INSET).toBeGreaterThanOrEqual(100);

    // 3. Bands initial fit and Next-layer step keep every visible column heading strictly below the 92px stacked HUD bottom.
    const idx = indexGraph(denseFiveLayerGraph());
    const reach = walk(idx, {
      root: null,
      dir: "both",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const bands = layoutScene(sceneOf(idx, reach, true, new Set()), "bands");
    const columns = bands.guides.filter((g): g is ColumnGuide => g.kind === "column");
    const stackedHudBottomPx = 92; // top-3 (12) + FocusBanner (38) + gap-2 (8) + LayerCue (34)

    for (const { cw, ch, vw } of [
      { cw: 375, ch: 586, vw: 375 },
      { cw: 704, ch: 660, vw: 1024 },
    ]) {
      expect(isLayerCueStacked(true, "bands", columns.length, false, cw, vw)).toBe(true);
      const topInset = floatingFocusBannerInset(true, ch, true);
      const initial = fitViewForBounds(bands.bounds, cw, ch, "bands", 28, 0, bands.guides, 0, topInset);
      const win = visibleBandWindow(initial, cw, bands.guides, 0);
      expect(win).not.toBeNull();
      expect(win!.offRight).toBeGreaterThan(0);

      for (const col of columns.slice(win!.firstVisible, win!.lastVisible + 1)) {
        const hb = columnHeadingBox(col);
        const headingTopY = initial.y + (hb.y - hb.h / 2) * initial.k;
        expect(headingTopY - stackedHudBottomPx).toBeGreaterThanOrEqual(10);
      }

      const stepped = frameBandStepView(bands.bounds, cw, ch, bands.guides, win!, 1, 28, 0, 0, topInset)!;
      const nextWin = visibleBandWindow(stepped, cw, bands.guides, 0)!;
      expect(nextWin.firstVisible).toBeGreaterThan(win!.firstVisible);
      for (const col of columns.slice(nextWin.firstVisible, nextWin.lastVisible + 1)) {
        const hb = columnHeadingBox(col);
        const headingTopY = stepped.y + (hb.y - hb.h / 2) * stepped.k;
        expect(headingTopY - stackedHudBottomPx).toBeGreaterThanOrEqual(10);
      }
    }
  });

  // admits: algorithmic: affine 2D camera projection of Bands column heading font metrics against topInset, iterative scale clamping across full-column vs tall-estate box bounds, clampOffscreenBandPeek composition, and zero-inset bit-for-bit identity cannot be held by TypeScript types or ast-grep.
  test("bandHeadingTopScreenY, clearBandsTopInset, inspectorCloseRefitView, and frameFocusedTarget keep Bands LAYER headings clear of FocusBanner and stacked LayerCue", () => {
    const idx = indexGraph(denseFiveLayerGraph());
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const bands = layoutScene(scene, "bands");
    const columns = bands.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
    const ledgerIds = ["srn:secret:LEDGER_SIGNING_KEY", "srn:svc:catalog-api", "srn:door:audit-sink/ingest"];
    const ledgerBoxes = ledgerIds.map((id) => bands.boxes.get(id)!);
    const bannerBottomPx = 50;
    const stackedHudBottomPx = 92;

    // 1. Desktop 1280x840, Dual HUD (ContextTray), short desktop 1280x720, laptop 1024x768 (stacked LayerCue),
    // and wide 1600x900 all keep LAYER 3 and LAYER 4 headings cleanly clear of FocusBanner/LayerCue on Inspector close and Frame.
    for (const [vw, cw, ch, bottomInset, topInset, hudBottom] of [
      [1280, 960, 732, 0, FOCUS_BANNER_TOP_INSET, bannerBottomPx],
      [1280, 960, 661, CONTEXT_TRAY_BOTTOM_INSET, FOCUS_BANNER_TOP_INSET, bannerBottomPx],
      [1280, 960, 612, 0, FOCUS_BANNER_TOP_INSET, bannerBottomPx],
      [1024, 704, 660, 0, STACKED_TOP_HUD_INSET, stackedHudBottomPx],
      [1600, 1280, 792, 0, FOCUS_BANNER_TOP_INSET, bannerBottomPx],
    ] as const) {
      const closed = inspectorCloseRefitView({
        wasInspectorOpen: true,
        inspectorOpen: false,
        viewportWidth: vw,
        canvasWidth: cw,
        canvasHeight: ch,
        layout: bands,
        focusNodeIds: ledgerIds,
        bottomInset,
        topInset,
      })!;
      expect(closed).not.toBeNull();
      const botLimit = ch - Math.max(32, bottomInset) + 0.5;
      for (const col of columns) {
        expect(bandHeadingTopScreenY(closed, col) - hudBottom).toBeGreaterThanOrEqual(16);
      }
      for (const box of ledgerBoxes) {
        expect(closed.y + (box.y - box.h / 2) * closed.k).toBeGreaterThanOrEqual(topInset);
        expect(closed.y + (box.y + box.h / 2) * closed.k).toBeLessThanOrEqual(botLimit);
        expect(closed.x + (box.x - box.w / 2) * closed.k).toBeGreaterThanOrEqual(20);
        expect(closed.x + (box.x + box.w / 2) * closed.k).toBeLessThanOrEqual(cw - 20);
      }

      const framed = frameFocusedTarget(bands, ledgerIds, cw, ch, vw, 0, bottomInset, topInset)!;
      expect(framed).not.toBeNull();
      for (const col of columns) {
        expect(bandHeadingTopScreenY(framed, col) - hudBottom).toBeGreaterThanOrEqual(16);
      }
      for (const box of ledgerBoxes) {
        expect(framed.y + (box.y - box.h / 2) * framed.k).toBeGreaterThanOrEqual(topInset);
        expect(framed.y + (box.y + box.h / 2) * framed.k).toBeLessThanOrEqual(botLimit);
      }
    }

    // Desktop 1280x840 Inspector close preserves clampOffscreenBandPeek (LAYER 2 stays cleanly off-screen left).
    const desktopClosed = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1280,
      canvasWidth: 960,
      canvasHeight: 732,
      layout: bands,
      focusNodeIds: ledgerIds,
      topInset: FOCUS_BANNER_TOP_INSET,
    })!;
    expect(desktopClosed.k).toBeGreaterThanOrEqual(1.0);
    const layer2Right = desktopClosed.x + (columns[2]!.x + columns[2]!.width / 2) * desktopClosed.k;
    expect(layer2Right).toBeLessThanOrEqual(-1);

    // 2. Top-of-column (Surface pub+gw), bottom-of-column (trial_days), and narrow/short phone viewports clear top HUD and bottom margin.
    for (const ids of [
      ["srn:door:edge-gateway/public", "srn:svc:edge-gateway"],
      ["srn:config:trial_days"],
    ] as const) {
      const boxes = ids.map((id) => bands.boxes.get(id)!);
      const desktopFramed = frameFocusedTarget(bands, ids, 960, 732, 1280, 0, 0, FOCUS_BANNER_TOP_INSET)!;
      for (const col of columns) expect(bandHeadingTopScreenY(desktopFramed, col) - bannerBottomPx).toBeGreaterThanOrEqual(16);
      for (const b of boxes) expect(desktopFramed.y + (b.y + b.h / 2) * desktopFramed.k).toBeLessThanOrEqual(700.5);

      for (const ch of [586, 441] as const) {
        const phoneFramed = frameFocusedTarget(bands, ids, 375, ch, 375, 0, 0, STACKED_TOP_HUD_INSET)!;
        for (const col of columns) expect(bandHeadingTopScreenY(phoneFramed, col) - stackedHudBottomPx).toBeGreaterThanOrEqual(14);
        for (const b of boxes) expect(phoneFramed.y + (b.y + b.h / 2) * phoneFramed.k).toBeLessThanOrEqual(ch - 31.5);
      }
    }

    // 3. Very tall wrapped columns (where full-column kCol < DESKTOP_READABLE_K) fall back to heading+focused-box fit
    // so focused nodes near the top stay readable while headings still clear topInset.
    const tallGuide: ColumnGuide = { kind: "column", x: 0, top: -600, bottom: 600, width: 220, text: "layer 0 · 34" };
    const topBox: Box = { x: 0, y: -520, w: 160, h: 26 };
    const rawTall = frameBoxesView([topBox], 960, 732, 1.25, 0, 0, FOCUS_BANNER_TOP_INSET)!;
    const clearedTall = clearBandsTopInset(rawTall, [topBox], [tallGuide], 960, 732, 0, 0, FOCUS_BANNER_TOP_INSET);
    expect(clearedTall.k).toBeGreaterThanOrEqual(0.95);
    expect(bandHeadingTopScreenY(clearedTall, tallGuide)).toBeGreaterThanOrEqual(FOCUS_BANNER_TOP_INSET + 4 - 0.1);
    expect(clearedTall.y + (topBox.y + topBox.h / 2) * clearedTall.k).toBeLessThanOrEqual(700.5);

    // 4. Zero topInset, non-Bands guides, and views whose headings already clear topInset stay bit-for-bit unchanged.
    const rawLedger = frameBoxesView(ledgerBoxes, 960, 732, 1.25, 0, 0, 0)!;
    expect(clearBandsTopInset(rawLedger, ledgerBoxes, bands.guides, 960, 732, 0, 0, 0)).toBe(rawLedger);
    const radial = layoutScene(scene, "radial");
    expect(clearBandsTopInset(rawLedger, ledgerBoxes, radial.guides, 960, 732, 0, 0, FOCUS_BANNER_TOP_INSET)).toBe(rawLedger);
    const rawOpenInsp = frameBoxesView(ledgerBoxes, 960, 732, 1.25, 372, 0, STACKED_TOP_HUD_INSET)!;
    expect(clearBandsTopInset(rawOpenInsp, ledgerBoxes, bands.guides, 960, 732, 372, 0, STACKED_TOP_HUD_INSET)).toBe(rawOpenInsp);
  });

  // admits: algorithmic: 2D affine projection centering, symmetric boundary-page expansion, centered kNoCropLeft/kNoCropRight zoom clamping against ContextTray and FocusBanner insets, and asymmetric column-width fallback math cannot be held by TypeScript types or ast-grep.
  test("frameBandStepView and frameColumnSlice center boundary steps and single-column slices without mid-column peeking across phone, narrow phone, laptop, and desktop", () => {
    const idx = indexGraph(denseFiveLayerGraph());
    const reach = walk(idx, {
      root: null,
      dir: "both",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const bands = layoutScene(sceneOf(idx, reach, true, new Set()), "bands");
    const cols = bands.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
    expect(cols.length).toBe(5);
    const colRect0 = columnBandRect(cols[0]!);
    const stackedHudBottomPx = 92;

    const assertSliceCenteredAndClean = (
      view: View,
      w: number,
      h: number,
      bottomInset: number,
      topInset: number,
      expectedFirst: number,
      expectedLast: number,
    ) => {
      const win = visibleBandWindow(view, w, bands.guides, 0)!;
      expect(win.firstVisible).toBe(expectedFirst);
      expect(win.lastVisible).toBe(expectedLast);
      const firstCol = cols[win.firstVisible]!;
      const lastCol = cols[win.lastVisible]!;
      const firstLeft = view.x + (firstCol.x - firstCol.width / 2) * view.k;
      const lastRight = view.x + (lastCol.x + lastCol.width / 2) * view.k;
      const hPad = w < 640 ? 16 : 28;
      expect(firstLeft).toBeGreaterThanOrEqual(hPad - 0.5);
      expect(lastRight).toBeLessThanOrEqual(w - hPad + 0.5);
      // Framed slice is centered symmetrically rather than shoved into one half of the viewport.
      expect(Math.abs((firstLeft + lastRight) / 2 - w / 2)).toBeLessThanOrEqual(1);
      // Adjacent off-screen columns never peek mid-band across either viewport edge.
      if (win.firstVisible > 0) {
        const prev = cols[win.firstVisible - 1]!;
        expect(view.x + (prev.x + prev.width / 2) * view.k).toBeLessThanOrEqual(0);
      }
      if (win.lastVisible < cols.length - 1) {
        const next = cols[win.lastVisible + 1]!;
        expect(view.x + (next.x - next.width / 2) * view.k).toBeGreaterThanOrEqual(w);
      }
      if (topInset >= STACKED_TOP_HUD_INSET) {
        for (const col of cols.slice(win.firstVisible, win.lastVisible + 1)) {
          const headY = bandHeadingTopScreenY(view, col);
          const headBottomY = view.y + (col.top - 20) * view.k;
          // A heading scrolled completely above the canvas (when centering sparse nodes on short screens)
          // never overlaps the stacked HUD; any heading painted on screen must clear stackedHudBottomPx.
          if (headBottomY > 0) expect(headY - stackedHudBottomPx).toBeGreaterThanOrEqual(10);
        }
      }
      if (bottomInset > 0) {
        expect(view.y + (colRect0.y + colRect0.h) * view.k).toBeLessThanOrEqual(h - bottomInset + 0.5);
      }
      return win;
    };

    // 1. Phone 375px (with FocusBanner + stacked LayerCue, with ContextTray, and unpinned):
    // stepping Previous layer from Layers 1–2 back to Layer 0 frames Layers 0–1 centered instead of pushing Layer 0 right.
    const layers12: BandWindow = { total: 5, firstVisible: 1, lastVisible: 2, offLeft: 1, offRight: 2 };
    for (const [w, h, bot, top] of [
      [375, 586, 0, STACKED_TOP_HUD_INSET],
      [375, 522, CONTEXT_TRAY_BOTTOM_INSET, STACKED_TOP_HUD_INSET],
      [375, 600, 0, 0],
    ] as const) {
      const backToL0 = frameBandStepView(bands.bounds, w, h, bands.guides, layers12, -1, 28, 0, bot, top)!;
      assertSliceCenteredAndClean(backToL0, w, h, bot, top, 0, 1);
      // Layer 0 itself starts in the left half of the 375px phone viewport.
      expect(backToL0.x + (cols[0]!.x - cols[0]!.width / 2) * backToL0.k).toBeLessThan(60);

      // Full forward and backward boundary walk stays centered with zero peeking at both ends.
      const init = fitViewForBounds(bands.bounds, w, h, "bands", 28, 0, bands.guides, bot, top);
      const w0 = assertSliceCenteredAndClean(init, w, h, bot, top, 0, 1);
      const s1 = frameBandStepView(bands.bounds, w, h, bands.guides, w0, 1, 28, 0, bot, top)!;
      const w1 = assertSliceCenteredAndClean(s1, w, h, bot, top, 2, 3);
      const s2 = frameBandStepView(bands.bounds, w, h, bands.guides, w1, 1, 28, 0, bot, top)!;
      const w2 = assertSliceCenteredAndClean(s2, w, h, bot, top, 3, 4);
      expect(w2.offRight).toBe(0);
      const b1 = frameBandStepView(bands.bounds, w, h, bands.guides, w2, -1, 28, 0, bot, top)!;
      const wb1 = assertSliceCenteredAndClean(b1, w, h, bot, top, 1, 2);
      const b2 = frameBandStepView(bands.bounds, w, h, bands.guides, wb1, -1, 28, 0, bot, top)!;
      const wb2 = assertSliceCenteredAndClean(b2, w, h, bot, top, 0, 1);
      expect(wb2.offLeft).toBe(0);
    }

    // 2. Laptop 704px and desktop 960px fill boundary pages symmetrically on both Next and Previous layer steps.
    for (const [w, h, top, leftEnd, rightStart] of [
      [704, 660, STACKED_TOP_HUD_INSET, 2, 2],
      [960, 732, FOCUS_BANNER_TOP_INSET, 3, 1],
    ] as const) {
      const init = fitViewForBounds(bands.bounds, w, h, "bands", 28, 0, bands.guides, 0, top);
      const w0 = assertSliceCenteredAndClean(init, w, h, 0, top, 0, leftEnd);
      const stepRight = frameBandStepView(bands.bounds, w, h, bands.guides, w0, 1, 28, 0, 0, top)!;
      const wR = assertSliceCenteredAndClean(stepRight, w, h, 0, top, rightStart, 4);
      expect(wR.offRight).toBe(0);
      const stepLeft = frameBandStepView(bands.bounds, w, h, bands.guides, wR, -1, 28, 0, 0, top)!;
      const wL = assertSliceCenteredAndClean(stepLeft, w, h, 0, top, 0, leftEnd);
      expect(wL.offLeft).toBe(0);
      // Stepping back from Layers 1–2 also fills the full leading boundary page rather than stranding Layer 0 on the right.
      const fromMiddle = frameBandStepView(bands.bounds, w, h, bands.guides, layers12, -1, 28, 0, 0, top)!;
      assertSliceCenteredAndClean(fromMiddle, w, h, 0, top, 0, leftEnd);
    }

    // 3. Narrow 320px phone (only 1 column fits at MOBILE_READABLE_K): symmetric kNoCropLeft + kNoCropRight
    // centers every single layer L0..L4 cleanly in both directions with zero left or right peeking.
    let narrowWin = assertSliceCenteredAndClean(
      fitViewForBounds(bands.bounds, 320, 440, "bands", 28, 0, bands.guides, 0, STACKED_TOP_HUD_INSET),
      320,
      440,
      0,
      STACKED_TOP_HUD_INSET,
      0,
      0,
    );
    for (let layer = 1; layer <= 4; layer += 1) {
      const next = frameBandStepView(bands.bounds, 320, 440, bands.guides, narrowWin, 1, 28, 0, 0, STACKED_TOP_HUD_INSET)!;
      narrowWin = assertSliceCenteredAndClean(next, 320, 440, 0, STACKED_TOP_HUD_INSET, layer, layer);
      const col = cols[layer]!;
      expect(col.contentTop).toBeDefined();
      expect(col.contentBottom).toBeDefined();
      expect(next.y + col.contentTop! * next.k).toBeGreaterThanOrEqual(STACKED_TOP_HUD_INSET);
      expect(next.y + col.contentBottom! * next.k).toBeLessThanOrEqual(440 - 56);
    }
    for (let layer = 3; layer >= 0; layer -= 1) {
      const prev = frameBandStepView(bands.bounds, 320, 440, bands.guides, narrowWin, -1, 28, 0, 0, STACKED_TOP_HUD_INSET)!;
      narrowWin = assertSliceCenteredAndClean(prev, 320, 440, 0, STACKED_TOP_HUD_INSET, layer, layer);
    }
    // Short 320x328 canvas (compact phone viewport): stepping through Layers 1–4 centers every node cleanly between LayerCue and the bottom zoom bar.
    let compactWin = visibleBandWindow(fitViewForBounds(bands.bounds, 320, 328, "bands", 28, 0, bands.guides), 320, bands.guides, 0)!;
    for (let layer = 1; layer <= 4; layer += 1) {
      const stepped = frameBandStepView(bands.bounds, 320, 328, bands.guides, compactWin, 1, 28, 0, 0, 0)!;
      compactWin = assertSliceCenteredAndClean(stepped, 320, 328, 0, 0, layer, layer);
      const col = cols[layer]!;
      expect(stepped.y + col.contentTop! * stepped.k).toBeGreaterThanOrEqual(48);
      expect(stepped.y + col.contentBottom! * stepped.k).toBeLessThanOrEqual(328 - 56);
    }

    // 4. Asymmetric narrow-plus-wide columns (where L0+L1 cannot fit at 0.60): single-column step back to L0
    // boosts k to kUpper (1.15) instead of staying at 0.62 and shoving L0 into the right half, with zero peeking.
    const asymCols: ColumnGuide[] = [
      { kind: "column", x: 0, top: -200, bottom: 200, width: 160, text: "layer 0 · 2" },
      { kind: "column", x: 394, top: -200, bottom: 200, width: 500, text: "layer 1 · 30" },
      { kind: "column", x: 820, top: -200, bottom: 200, width: 224, text: "layer 2 · 4" },
    ];
    const asymBounds = { minX: -100, minY: -260, maxX: 960, maxY: 260 };
    const asymWinL1: BandWindow = { total: 3, firstVisible: 1, lastVisible: 1, offLeft: 1, offRight: 1 };
    const asymBack = frameBandStepView(asymBounds, 375, 586, asymCols, asymWinL1, -1, 28, 0, 0, STACKED_TOP_HUD_INSET)!;
    expect(asymBack.k).toBeCloseTo(1.15, 2);
    const asymL0Left = asymBack.x + (asymCols[0]!.x - asymCols[0]!.width / 2) * asymBack.k;
    const asymL0Right = asymBack.x + (asymCols[0]!.x + asymCols[0]!.width / 2) * asymBack.k;
    const asymL1Left = asymBack.x + (asymCols[1]!.x - asymCols[1]!.width / 2) * asymBack.k;
    expect(asymL0Left).toBeLessThan(125);
    expect(asymL0Right).toBeLessThanOrEqual(375 - 16 + 0.5);
    expect(asymL1Left).toBeGreaterThanOrEqual(375);
  });

  // admits: algorithmic: 2D affine projection of Bands column eyebrow top/baseline against top canvas edge and standalone LayerCue visibility breakpoints, plus tall-column off-screen preservation and minReadable scroll-out branching, cannot be held by TypeScript types or ast-grep.
  test("bandsTopClearanceInset, clearBandsHeadingTop, and frameFocusedTarget keep visible Bands eyebrow headings clear of y=0 and LayerCue when topInset=0", () => {
    const graph = denseFiveLayerGraph();
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "res", "obj", "wire", "secret", "flag", "config"]),
      types: new Set(["calls", "reads"]),
    })!;
    const scene = sceneOf(idx, reach, true, new Set());
    const bands = layoutScene(scene, "bands");
    const radial = layoutScene(scene, "radial");
    const cols = bands.guides.filter((g): g is ColumnGuide => g.kind === "column").toSorted((a, b) => a.x - b.x);
    const layerCueBottomPx = 46; // top-3 (12) + 34px LayerCue

    // 1. bandsTopClearanceInset preserves explicit topInset, reserves LAYER_CUE_TOP_INSET when standalone LayerCue renders,
    // and falls back to 12px canvas-edge pad when LayerCue is absent (all columns visible, single column, or narrow floating inspector).
    const sampleSeamBoxes = [bands.boxes.get("srn:svc:webhook-ingest")!, bands.boxes.get("srn:res:queue/events")!];
    const laptopRawSeam = frameBoxesView(sampleSeamBoxes, 1024, 660, 1.25, 372, 0, 0)!;
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 1024, 372, FOCUS_BANNER_TOP_INSET)).toBe(FOCUS_BANNER_TOP_INSET);
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 1024, 372, STACKED_TOP_HUD_INSET)).toBe(STACKED_TOP_HUD_INSET);
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 0, 372, 0)).toBe(0);
    expect(bandsTopClearanceInset(laptopRawSeam, radial.guides, 1024, 372, 0)).toBe(0);
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 1024, 372, 0)).toBe(LAYER_CUE_TOP_INSET);
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 928, 0, 0)).toBe(LAYER_CUE_TOP_INSET);
    expect(bandsTopClearanceInset(laptopRawSeam, bands.guides, 640, 372, 0)).toBe(12);
    expect(bandsTopClearanceInset(laptopRawSeam, [cols[0]!], 1024, 372, 0)).toBe(12);
    const fullFit = fitFullBounds(bands.bounds, 1280, 792);
    expect(bandsTopClearanceInset(fullFit, bands.guides, 1280, 0, 0)).toBe(12);

    // 2. Across all 22 demo edges on 1024x768 (laptop), 1280x720 (short desktop), and 1600x900 (docked wide),
    // frameFocusedTarget with topInset=0 keeps every visible LAYER eyebrow strictly clear of y=0 and LayerCue (>= 14px gap)
    // while keeping both endpoints strictly clear of the floating Inspector.
    for (const { vw, cw, ch, inset } of [
      { vw: 1024, cw: 1024, ch: 660, inset: 372 },
      { vw: 1280, cw: 960, ch: 612, inset: 372 },
      { vw: 1600, cw: 928, ch: 792, inset: 0 },
    ]) {
      const clearRoom = cw - inset;
      for (const e of graph.edges) {
        const boxes = [bands.boxes.get(e.from)!, bands.boxes.get(e.to)!];
        const framed = frameFocusedTarget(bands, [e.from, e.to], cw, ch, vw, inset, 0, 0)!;
        expect(framed).not.toBeNull();
        const win = visibleBandWindow(framed, cw, bands.guides, inset);
        const hasCue = win !== null && (win.offLeft > 0 || win.offRight > 0);
        for (const col of cols) {
          const headTop = bandHeadingTopScreenY(framed, col);
          const headBot = framed.y + (col.top - 20) * framed.k;
          if (headBot > -4) {
            expect(headTop).toBeGreaterThanOrEqual(hasCue ? layerCueBottomPx + 14 - 0.1 : 16 - 0.1);
          }
        }
        for (const b of boxes) {
          expect(framed.x + (b.x - b.w / 2) * framed.k).toBeGreaterThanOrEqual(20);
          expect(framed.x + (b.x + b.w / 2) * framed.k).toBeLessThanOrEqual(clearRoom - 20);
          expect(framed.y + (b.y - b.h / 2) * framed.k).toBeGreaterThanOrEqual(24);
          expect(framed.y + (b.y + b.h / 2) * framed.k).toBeLessThanOrEqual(ch - 24);
        }
      }
    }

    // Adjacent-layer seams at 1024x768 keep readable >= 100% zoom and clear LayerCue by >= 14px.
    for (const pair of [
      ["srn:svc:webhook-ingest", "srn:res:queue/events"],
      ["srn:svc:webhook-ingest", "srn:svc:auth-broker"],
      ["srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest"],
      ["srn:svc:webhook-ingest", "srn:secret:WEBHOOK_HMAC_KEY"],
    ] as const) {
      const laptop = frameFocusedTarget(bands, pair, 1024, 660, 1024, 372, 0, 0)!;
      expect(laptop.k).toBeGreaterThanOrEqual(1.0);
      expect(bandHeadingTopScreenY(laptop, cols[0]!) - layerCueBottomPx).toBeGreaterThanOrEqual(14 - 0.1);
    }

    // Single-node focus on 1600x900 docked (webhook-ingest) keeps k=1.25 while clearing LayerCue.
    const wideNode = frameFocusedTarget(bands, ["srn:svc:webhook-ingest"], 928, 792, 1600, 0, 0, 0)!;
    expect(wideNode.k).toBeCloseTo(1.25, 2);
    expect(bandHeadingTopScreenY(wideNode, cols[0]!) - layerCueBottomPx).toBeGreaterThanOrEqual(14 - 0.1);

    // 3. Standard desktop 1280x840 seams whose headings already sit >= 60px remain bit-for-bit unchanged.
    for (const pair of [
      ["srn:svc:webhook-ingest", "srn:res:queue/events"],
      ["srn:svc:webhook-ingest", "srn:svc:auth-broker"],
      ["srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest"],
    ] as const) {
      const boxes = pair.map((id) => bands.boxes.get(id)!);
      const raw = frameBoxesView(boxes, 960, 732, 1.25, 372, 0, 0)!;
      expect(frameFocusedTarget(bands, pair, 960, 732, 1280, 372, 0, 0)).toEqual(raw);
    }

    // 4. Two-column estate with no LayerCue (both columns visible) uses the lighter 16px canvas-edge margin instead of 60px.
    const twoCols: ColumnGuide[] = [
      { kind: "column", x: -120, top: -270, bottom: 250, width: 180, text: "layer 0 · 4" },
      { kind: "column", x: 120, top: -270, bottom: 250, width: 180, text: "layer 1 · 2" },
    ];
    const twoColBoxes: Box[] = [
      { x: -120, y: 0, w: 120, h: 34 },
      { x: 120, y: 0, w: 120, h: 34 },
    ];
    const clippedTwoCol: View = { x: 480, y: 315, k: 1.06 }; // headTop ≈ -2.5px, both columns fully on-screen
    expect(bandsTopClearanceInset(clippedTwoCol, twoCols, 960, 0, 0)).toBe(12);
    const clearedTwoCol = clearBandsHeadingTop(clippedTwoCol, twoColBoxes, twoCols, 960, 620, 0, 0, 0);
    expect(bandHeadingTopScreenY(clearedTwoCol, twoCols[0]!)).toBeGreaterThanOrEqual(16 - 0.1);
    expect(bandHeadingTopScreenY(clearedTwoCol, twoCols[0]!)).toBeLessThan(56);

    // 5. Tall wrapped column: deep off-screen heading stays unchanged; grazing heading that would crush k < 0.72 scrolls cleanly above y=-4px.
    const tallCol: ColumnGuide = { kind: "column", x: 0, top: -600, bottom: 600, width: 220, text: "layer 0 · 34" };
    const deepBox: Box = { x: 0, y: 520, w: 160, h: 26 };
    const rawDeep = frameBoxesView([deepBox], 1024, 660, 1.25, 372, 0, 0)!;
    expect(clearBandsHeadingTop(rawDeep, [deepBox], [tallCol], 1024, 660, 372, 0, 0)).toBe(rawDeep);

    const tallCols: ColumnGuide[] = [
      tallCol,
      { kind: "column", x: 360, top: -600, bottom: 600, width: 220, text: "layer 1 · 6" },
      { kind: "column", x: 720, top: -600, bottom: 600, width: 220, text: "layer 2 · 4" },
    ];
    const tallSpanBoxes: Box[] = [
      { x: 0, y: -460, w: 160, h: 26 },
      { x: 0, y: 180, w: 160, h: 26 },
    ];
    // At k=0.76, y=468 with off-screen Layer 2 (LayerCue active, targetTopPx=60): heading bottom = -3.2 (grazes >-4);
    // pulling the heading down to 60px would drop k to ~0.67 (< 0.72), while shifting y up by 0.8px puts the heading
    // cleanly off-screen at -4 and keeps both boxes comfortably inside [60, 628] at k=0.76.
    const grazingTall: View = { x: 326, y: 468, k: 0.76 };
    const scrolledTall = clearBandsHeadingTop(grazingTall, tallSpanBoxes, tallCols, 1024, 660, 372, 0, 0);
    expect(scrolledTall.k).toBe(0.76);
    expect(scrolledTall.y + (tallCol.top - 20) * scrolledTall.k).toBeLessThanOrEqual(-4 + 0.01);
    for (const b of tallSpanBoxes) {
      expect(scrolledTall.y + (b.y - b.h / 2) * scrolledTall.k).toBeGreaterThanOrEqual(60);
      expect(scrolledTall.y + (b.y + b.h / 2) * scrolledTall.k).toBeLessThanOrEqual(660 - 32);
    }

    // 6. inspectorCloseRefitView with topInset=0 also clears visible Bands eyebrow headings below LayerCue on short laptop canvases.
    const closeNoBanner = inspectorCloseRefitView({
      wasInspectorOpen: true,
      inspectorOpen: false,
      viewportWidth: 1024,
      canvasWidth: 704,
      canvasHeight: 620,
      layout: bands,
      focusNodeIds: ["srn:svc:catalog-api", "srn:secret:LEDGER_SIGNING_KEY"],
      topInset: 0,
    })!;
    expect(closeNoBanner).not.toBeNull();
    expect(bandHeadingTopScreenY(closeNoBanner, cols[0]!) - layerCueBottomPx).toBeGreaterThanOrEqual(14 - 0.1);
  });
});

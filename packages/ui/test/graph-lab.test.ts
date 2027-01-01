import { describe, expect, test } from "bun:test";
import {
  answer,
  boundaryNodeCount,
  columnHeadingBox,
  estateStats,
  fitFullBounds,
  fitViewForBounds,
  frameBandStepView,
  indexGraph,
  labGraphFromPragma,
  layoutScene,
  pillSize,
  sceneOf,
  scopeToSource,
  visibleBandWindow,
  walk,
  type Box,
  type ColumnGuide,
  type LabGraph,
  type Point,
  type PragmaGraphJson,
  type Route,
} from "../src/graph-lab/index.ts";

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
});

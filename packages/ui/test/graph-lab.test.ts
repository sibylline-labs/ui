import { describe, expect, test } from "bun:test";
import {
  answer,
  fitViewForBounds,
  indexGraph,
  labGraphFromPragma,
  layoutScene,
  pillSize,
  sceneOf,
  walk,
  type Box,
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
});

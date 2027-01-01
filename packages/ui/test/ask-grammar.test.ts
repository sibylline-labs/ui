import { describe, expect, test } from "bun:test";
import {
  answer,
  EDGE_TYPES,
  indexGraph,
  sceneOf,
  walk,
  type EdgeType,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type NodeKind,
  type Row,
} from "../src/graph-lab/index.ts";

function mkNode(id: string, kind: NodeKind, name: string): LabNode {
  return {
    id,
    kind,
    name,
    owner: "core",
    provenance: "authored",
    repos: [],
    envs: [],
    drift: null,
    driftCases: 0,
  };
}

function mkEdge(id: string, from: string, to: string, type: EdgeType, via?: string): LabEdge {
  return {
    id,
    from,
    to,
    type,
    ...(via !== undefined ? { via } : {}),
    provenance: "authored",
    drift: null,
  };
}

function mkGraph(nodes: readonly LabNode[], edges: readonly LabEdge[]): LabGraph {
  return {
    generatedAt: "2027-01-01T00:00:00Z",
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

function hopRowMap(graph: LabGraph, root: string, dir: "in" | "out" | "both"): ReadonlyMap<string, Row> {
  const idx = indexGraph(graph);
  const reach = walk(idx, {
    root,
    dir,
    depth: 2,
    kinds: new Set<NodeKind>(["svc", "door", "res", "secret"]),
    types: new Set<EdgeType>(EDGE_TYPES),
  });
  if (reach === null) throw new Error(`Root ${root} was not found in graph`);
  const scene = sceneOf(idx, reach, false, new Set());
  const rows = answer("relies", { idx, scene, target: null }).flatMap((section) => section.rows);
  return new Map(rows.map((row) => [row.id, row]));
}

describe("graph-lab ask incoming-hop verb conjugation", () => {
  // admits: algorithmic: runtime singular-vs-plural subject-verb branching on incoming edge cardinality across EDGE_TYPES and NodeKinds in hopRows(ctx, -1) cannot be proven by types or lint.
  test("incoming hop rows conjugate calls and reads verbs for singular vs plural subjects across all edge types and node kinds", () => {
    const pluralGraph = mkGraph(
      [
        mkNode("srn:door:audit-sink/ingest", "door", "audit-sink/ingest"),
        mkNode("srn:svc:edge-gateway", "svc", "edge-gateway"),
        mkNode("srn:svc:checkout-api", "svc", "checkout-api"),
        mkNode("srn:svc:catalog-api", "svc", "catalog-api"),
        mkNode("srn:door:ingress/a", "door", "ingress/a"),
        mkNode("srn:door:ingress/b", "door", "ingress/b"),
        mkNode("srn:svc:reader-a", "svc", "reader-a"),
        mkNode("srn:svc:reader-b", "svc", "reader-b"),
        mkNode("srn:door:reader/a", "door", "reader/a"),
        mkNode("srn:door:reader/b", "door", "reader/b"),
      ],
      [
        mkEdge("e-c1", "srn:svc:edge-gateway", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-c2", "srn:svc:checkout-api", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-c3", "srn:svc:catalog-api", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-dc1", "srn:door:ingress/a", "srn:door:audit-sink/ingest", "calls", "https"),
        mkEdge("e-dc2", "srn:door:ingress/b", "srn:door:audit-sink/ingest", "calls", "https"),
        mkEdge("e-r1", "srn:svc:reader-a", "srn:door:audit-sink/ingest", "reads"),
        mkEdge("e-r2", "srn:svc:reader-b", "srn:door:audit-sink/ingest", "reads"),
        mkEdge("e-dr1", "srn:door:reader/a", "srn:door:audit-sink/ingest", "reads"),
        mkEdge("e-dr2", "srn:door:reader/b", "srn:door:audit-sink/ingest", "reads"),
      ],
    );

    const pluralRows = hopRowMap(pluralGraph, "srn:door:audit-sink/ingest", "in");
    expect(pluralRows.get("hop1:-1:calls|svc")?.text).toBe("Services call it");
    expect(pluralRows.get("hop1:-1:calls|svc")?.figure).toBe("3");
    expect(pluralRows.get("hop1:-1:calls|door")?.text).toBe("Doors call it");
    expect(pluralRows.get("hop1:-1:calls|door")?.figure).toBe("2");
    expect(pluralRows.get("hop1:-1:reads|svc")?.text).toBe("Services read it");
    expect(pluralRows.get("hop1:-1:reads|svc")?.figure).toBe("2");
    expect(pluralRows.get("hop1:-1:reads|door")?.text).toBe("Doors read it");
    expect(pluralRows.get("hop1:-1:reads|door")?.figure).toBe("2");

    const singularGraph = mkGraph(
      [
        mkNode("srn:svc:target", "svc", "target"),
        mkNode("srn:svc:solo-caller", "svc", "solo-caller"),
        mkNode("srn:door:solo-door", "door", "solo-door"),
        mkNode("srn:svc:solo-reader", "svc", "solo-reader"),
        mkNode("srn:door:solo-door-reader", "door", "solo-door-reader"),
      ],
      [
        mkEdge("e-sc1", "srn:svc:solo-caller", "srn:svc:target", "calls", "service-binding"),
        mkEdge("e-sdc1", "srn:door:solo-door", "srn:svc:target", "calls", "https"),
        mkEdge("e-sr1", "srn:svc:solo-reader", "srn:svc:target", "reads"),
        mkEdge("e-sdr1", "srn:door:solo-door-reader", "srn:svc:target", "reads"),
      ],
    );

    const singularRows = hopRowMap(singularGraph, "srn:svc:target", "in");
    expect(singularRows.get("hop1:-1:calls|svc")?.text).toBe("Service calls it");
    expect(singularRows.get("hop1:-1:calls|svc")?.figure).toBe("1");
    expect(singularRows.get("hop1:-1:calls|door")?.text).toBe("Door calls it");
    expect(singularRows.get("hop1:-1:calls|door")?.figure).toBe("1");
    expect(singularRows.get("hop1:-1:reads|svc")?.text).toBe("Service reads it");
    expect(singularRows.get("hop1:-1:reads|svc")?.figure).toBe("1");
    expect(singularRows.get("hop1:-1:reads|door")?.text).toBe("Door reads it");
    expect(singularRows.get("hop1:-1:reads|door")?.figure).toBe("1");

    // Guard against new EDGE_TYPES entries being added without coverage here.
    const exercised = new Set<EdgeType>(["calls", "reads"]);
    expect(exercised).toEqual(new Set(EDGE_TYPES));
  });

  // admits: algorithmic: side-signed branching between outgoing root-subject rows (side === 1) and incoming caller-subject rows (side === -1), including parallel edges from one caller, requires runtime evaluation.
  test("outgoing and bidirectional walks keep singular-root verbs on Calls & reads while conjugating incoming rows", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:hub", "svc", "hub"),
        mkNode("srn:svc:callee-1", "svc", "callee-1"),
        mkNode("srn:door:callee-a", "door", "callee-a"),
        mkNode("srn:door:callee-b", "door", "callee-b"),
        mkNode("srn:res:primary-db", "res", "primary-db"),
        mkNode("srn:secret:KEY_A", "secret", "KEY_A"),
        mkNode("srn:secret:KEY_B", "secret", "KEY_B"),
        mkNode("srn:door:entry", "door", "entry"),
        mkNode("srn:svc:caller-a", "svc", "caller-a"),
        mkNode("srn:svc:caller-b", "svc", "caller-b"),
        mkNode("srn:svc:dual-reader", "svc", "dual-reader"),
      ],
      [
        // Outgoing (side === 1): root is singular, so verbs stay third-person singular regardless of target count.
        mkEdge("e-out-svc", "srn:svc:hub", "srn:svc:callee-1", "calls", "service-binding"),
        mkEdge("e-out-d1", "srn:svc:hub", "srn:door:callee-a", "calls", "https"),
        mkEdge("e-out-d2", "srn:svc:hub", "srn:door:callee-b", "calls", "https"),
        mkEdge("e-out-res", "srn:svc:hub", "srn:res:primary-db", "reads"),
        mkEdge("e-out-s1", "srn:svc:hub", "srn:secret:KEY_A", "reads"),
        mkEdge("e-out-s2", "srn:svc:hub", "srn:secret:KEY_B", "reads"),
        // Incoming (side === -1): subject agrees with edge count (including parallel edges from one node).
        mkEdge("e-in-door", "srn:door:entry", "srn:svc:hub", "calls", "https"),
        mkEdge("e-in-c1", "srn:svc:caller-a", "srn:svc:hub", "calls", "queue"),
        mkEdge("e-in-c2", "srn:svc:caller-b", "srn:svc:hub", "calls", "queue"),
        mkEdge("e-in-r1", "srn:svc:dual-reader", "srn:svc:hub", "reads", "primary"),
        mkEdge("e-in-r2", "srn:svc:dual-reader", "srn:svc:hub", "reads", "replica"),
      ],
    );

    const outRows = hopRowMap(graph, "srn:svc:hub", "out");
    expect(outRows.get("hop1:1:calls|svc")?.text).toBe("Calls service");
    expect(outRows.get("hop1:1:calls|door")?.text).toBe("Calls doors");
    expect(outRows.get("hop1:1:reads|res")?.text).toBe("Reads resource");
    expect(outRows.get("hop1:1:reads|secret")?.text).toBe("Reads secrets");

    const bothRows = hopRowMap(graph, "srn:svc:hub", "both");
    expect(bothRows.get("hop1:1:calls|svc")?.text).toBe("Calls service");
    expect(bothRows.get("hop1:1:calls|door")?.text).toBe("Calls doors");
    expect(bothRows.get("hop1:1:reads|res")?.text).toBe("Reads resource");
    expect(bothRows.get("hop1:1:reads|secret")?.text).toBe("Reads secrets");
    expect(bothRows.get("hop1:-1:calls|door")?.text).toBe("Door calls it");
    expect(bothRows.get("hop1:-1:calls|svc")?.text).toBe("Services call it");
    expect(bothRows.get("hop1:-1:reads|svc")?.text).toBe("Services read it");
    expect(bothRows.get("hop1:-1:reads|svc")?.figure).toBe("2");
  });
});

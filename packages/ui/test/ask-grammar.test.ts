import { describe, expect, test } from "bun:test";
import { buildNodeAgentPrompt, buildSeamAgentPrompt } from "../src/graph-lab/agent-prompt.ts";
import { computeMenuScrollState, formatAskMenuScrollHint, formatAskMenuVisibleRange, type AskMenuItemMetric } from "../src/graph-lab/ask-lens-menu.tsx";
import { formatAskLensHeader, formatWhatIfOutcome, HOVER_PREVIEW_MEDIA, resolveSectionNote } from "../src/graph-lab/ask-panel.tsx";
import { formatFoldedSecretBadge } from "../src/graph-lab/canvas-overlays.tsx";
import { formatContextTrayAllNodes, formatContextTrayShown, formatWithheldKindTitle } from "../src/graph-lab/context-tray.tsx";
import { formatFilterBarScrollHint, formatJumpMenuScrollHint } from "../src/graph-lab/controls.tsx";
import { formatDoorPostureSummary, reachFocus } from "../src/graph-lab/doors.ts";
import {
  describeAnchorBlast,
  formatForwardReachSummary,
  formatFrameBlastRadiusLabel,
  formatFrameBlastRadiusTitle,
} from "../src/graph-lab/inspector.tsx";
import {
  computeStripScrollState,
  computeStripScrollStep,
  computeVerticalScrollState,
  EMPTY_VERTICAL_SCROLL_STATE,
  formatMenuVisibleRange,
  formatStripVisibleRange,
  sameVerticalScrollState,
  type StripItemMetric,
} from "../src/graph-lab/menu-scroll.ts";
import { formatCustodyReadsHeader } from "../src/graph-lab/seam-inspector-view.tsx";
import { ownedName, splitBreakable } from "../src/graph-lab/text.ts";
import { blastRadiusNodeCount, isTrustRootNode } from "../src/graph-lab/trust.ts";
import {
  answer,
  askText,
  auditAnchorBlastRadius,
  EDGE_TYPES,
  evaluateTrustPosture,
  formatTrustFormula,
  indexGraph,
  NODE_KINDS,
  QUESTION_IDS,
  sceneOf,
  walk,
  type EdgeType,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type NodeKind,
  type QuestionId,
  type Row,
  type TrustPostureResult,
  type TrustPostureStatus,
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

function passingCall(id: string, from: string, to: string, anchored: boolean): LabEdge {
  return {
    ...mkEdge(id, from, to, "calls", "https"),
    ...(anchored
      ? { trustAnchors: { srn: "srn:secret:ext/SIGNING_KEY" } }
      : { open: { because: "Public health endpoint" } }),
  };
}

function runTriage(edges: readonly LabEdge[]) {
  const graph = mkGraph(
    [
      mkNode("srn:svc:edge-a", "svc", "edge-a"),
      mkNode("srn:svc:edge-b", "svc", "edge-b"),
      mkNode("srn:svc:edge-c", "svc", "edge-c"),
      mkNode("srn:svc:edge-d", "svc", "edge-d"),
    ],
    edges,
  );
  const idx = indexGraph(graph);
  const reach = walk(idx, {
    root: null,
    dir: "out",
    depth: 0,
    kinds: new Set<NodeKind>(["svc"]),
    types: new Set<EdgeType>(["calls"]),
  });
  if (reach === null) throw new Error("Whole-estate walk returned null");
  const scene = sceneOf(idx, reach, false, new Set());
  return answer("triage", { idx, scene, target: null });
}

function runGovern(nodes: readonly LabNode[], edges: readonly LabEdge[]) {
  const graph = mkGraph(nodes, edges);
  const idx = indexGraph(graph);
  const reach = walk(idx, {
    root: null,
    dir: "out",
    depth: 0,
    kinds: new Set<NodeKind>(["svc"]),
    types: new Set<EdgeType>(["calls"]),
  });
  if (reach === null) throw new Error("Whole-estate walk returned null");
  const scene = sceneOf(idx, reach, false, new Set());
  const rows = answer("govern", { idx, scene, target: null }).flatMap((section) => section.rows);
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

describe("graph-lab singular subject-verb agreement", () => {
  // admits: algorithmic: runtime singular-vs-plural subject-verb branching for cut seam and stranded node counts in formatWhatIfOutcome cannot be proven by types or lint.
  test("formatWhatIfOutcome conjugates seam close/closes and node is/are for zero, singular, and plural counts", () => {
    expect(formatWhatIfOutcome({ cut: ["e-1"], lost: [] })).toBe("1 seam closes; everything is still reached.");
    expect(formatWhatIfOutcome({ cut: ["e-1"], lost: ["n-1"] })).toBe("1 seam closes; 1 node is no longer reached.");
    expect(formatWhatIfOutcome({ cut: ["e-1"], lost: ["n-1", "n-2"] })).toBe("1 seam closes; 2 nodes are no longer reached.");
    expect(formatWhatIfOutcome({ cut: ["e-1", "e-2"], lost: [] })).toBe("2 seams close; everything is still reached.");
    expect(formatWhatIfOutcome({ cut: ["e-1", "e-2"], lost: ["n-1"] })).toBe("2 seams close; 1 node is no longer reached.");
    expect(formatWhatIfOutcome({ cut: ["e-1", "e-2"], lost: ["n-1", "n-2"] })).toBe("2 seams close; 2 nodes are no longer reached.");
    expect(formatWhatIfOutcome({ cut: [], lost: [] })).toBe("0 seams close; everything is still reached.");
  });

  // admits: algorithmic: runtime singular-vs-plural subject-verb agreement on calls.length === 1 vs calls.length > 1 in triageLens cannot be proven by types or lint.
  test("triageLens all-pass row agrees in number for singular and plural passing calls seams", () => {
    const empty = runTriage([]);
    expect(empty[0]?.rows).toEqual([]);
    expect(empty[0]?.note).toBe("No calls seams in view to triage.");

    const oneOpen = runTriage([passingCall("e-1", "srn:svc:edge-a", "srn:svc:edge-b", false)]);
    expect(oneOpen[0]?.rows[0]?.id).toBe("triage:ok");
    expect(oneOpen[0]?.rows[0]?.text).toBe("1 calls seam passes trust-anchor checks");

    const oneAnchored = runTriage([passingCall("e-1a", "srn:svc:edge-a", "srn:svc:edge-b", true)]);
    expect(oneAnchored[0]?.rows[0]?.id).toBe("triage:ok");
    expect(oneAnchored[0]?.rows[0]?.text).toBe("1 calls seam passes trust-anchor checks");

    const two = runTriage([
      passingCall("e-1", "srn:svc:edge-a", "srn:svc:edge-b", false),
      passingCall("e-2", "srn:svc:edge-b", "srn:svc:edge-c", true),
    ]);
    expect(two[0]?.rows[0]?.id).toBe("triage:ok");
    expect(two[0]?.rows[0]?.text).toBe("All 2 calls seams pass trust-anchor checks");

    const three = runTriage([
      passingCall("e-1", "srn:svc:edge-a", "srn:svc:edge-b", false),
      passingCall("e-2", "srn:svc:edge-b", "srn:svc:edge-c", true),
      passingCall("e-3", "srn:svc:edge-c", "srn:svc:edge-d", false),
    ]);
    expect(three[0]?.rows[0]?.id).toBe("triage:ok");
    expect(three[0]?.rows[0]?.text).toBe("All 3 calls seams pass trust-anchor checks");
  });
});

describe("graph-lab singular noun pluralization", () => {
  // admits: algorithmic: runtime singular-vs-plural noun inflection on calls.length === 1 vs > 1 and nodes.length === 1 vs > 1 in govern() cannot be proven by types or lint.
  test("govern lens pluralizes total calls seam and node counts for singular and plural views", () => {
    const a = mkNode("srn:svc:edge-a", "svc", "edge-a");
    const b = mkNode("srn:svc:edge-b", "svc", "edge-b");
    const c = mkNode("srn:svc:edge-c", "svc", "edge-c");

    const oneNodeNoCalls = runGovern([a], []);
    expect(oneNodeNoCalls.has("unanchored")).toBe(false);
    expect(oneNodeNoCalls.get("site")?.detail).toBe("1 node in view; derived or scrubbed nodes omit source paths.");

    const twoNodesOneCall = runGovern([a, b], [mkEdge("e-1", a.id, b.id, "calls", "https")]);
    expect(twoNodesOneCall.get("unanchored")?.detail).toBe("1 total calls seam in view.");
    expect(twoNodesOneCall.get("site")?.detail).toBe("2 nodes in view; derived or scrubbed nodes omit source paths.");

    const oneNodeOneCall = runGovern([a], [mkEdge("e-self", a.id, a.id, "calls", "https")]);
    expect(oneNodeOneCall.get("unanchored")?.detail).toBe("1 total calls seam in view.");
    expect(oneNodeOneCall.get("site")?.detail).toBe("1 node in view; derived or scrubbed nodes omit source paths.");

    const threeNodesTwoCalls = runGovern(
      [a, b, c],
      [mkEdge("e-1", a.id, b.id, "calls", "https"), mkEdge("e-2", b.id, c.id, "calls", "https")],
    );
    expect(threeNodesTwoCalls.get("unanchored")?.detail).toBe("2 total calls seams in view.");
    expect(threeNodesTwoCalls.get("site")?.detail).toBe("3 nodes in view; derived or scrubbed nodes omit source paths.");
  });

  // admits: algorithmic: runtime irregular singular-vs-plural inflection (1 lens vs 0/N lenses) in formatAskLensHeader cannot be proven by types or lint.
  test("formatAskLensHeader pluralizes lens count for zero, singular, and plural lens lists", () => {
    expect(formatAskLensHeader("govern", 0)).toBe("Ask · Unstated (0 lenses)");
    expect(formatAskLensHeader("govern", 1)).toBe("Ask · Unstated (1 lens)");
    expect(formatAskLensHeader("relies", 1)).toBe("Ask · Overview (1 lens)");
    expect(formatAskLensHeader("govern", 2)).toBe("Ask · Unstated (2 lenses)");
    expect(formatAskLensHeader("relies", 13)).toBe("Ask · Overview (13 lenses)");
  });

  // admits: algorithmic: runtime singular-vs-plural count-noun branching in formatContextTrayShown and formatContextTrayAllNodes for 0, 1, and N > 1 across seam-map, mixed, and all-shown modes cannot be proven by types or lint.
  test("ContextTray shown and all-nodes summaries inflect singular vs plural counts across seam-map, mixed, and all-shown modes", () => {
    expect(formatContextTrayShown(0, true)).toBe("0 services");
    expect(formatContextTrayShown(1, true)).toBe("1 service");
    expect(formatContextTrayShown(2, true)).toBe("2 services");
    expect(formatContextTrayShown(7, true)).toBe("7 services");

    expect(formatContextTrayShown(0, false)).toBe("0 shown");
    expect(formatContextTrayShown(1, false)).toBe("1 shown");
    expect(formatContextTrayShown(29, false)).toBe("29 shown");

    expect(formatContextTrayAllNodes(0)).toBe("All 0 nodes");
    expect(formatContextTrayAllNodes(1)).toBe("1 node");
    expect(formatContextTrayAllNodes(2)).toBe("All 2 nodes");
    expect(formatContextTrayAllNodes(45)).toBe("All 45 nodes");
  });

  // admits: algorithmic: runtime singular-vs-plural noun inflection across all 8 NODE_KINDS (including flag -> gate/gates) for 0, 1, and N > 1 in formatWithheldKindTitle cannot be proven by types or lint.
  test("formatWithheldKindTitle inflects singular KIND_WORD vs plural KIND_PLURAL across all NODE_KINDS", () => {
    const cases: Readonly<Record<NodeKind, readonly [string, string]>> = {
      svc: ["service", "services"],
      door: ["door", "doors"],
      res: ["resource", "resources"],
      obj: ["object", "objects"],
      wire: ["wire", "wires"],
      secret: ["secret", "secrets"],
      flag: ["gate", "gates"],
      config: ["config", "configs"],
    };

    expect(new Set(Object.keys(cases))).toEqual(new Set(NODE_KINDS));

    for (const kind of NODE_KINDS) {
      const [one, many] = cases[kind];
      expect(formatWithheldKindTitle(kind, 0)).toBe(`Show 0 ${many}`);
      expect(formatWithheldKindTitle(kind, 1)).toBe(`Show 1 ${one}`);
      expect(formatWithheldKindTitle(kind, 2)).toBe(`Show 2 ${many}`);
    }
  });

  // admits: algorithmic: runtime singular-vs-plural inflection on folded fan secret counts (0, 1, N > 1) in formatFoldedSecretBadge cannot be proven by types or lint.
  test("formatFoldedSecretBadge pluralizes folded secret counts for zero, singular, and plural fans", () => {
    expect(formatFoldedSecretBadge(0)).toBe("· 0 secrets");
    expect(formatFoldedSecretBadge(1)).toBe("· 1 secret");
    expect(formatFoldedSecretBadge(2)).toBe("· 2 secrets");
    expect(formatFoldedSecretBadge(3)).toBe("· 3 secrets");
    expect(formatFoldedSecretBadge(5)).toBe("· 5 secrets");
  });

  // admits: algorithmic: runtime zero-omission and singular-vs-plural inflection (0, 1, N > 1 secrets) in formatCustodyReadsHeader cannot be proven by types or lint.
  test("formatCustodyReadsHeader omits secret suffix at zero and inflects singular vs plural secret counts", () => {
    expect(formatCustodyReadsHeader(2, 0)).toBe("Reads custody & config · 2");
    expect(formatCustodyReadsHeader(2, 1)).toBe("Reads custody & config · 2 (1 secret)");
    expect(formatCustodyReadsHeader(4, 2)).toBe("Reads custody & config · 4 (2 secrets)");
    expect(formatCustodyReadsHeader(3, 3)).toBe("Reads custody & config · 3 (3 secrets)");
  });

  // admits: algorithmic: runtime independent singular-vs-plural inflection across both service and door counts (0, 1, N > 1 matrix) in formatForwardReachSummary cannot be proven by types or lint.
  test("formatForwardReachSummary pluralizes both service and door counts across zero, singular, and plural combinations", () => {
    expect(formatForwardReachSummary(0, 0)).toBe("Forward reach · 0 services · 0 doors");
    expect(formatForwardReachSummary(0, 1)).toBe("Forward reach · 0 services · 1 door");
    expect(formatForwardReachSummary(0, 2)).toBe("Forward reach · 0 services · 2 doors");
    expect(formatForwardReachSummary(1, 0)).toBe("Forward reach · 1 service · 0 doors");
    expect(formatForwardReachSummary(1, 1)).toBe("Forward reach · 1 service · 1 door");
    expect(formatForwardReachSummary(1, 2)).toBe("Forward reach · 1 service · 2 doors");
    expect(formatForwardReachSummary(2, 0)).toBe("Forward reach · 2 services · 0 doors");
    expect(formatForwardReachSummary(5, 2)).toBe("Forward reach · 5 services · 2 doors");
  });

  // admits: algorithmic: runtime singular-vs-plural seam-count inflection across 0, 1, 2, and 3 anchored calls seams for secret and external-resource trust roots in trustLens cannot be proven by types or lint.
  test("trustLens trust root rows format anchored seam counts with explicit singular and plural seam units", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:edge-a", "svc", "edge-a"),
        mkNode("srn:svc:edge-b", "svc", "edge-b"),
        mkNode("srn:svc:edge-c", "svc", "edge-c"),
        mkNode("srn:svc:edge-d", "svc", "edge-d"),
        mkNode("srn:secret:ext/KEY_ZERO", "secret", "KEY_ZERO"),
        mkNode("srn:secret:ext/KEY_ONE", "secret", "KEY_ONE"),
        { ...mkNode("srn:res:vendor/jwks-two", "res", "jwks-two"), probe: "jwks", observed: true },
        mkNode("srn:secret:core/KEY_THREE", "secret", "KEY_THREE"),
        {
          ...mkNode("srn:obj:core/Order", "obj", "Order"),
          states: { verified: { kind: "minted", independent: true } },
        },
      ],
      [
        // Hold KEY_ZERO and KEY_THREE in estate to cover both unanchored secret custody and self-forgeable alarm rows.
        mkEdge("e-read-zero", "srn:svc:edge-a", "srn:secret:ext/KEY_ZERO", "reads"),
        mkEdge("e-read-three", "srn:svc:edge-a", "srn:secret:core/KEY_THREE", "reads"),
        // 1 anchored seam on KEY_ONE
        { ...mkEdge("e-one-1", "srn:svc:edge-a", "srn:svc:edge-b", "calls", "https"), trustAnchors: { srn: "srn:secret:ext/KEY_ONE" } },
        // 2 anchored seams on probed resource jwks-two
        { ...mkEdge("e-two-1", "srn:svc:edge-a", "srn:svc:edge-c", "calls", "https"), trustAnchors: { srn: "srn:res:vendor/jwks-two" } },
        { ...mkEdge("e-two-2", "srn:svc:edge-b", "srn:svc:edge-c", "calls", "https"), trustAnchors: { srn: "srn:res:vendor/jwks-two" } },
        // 3 anchored seams on self-forgeable secret KEY_THREE
        {
          ...mkEdge("e-three-1", "srn:svc:edge-a", "srn:svc:edge-d", "calls", "https"),
          out: ["srn:obj:core/Order#verified"],
          trustAnchors: { srn: "srn:secret:core/KEY_THREE" },
        },
        { ...mkEdge("e-three-2", "srn:svc:edge-b", "srn:svc:edge-d", "calls", "https"), trustAnchors: { srn: "srn:secret:core/KEY_THREE" } },
        { ...mkEdge("e-three-3", "srn:svc:edge-c", "srn:svc:edge-d", "calls", "https"), trustAnchors: { srn: "srn:secret:core/KEY_THREE" } },
      ],
    );
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set<NodeKind>(["svc", "secret", "res", "obj"]),
      types: new Set<EdgeType>(["calls", "reads"]),
    });
    if (reach === null) throw new Error("Whole-estate walk returned null");
    const scene = sceneOf(idx, reach, false, new Set());
    const sections = answer("trust", { idx, scene, target: null });
    const rootSection = sections.find((section) => section.heading?.startsWith("Trust roots"));
    expect(rootSection).toBeDefined();

    const byId = new Map((rootSection?.rows ?? []).map((row) => [row.id, row]));
    expect(byId.size).toBe(4);
    expect(byId.get("trust:root:srn:secret:ext/KEY_ZERO")?.figure).toBe("0 seams");
    expect(byId.get("trust:root:srn:secret:ext/KEY_ONE")?.figure).toBe("1 seam");
    expect(byId.get("trust:root:srn:res:vendor/jwks-two")?.figure).toBe("2 seams");
    expect(byId.get("trust:root:srn:secret:core/KEY_THREE")?.figure).toBe("3 seams");

    for (const row of rootSection?.rows ?? []) {
      expect(row.figure).toMatch(/^\d+ seams?$/);
      expect(row.figure).not.toMatch(/^\d+s$/);
    }
  });

  // admits: algorithmic: runtime singular-vs-plural state-count inflection and zero-state omission across undefined, empty {}, 1, 2, and 3 declared states in objectsLens cannot be proven by TypeScript types or ast-grep.
  test("objectsLens object rows format declared state counts with explicit singular and plural state units", () => {
    const graph = mkGraph(
      [
        mkNode("srn:obj:core/Draft", "obj", "Draft"),
        { ...mkNode("srn:obj:core/EmptyMap", "obj", "EmptyMap"), states: {} },
        {
          ...mkNode("srn:obj:core/Token", "obj", "Token"),
          states: { active: { kind: "entry" } },
        },
        {
          ...mkNode("srn:obj:core/Order", "obj", "Order"),
          alias: "CustomerOrder",
          states: {
            pending: { kind: "entry" },
            verified: { kind: "minted", independent: true },
          },
        },
        {
          ...mkNode("srn:obj:core/Settlement", "obj", "Settlement"),
          states: {
            queued: { kind: "entry" },
            authorized: { kind: "minted" },
            settled: { kind: "minted", terminal: true },
          },
        },
      ],
      [],
    );
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set<NodeKind>(["obj"]),
      types: new Set<EdgeType>(["calls"]),
    });
    if (reach === null) throw new Error("Whole-estate walk returned null");
    const scene = sceneOf(idx, reach, false, new Set());
    const sections = answer("objects", { idx, scene, target: null });
    const objSection = sections.find((section) => section.heading?.startsWith("Objects & principal states"));
    expect(objSection?.heading).toBe("Objects & principal states · 5");

    const byId = new Map((objSection?.rows ?? []).map((row) => [row.id, row]));
    expect(byId.size).toBe(5);
    expect(byId.get("obj:srn:obj:core/Draft")?.figure).toBeUndefined();
    expect(byId.get("obj:srn:obj:core/Draft")?.detail).toBe("core · no states map");
    expect(byId.get("obj:srn:obj:core/EmptyMap")?.figure).toBeUndefined();
    expect(byId.get("obj:srn:obj:core/EmptyMap")?.detail).toBe("core · no states map");
    expect(byId.get("obj:srn:obj:core/Token")?.figure).toBe("1 state");
    expect(byId.get("obj:srn:obj:core/Order")?.text).toBe("CustomerOrder (Order)");
    expect(byId.get("obj:srn:obj:core/Order")?.figure).toBe("2 states");
    expect(byId.get("obj:srn:obj:core/Order")?.tone).toBe("warn");
    expect(byId.get("obj:srn:obj:core/Settlement")?.figure).toBe("3 states");

    for (const row of objSection?.rows ?? []) {
      if (row.figure !== undefined) {
        expect(row.figure).toMatch(/^\d+ states?$/);
        expect(row.figure).not.toMatch(/^\d+\s*st$/);
      }
    }
  });
});

describe("graph-lab touch and overlay AskPanel lens notes", () => {
  // admits: algorithmic: runtime branching across all 13 QUESTION_IDS lens builders (unrooted, rooted, targeted/untargeted, empty vs populated) and resolveSectionNote fallback logic cannot be proven by TypeScript types or ast-grep.
  test("resolveSectionNote and all 13 Ask lenses adapt hover and mouse-specific notes for touch/overlay viewports while preserving desktop hover guidance", () => {
    expect(HOVER_PREVIEW_MEDIA).toBe("(min-width: 64rem) and (hover: hover)");
    expect(resolveSectionNote({ note: "Hover a row.", touchNote: "Select a row." }, true)).toBe("Hover a row.");
    expect(resolveSectionNote({ note: "Hover a row.", touchNote: "Select a row." }, false)).toBe("Select a row.");
    expect(resolveSectionNote({ note: "Static note." }, true)).toBe("Static note.");
    expect(resolveSectionNote({ note: "Static note." }, false)).toBe("Static note.");
    expect(resolveSectionNote({ touchNote: "Touch only." }, true)).toBeUndefined();
    expect(resolveSectionNote({ touchNote: "Touch only." }, false)).toBe("Touch only.");
    expect(resolveSectionNote({}, true)).toBeUndefined();
    expect(resolveSectionNote({}, false)).toBeUndefined();

    // Rich topology covering doors, secrets, objects, guard flags, unanchored calls, and a SPOF seam stranding 2+ nodes.
    const graph = mkGraph(
      [
        { ...mkNode("srn:door:edge/public", "door", "edge/public"), exposure: "public" },
        mkNode("srn:svc:edge-gateway", "svc", "edge-gateway"),
        mkNode("srn:svc:auth-broker", "svc", "auth-broker"),
        mkNode("srn:svc:checkout-api", "svc", "checkout-api"),
        mkNode("srn:svc:ledger-worker", "svc", "ledger-worker"),
        mkNode("srn:svc:audit-sink", "svc", "audit-sink"),
        mkNode("srn:secret:core/JWT_KEY", "secret", "JWT_KEY"),
        { ...mkNode("srn:obj:core/Order", "obj", "Order"), states: { created: { kind: "minted" } } },
        mkNode("srn:flag:checkout_v2", "flag", "checkout_v2"),
      ],
      [
        { ...mkEdge("e-door-edge", "srn:door:edge/public", "srn:svc:edge-gateway", "calls", "https"), trustAnchors: { srn: "srn:secret:core/JWT_KEY" } },
        { ...mkEdge("e-edge-auth", "srn:svc:edge-gateway", "srn:svc:auth-broker", "calls", "service-binding"), guards: ["srn:flag:checkout_v2"] },
        mkEdge("e-auth-checkout", "srn:svc:auth-broker", "srn:svc:checkout-api", "calls", "service-binding"),
        mkEdge("e-checkout-ledger", "srn:svc:checkout-api", "srn:svc:ledger-worker", "calls", "queue"),
        mkEdge("e-checkout-audit", "srn:svc:checkout-api", "srn:svc:audit-sink", "calls", "queue"),
        mkEdge("e-auth-jwt", "srn:svc:auth-broker", "srn:secret:core/JWT_KEY", "reads"),
      ],
    );
    const idx = indexGraph(graph);
    const allKinds = new Set<NodeKind>(NODE_KINDS);
    const allTypes = new Set<EdgeType>(EDGE_TYPES);
    const unrooted = sceneOf(idx, walk(idx, { root: null, dir: "out", depth: 0, kinds: allKinds, types: allTypes })!, false, new Set());
    const rooted = sceneOf(idx, walk(idx, { root: "srn:svc:edge-gateway", dir: "out", depth: 4, kinds: allKinds, types: allTypes })!, false, new Set());

    const configs = [
      { scene: unrooted, target: null },
      { scene: rooted, target: null },
      { scene: rooted, target: "srn:svc:ledger-worker" },
    ] as const;

    const pointerVerb = /\b(hover|double-click|click)\b/i;
    const exercised = new Set<QuestionId>();

    for (const q of QUESTION_IDS) {
      exercised.add(q);
      for (const cfg of configs) {
        for (const section of answer(q, { idx, scene: cfg.scene, target: cfg.target })) {
          const touchText = resolveSectionNote(section, false);
          if (touchText !== undefined) expect(touchText).not.toMatch(pointerVerb);
          if (section.heading !== undefined) expect(section.heading).not.toMatch(pointerVerb);
          if (section.note !== undefined && pointerVerb.test(section.note)) {
            expect(section.touchNote).toBeDefined();
          }
        }
      }
    }
    expect(exercised).toEqual(new Set(QUESTION_IDS));

    // All 5 hover lenses preserve desktop hover guidance while adapting cleanly for touch/overlay viewports.
    const govern = answer("govern", { idx, scene: unrooted, target: null })[0]!;
    expect(resolveSectionNote(govern, true)).toBe("Hover a row to highlight the affected nodes and seams.");
    expect(resolveSectionNote(govern, false)).toBe("Select a row to highlight the affected nodes and seams on the graph.");

    const spofSeams = answer("spof", { idx, scene: rooted, target: null }).find((s) => s.heading === "Seams")!;
    expect(resolveSectionNote(spofSeams, true)).toBe("Hover to preview the cut.");
    expect(resolveSectionNote(spofSeams, false)).toBe("Select a seam to show the cut on the graph.");

    const trustRoots = answer("trust", { idx, scene: unrooted, target: null }).find((s) => s.heading?.startsWith("Trust roots"))!;
    expect(resolveSectionNote(trustRoots, true)).toBe("Hover a root to light its full forward blast radius.");
    expect(resolveSectionNote(trustRoots, false)).toBe("Select a root to view its full forward blast radius.");

    const secretBlast = answer("secrets", { idx, scene: unrooted, target: null }).find((s) => s.heading?.startsWith("Each secret"))!;
    expect(resolveSectionNote(secretBlast, true)).toBe("Hover a secret to highlight its reads custodians and forward calls blast radius.");
    expect(resolveSectionNote(secretBlast, false)).toBe("Select a secret to inspect its reads custodians and forward calls blast radius.");

    const reachExternal = answer("reach", { idx, scene: rooted, target: null }).find((s) => s.heading?.startsWith("External"))!;
    expect(resolveSectionNote(reachExternal, true)).toBe("Hover a door to light its forward calls path.");
    expect(resolveSectionNote(reachExternal, false)).toBe("Select a door to inspect it and light its forward calls path.");
  });
});

describe("graph-lab breakable identifier segmentation", () => {
  // admits: algorithmic: regex delimiter-boundary branching across standalone vs multi-word inputs, consecutive underscores, leading/trailing delimiters, numeric :line preservation, and >= 16 multi-word threshold cannot be proven by TypeScript types or ast-grep.
  test("splitBreakable segments standalone underscore, slash, and SRN-colon identifiers while preserving line numbers, edge delimiters, and short multi-word prose tokens", () => {
    const cases: readonly (readonly [string, readonly string[]])[] = [
      ["", [""]],
      ["auth-broker", ["auth-broker"]],
      ["JWT_SIGNING_PRIVATE_KEY", ["JWT_", "SIGNING_", "PRIVATE_", "KEY"]],
      ["LEDGER_SIGNING_KEY", ["LEDGER_", "SIGNING_", "KEY"]],
      ["WEBHOOK_HMAC_KEY", ["WEBHOOK_", "HMAC_", "KEY"]],
      ["checkout_v2", ["checkout_", "v2"]],
      ["edge-gateway/public", ["edge-gateway/", "public"]],
      ["srn:secret:JWT_SIGNING_PRIVATE_KEY", ["srn:", "secret:", "JWT_", "SIGNING_", "PRIVATE_", "KEY"]],
      ["packages/api/src/auth_key.ts:42#JWT_SIGNING_KEY", ["packages/", "api/", "src/", "auth_", "key.ts:42#JWT_", "SIGNING_", "KEY"]],
      ["_PRIVATE", ["_PRIVATE"]],
      ["KEY_", ["KEY_"]],
      ["__dunder__", ["__dunder__"]],
      ["FOO__BAR", ["FOO__", "BAR"]],
      ["/etc/hosts", ["/etc/", "hosts"]],
      ["https://example.com/v1/keys", ["https://", "example.com/", "v1/", "keys"]],
      // Multi-word prose keeps short underscore/slash tokens intact while splitting long embedded identifiers.
      ["Calls without trust_anchors or open.because", ["Calls without trust_anchors or open.because"]],
      ["Open: Public browser storefront", ["Open: Public browser storefront"]],
      ["auth-broker → JWT_SIGNING_PRIVATE_KEY", ["auth-broker → JWT_", "SIGNING_", "PRIVATE_", "KEY"]],
      ["edge-gateway / edge-gateway/public", ["edge-gateway / edge-gateway/", "public"]],
      ["Who calls or reads JWT_SIGNING_PRIVATE_KEY?", ["Who calls or reads JWT_", "SIGNING_", "PRIVATE_", "KEY?"]],
    ];

    for (const [input, expected] of cases) {
      const actual = splitBreakable(input);
      expect(actual).toEqual(expected);
      expect(actual.join("")).toBe(input);
    }
  });
});

function shiftedItems(heights: readonly number[], scrollTop: number): readonly AskMenuItemMetric[] {
  let cursor = 6;
  return heights.map((height) => {
    const item = { top: cursor - scrollTop, bottom: cursor + height - scrollTop };
    cursor += height + 2;
    return item;
  });
}

describe("graph-lab AskLensMenu scroll affordance state and grammar", () => {
  // admits: algorithmic: viewport-relative item partition arithmetic, edge clamping, and singular-vs-plural footer formatting across scroll states cannot be proven by TypeScript types or ast-grep.
  test("computeMenuScrollState, formatAskMenuScrollHint, and formatAskMenuVisibleRange cover non-overflow, top/mid/near-bottom/bottom scroll partitions, and singular/plural lens grammar", () => {
    const heights12 = [33, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54] as const;
    const totalHeight12 = 6 + heights12.reduce((sum, h) => sum + h, 0) + (heights12.length - 1) * 2 + 6;
    const clientHeight = 240;

    // 1. Empty and zero-height (pre-layout) lists never claim overflow.
    const empty = computeMenuScrollState({ scrollTop: 0, clientHeight: 240, scrollHeight: 12, items: [] });
    expect(empty.overflows).toBe(false);
    expect(formatAskMenuScrollHint(empty)).toBeNull();
    expect(formatAskMenuVisibleRange(empty)).toBe("");

    const unlaidOut = computeMenuScrollState({ scrollTop: 0, clientHeight: 0, scrollHeight: 500, items: shiftedItems(heights12, 0) });
    expect(unlaidOut.overflows).toBe(false);
    expect(formatAskMenuScrollHint(unlaidOut)).toBeNull();

    // 2. Short list fitting cleanly within viewport hides fades and footer.
    const fits = computeMenuScrollState({
      scrollTop: 0,
      clientHeight: 240,
      scrollHeight: 160,
      items: shiftedItems([33, 54, 54], 0),
    });
    expect(fits).toEqual({
      overflows: false,
      canScrollUp: false,
      canScrollDown: false,
      aboveCount: 0,
      visibleStart: 1,
      visibleEnd: 3,
      belowCount: 0,
      total: 3,
    });
    expect(formatAskMenuScrollHint(fits)).toBeNull();
    expect(formatAskMenuVisibleRange(fits)).toBe("1\u20133 of 3");

    // 3. Top of 12-lens list: 5 items intersecting (4 full + 5th peeking 31px), 7 hidden below.
    const atTop = computeMenuScrollState({
      scrollTop: 0,
      clientHeight,
      scrollHeight: totalHeight12,
      items: shiftedItems(heights12, 0),
    });
    expect(atTop).toEqual({
      overflows: true,
      canScrollUp: false,
      canScrollDown: true,
      aboveCount: 0,
      visibleStart: 1,
      visibleEnd: 5,
      belowCount: 7,
      total: 12,
    });
    expect(atTop.aboveCount + (atTop.visibleEnd - atTop.visibleStart + 1) + atTop.belowCount).toBe(12);
    expect(formatAskMenuScrollHint(atTop)).toBe("Scroll · 7 more lenses");
    expect(formatAskMenuVisibleRange(atTop)).toBe("1\u20135 of 12");

    // 4. Mid-scroll: both fades active and exact partition preserved.
    const mid = computeMenuScrollState({
      scrollTop: 150,
      clientHeight,
      scrollHeight: totalHeight12,
      items: shiftedItems(heights12, 150),
    });
    expect(mid.overflows).toBe(true);
    expect(mid.canScrollUp).toBe(true);
    expect(mid.canScrollDown).toBe(true);
    expect(mid.aboveCount).toBeGreaterThan(0);
    expect(mid.belowCount).toBeGreaterThan(0);
    expect(mid.aboveCount + (mid.visibleEnd - mid.visibleStart + 1) + mid.belowCount).toBe(12);
    expect(formatAskMenuScrollHint(mid)).toBe(`Scroll · ${mid.belowCount} more lenses`);

    // 5. Singular belowCount (exactly 1 lens hidden below).
    const oneBelow = computeMenuScrollState({
      scrollTop: totalHeight12 - clientHeight - 60,
      clientHeight,
      scrollHeight: totalHeight12,
      items: shiftedItems(heights12, totalHeight12 - clientHeight - 60),
    });
    expect(oneBelow.canScrollDown).toBe(true);
    expect(oneBelow.belowCount).toBe(1);
    expect(formatAskMenuScrollHint(oneBelow)).toBe("Scroll · 1 more lens");

    // 6. Near-bottom clipped tail (last item partially visible, belowCount === 0 while canScrollDown === true).
    const nearBottom = computeMenuScrollState({
      scrollTop: totalHeight12 - clientHeight - 15,
      clientHeight,
      scrollHeight: totalHeight12,
      items: shiftedItems(heights12, totalHeight12 - clientHeight - 15),
    });
    expect(nearBottom.canScrollDown).toBe(true);
    expect(nearBottom.belowCount).toBe(0);
    expect(formatAskMenuScrollHint(nearBottom)).toBe("Scroll for more");

    // 7. At bottom: bottom fade clears, top fade active, 4 bottom 54px items fit cleanly (9-12) while 8 sit above.
    const atBottom = computeMenuScrollState({
      scrollTop: totalHeight12 - clientHeight,
      clientHeight,
      scrollHeight: totalHeight12,
      items: shiftedItems(heights12, totalHeight12 - clientHeight),
    });
    expect(atBottom.canScrollUp).toBe(true);
    expect(atBottom.canScrollDown).toBe(false);
    expect(atBottom.belowCount).toBe(0);
    expect(atBottom.aboveCount).toBe(8);
    expect(atBottom.visibleEnd).toBe(12);
    expect(atBottom.aboveCount + (atBottom.visibleEnd - atBottom.visibleStart + 1) + atBottom.belowCount).toBe(12);
    expect(formatAskMenuScrollHint(atBottom)).toBe("Scroll up · 8 lenses");
    expect(formatAskMenuVisibleRange(atBottom)).toBe("9\u201312 of 12");

    // 8. Singular aboveCount (1 lens above at scroll end) and clipped-top-only fallback.
    const oneAbove = computeMenuScrollState({
      scrollTop: 50,
      clientHeight: 200,
      scrollHeight: 250,
      items: shiftedItems([40, 60, 60, 60], 50),
    });
    expect(oneAbove.canScrollUp).toBe(true);
    expect(oneAbove.canScrollDown).toBe(false);
    expect(oneAbove.aboveCount).toBe(1);
    expect(formatAskMenuScrollHint(oneAbove)).toBe("Scroll up · 1 lens");

    const clippedTopOnly = computeMenuScrollState({
      scrollTop: 20,
      clientHeight: 200,
      scrollHeight: 220,
      items: shiftedItems([50, 50, 50, 50], 20),
    });
    expect(clippedTopOnly.canScrollUp).toBe(true);
    expect(clippedTopOnly.canScrollDown).toBe(false);
    expect(clippedTopOnly.aboveCount).toBe(0);
    expect(formatAskMenuScrollHint(clippedTopOnly)).toBe("Scroll up");

    // 9. Single visible item in a very short viewport formats without redundant en-dash.
    const singleVisible = computeMenuScrollState({
      scrollTop: 0,
      clientHeight: 36,
      scrollHeight: 100,
      items: [
        { top: 4, bottom: 32 },
        { top: 34, bottom: 64 },
      ],
    });
    expect(singleVisible.visibleStart).toBe(1);
    expect(singleVisible.visibleEnd).toBe(1);
    expect(formatAskMenuVisibleRange(singleVisible)).toBe("1 of 2");
  });
});

function packedJumpItems(count: number, rowHeight: number, scrollTop: number, pad = 4): readonly AskMenuItemMetric[] {
  return Array.from({ length: count }, (_, i) => {
    const start = pad + i * rowHeight;
    return { top: start - scrollTop, bottom: start + rowHeight - scrollTop };
  });
}

describe("graph-lab JumpResultsMenu scroll affordance state and grammar", () => {
  // admits: algorithmic: viewport-relative item partition arithmetic, edge clamping, and singular-vs-plural result/results scroll-hint formatting across overflow boundaries cannot be proven by TypeScript types or ast-grep.
  test("formatJumpMenuScrollHint and computeMenuScrollState cover 15-item CommandJump top, mid, singular, near-bottom, bottom, clipped-top, and filtered non-overflow partitions", () => {
    const rowHeight = 29;
    const totalHeight15 = 4 + 15 * rowHeight + 4;
    const clientHeight = 320;

    // 1. Filtered short list (3 items) fits without overflow and hides the scroll hint.
    const filtered = computeMenuScrollState({
      scrollTop: 0,
      clientHeight: 95,
      scrollHeight: 95,
      items: packedJumpItems(3, rowHeight, 0),
    });
    expect(filtered.overflows).toBe(false);
    expect(formatJumpMenuScrollHint(filtered)).toBeNull();
    expect(formatMenuVisibleRange(filtered)).toBe("1\u20133 of 3");

    // 2. Top of 15-item list: 11 visible, 4 below.
    const atTop = computeMenuScrollState({
      scrollTop: 0,
      clientHeight,
      scrollHeight: totalHeight15,
      items: packedJumpItems(15, rowHeight, 0),
    });
    expect(atTop.overflows).toBe(true);
    expect(atTop.canScrollUp).toBe(false);
    expect(atTop.canScrollDown).toBe(true);
    expect(atTop.aboveCount).toBe(0);
    expect(atTop.belowCount).toBe(4);
    expect(formatJumpMenuScrollHint(atTop)).toBe("Scroll · 4 more results");
    expect(formatMenuVisibleRange(atTop)).toBe("1\u201311 of 15");

    // 3. Mid-scroll: both fades active and partition sums to 15.
    const mid = computeMenuScrollState({
      scrollTop: 60,
      clientHeight,
      scrollHeight: totalHeight15,
      items: packedJumpItems(15, rowHeight, 60),
    });
    expect(mid.canScrollUp).toBe(true);
    expect(mid.canScrollDown).toBe(true);
    expect(mid.aboveCount + (mid.visibleEnd - mid.visibleStart + 1) + mid.belowCount).toBe(15);
    expect(formatJumpMenuScrollHint(mid)).toBe(`Scroll · ${mid.belowCount} more results`);

    // 4. Singular 1 result below and near-bottom clipped tail fallback.
    const oneBelow = computeMenuScrollState({
      scrollTop: totalHeight15 - clientHeight - 25,
      clientHeight,
      scrollHeight: totalHeight15,
      items: packedJumpItems(15, rowHeight, totalHeight15 - clientHeight - 25),
    });
    expect(oneBelow.canScrollDown).toBe(true);
    expect(oneBelow.belowCount).toBe(1);
    expect(formatJumpMenuScrollHint(oneBelow)).toBe("Scroll · 1 more result");

    const nearBottom = computeMenuScrollState({
      scrollTop: totalHeight15 - clientHeight - 10,
      clientHeight,
      scrollHeight: totalHeight15,
      items: packedJumpItems(15, rowHeight, totalHeight15 - clientHeight - 10),
    });
    expect(nearBottom.canScrollDown).toBe(true);
    expect(nearBottom.belowCount).toBe(0);
    expect(formatJumpMenuScrollHint(nearBottom)).toBe("Scroll for more");

    // 5. Scroll end: bottom fade clears, 4 results above.
    const atBottom = computeMenuScrollState({
      scrollTop: totalHeight15 - clientHeight,
      clientHeight,
      scrollHeight: totalHeight15,
      items: packedJumpItems(15, rowHeight, totalHeight15 - clientHeight),
    });
    expect(atBottom.canScrollUp).toBe(true);
    expect(atBottom.canScrollDown).toBe(false);
    expect(atBottom.aboveCount).toBe(4);
    expect(atBottom.belowCount).toBe(0);
    expect(formatJumpMenuScrollHint(atBottom)).toBe("Scroll up · 4 results");
    expect(formatMenuVisibleRange(atBottom)).toBe("5\u201315 of 15");

    // 6. Singular 1 result above and clipped-top-only fallback.
    const oneAbove = computeMenuScrollState({
      scrollTop: 35,
      clientHeight: 120,
      scrollHeight: 155,
      items: packedJumpItems(5, 29, 35),
    });
    expect(oneAbove.canScrollUp).toBe(true);
    expect(oneAbove.canScrollDown).toBe(false);
    expect(oneAbove.aboveCount).toBe(1);
    expect(formatJumpMenuScrollHint(oneAbove)).toBe("Scroll up · 1 result");

    const clippedTopOnly = computeMenuScrollState({
      scrollTop: 10,
      clientHeight: 120,
      scrollHeight: 130,
      items: packedJumpItems(4, 30, 10),
    });
    expect(clippedTopOnly.canScrollUp).toBe(true);
    expect(clippedTopOnly.canScrollDown).toBe(false);
    expect(clippedTopOnly.aboveCount).toBe(0);
    expect(formatJumpMenuScrollHint(clippedTopOnly)).toBe("Scroll up");
  });
});

describe("graph-lab door owner prefix formatting", () => {
  // admits: algorithmic: string-branching logic across slash segment-boundary detection, case-insensitive prefix dedup, self-owned fallback, and whitespace trimming in ownedName cannot be proven by TypeScript types or ast-grep.
  test("ownedName formats owner-qualified node labels without duplicating prefixes across prefixed, bare, multi-segment, boundary-adjacent, case-variant, self-owned, and empty-owner inputs", () => {
    const cases: readonly (readonly [{ readonly owner: string; readonly name: string }, string])[] = [
      [{ owner: "audit-sink", name: "audit-sink/ingest" }, "audit-sink/ingest"],
      [{ owner: "edge-gateway", name: "edge-gateway/public" }, "edge-gateway/public"],
      [{ owner: "checkout-api", name: "checkout-api/orders" }, "checkout-api/orders"],
      [{ owner: "auth-broker", name: "jwks" }, "auth-broker/jwks"],
      [{ owner: "webhook-ingest", name: "billing-hook" }, "webhook-ingest/billing-hook"],
      [{ owner: "audit-sink", name: "audit-sink/v2/ingest" }, "audit-sink/v2/ingest"],
      // Substring owner match without a `/` boundary must still qualify with the owner.
      [{ owner: "audit", name: "audit-sink/ingest" }, "audit/audit-sink/ingest"],
      // Case-insensitive prefix match preserves the original casing of `name`.
      [{ owner: "Audit-Sink", name: "audit-sink/ingest" }, "audit-sink/ingest"],
      [{ owner: "audit-sink", name: "Audit-Sink/Ingest" }, "Audit-Sink/Ingest"],
      // Self-owned fallback (`owner: n.owner ?? n.name`) and blank fields never emit `x/x`, `/x`, or `x/`.
      [{ owner: "audit-sink", name: "audit-sink" }, "audit-sink"],
      [{ owner: "Audit-Sink", name: "audit-sink" }, "audit-sink"],
      [{ owner: "", name: "ingest" }, "ingest"],
      [{ owner: "   ", name: "audit-sink/ingest" }, "audit-sink/ingest"],
      [{ owner: "audit-sink", name: "" }, "audit-sink"],
      [{ owner: " audit-sink ", name: " ingest " }, "audit-sink/ingest"],
    ];

    for (const [node, expected] of cases) {
      expect(ownedName(node)).toBe(expected);
    }
  });

  // admits: integration: real indexGraph + walk + sceneOf + answer pipeline across Custody (secretsLens), Surface (surface), and Reach (doorReach) verifies door formatting across both already-prefixed and bare door names.
  test("secretsLens, surface, and doorReach format both prefixed and unprefixed doors without duplicating owner prefixes", () => {
    const graph = mkGraph(
      [
        { ...mkNode("srn:door:edge-gateway/public", "door", "edge-gateway/public"), owner: "edge-gateway", exposure: "public" },
        { ...mkNode("srn:door:auth-broker/jwks", "door", "jwks"), owner: "auth-broker", exposure: "public" },
        { ...mkNode("srn:door:webhook-ingest/billing", "door", "billing-hook"), owner: "webhook-ingest", exposure: "webhook" },
        { ...mkNode("srn:door:checkout-api/orders", "door", "checkout-api/orders"), owner: "checkout-api", exposure: "binding" },
        { ...mkNode("srn:door:audit-sink/ingest", "door", "audit-sink/ingest"), owner: "audit-sink", exposure: "queue" },
        { ...mkNode("srn:svc:edge-gateway", "svc", "edge-gateway"), owner: "platform" },
        { ...mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"), owner: "platform" },
        { ...mkNode("srn:svc:auth-broker", "svc", "auth-broker"), owner: "identity" },
        { ...mkNode("srn:svc:catalog-api", "svc", "catalog-api"), owner: "commerce" },
        { ...mkNode("srn:svc:checkout-api", "svc", "checkout-api"), owner: "commerce" },
        { ...mkNode("srn:svc:audit-sink", "svc", "audit-sink"), owner: "security" },
        { ...mkNode("srn:secret:LEDGER_SIGNING_KEY", "secret", "LEDGER_SIGNING_KEY"), owner: "finance" },
        { ...mkNode("srn:secret:JWKS_SIGNING_KEY", "secret", "JWKS_SIGNING_KEY"), owner: "identity" },
      ],
      [
        mkEdge("e-pub-gw", "srn:door:edge-gateway/public", "srn:svc:edge-gateway", "calls", "https"),
        mkEdge("e-pub-co", "srn:door:edge-gateway/public", "srn:svc:checkout-api", "calls", "https"),
        mkEdge("e-jwks-auth", "srn:door:auth-broker/jwks", "srn:svc:auth-broker", "calls", "https"),
        mkEdge("e-bill-ing", "srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest", "calls", "https"),
        mkEdge("e-ing-auth", "srn:svc:webhook-ingest", "srn:svc:auth-broker", "calls", "service-binding"),
        mkEdge("e-auth-co", "srn:svc:auth-broker", "srn:svc:checkout-api", "calls", "service-binding"),
        mkEdge("e-co-orders", "srn:svc:checkout-api", "srn:door:checkout-api/orders", "calls", "service-binding"),
        mkEdge("e-cat-audit", "srn:svc:catalog-api", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-cat-key", "srn:svc:catalog-api", "srn:secret:LEDGER_SIGNING_KEY", "reads"),
        mkEdge("e-jwks-key", "srn:door:auth-broker/jwks", "srn:secret:JWKS_SIGNING_KEY", "reads"),
      ],
    );
    const idx = indexGraph(graph);
    const allKinds = new Set<NodeKind>(["svc", "door", "secret"]);
    const allTypes = new Set<EdgeType>(EDGE_TYPES);
    const unrooted = sceneOf(idx, walk(idx, { root: null, dir: "out", depth: 0, kinds: allKinds, types: allTypes })!, false, new Set());
    const rootedCheckout = sceneOf(
      idx,
      walk(idx, { root: "srn:svc:checkout-api", dir: "both", depth: 4, kinds: allKinds, types: allTypes })!,
      false,
      new Set(),
    );

    // Custody lens: already-prefixed door avoids duplication; bare door keeps owner qualification.
    const secretRows = new Map(answer("secrets", { idx, scene: unrooted, target: null }).flatMap((s) => s.rows).map((r) => [r.id, r]));
    expect(secretRows.get("secret:srn:secret:LEDGER_SIGNING_KEY")?.detail).toBe(
      "held by catalog-api · reaches catalog-api, audit-sink/ingest",
    );
    expect(secretRows.get("secret:srn:secret:JWKS_SIGNING_KEY")?.detail).toBe(
      "held by jwks · reaches auth-broker, checkout-api, auth-broker/jwks and 1 more",
    );

    // Surface lens: every door formats as compact `owner/name` with zero duplicated owner prefixes.
    const surfaceRows = answer("surface", { idx, scene: unrooted, target: null }).flatMap((s) => s.rows);
    expect(surfaceRows.map((r) => r.text)).toEqual([
      "auth-broker/jwks",
      "edge-gateway/public",
      "webhook-ingest/billing-hook",
      "checkout-api/orders",
      "audit-sink/ingest",
    ]);

    // Reach lens: external doors reaching checkout-api format consistently with zero duplicated prefixes.
    const reachDoorRows = answer("reach", { idx, scene: rootedCheckout, target: null })
      .flatMap((s) => s.rows)
      .filter((r) => r.id.startsWith("reach:srn:"));
    expect(reachDoorRows.map((r) => r.text)).toEqual([
      "edge-gateway/public",
      "auth-broker/jwks",
      "webhook-ingest/billing-hook",
    ]);
  });
});

describe("graph-lab blast-radius count alignment", () => {
  // admits: algorithmic: set-exclusion count arithmetic over allNodeIds excluding anchorSrn (empty, self-only, duplicate, missing-anchor) and singular/plural anchor-kind inflection across secret and res cannot be proven by TypeScript types or ast-grep.
  test("blastRadiusNodeCount, formatFrameBlastRadiusLabel, and formatFrameBlastRadiusTitle handle empty, singular, plural, duplicate, and resource-anchor cases", () => {
    expect(blastRadiusNodeCount({ anchorSrn: "srn:secret:a/K", allNodeIds: [] })).toBe(0);
    expect(blastRadiusNodeCount({ anchorSrn: "srn:secret:a/K", allNodeIds: ["srn:secret:a/K"] })).toBe(0);
    expect(
      blastRadiusNodeCount({
        anchorSrn: "srn:secret:a/K",
        allNodeIds: ["srn:secret:a/K", "srn:svc:auth-broker"],
      }),
    ).toBe(1);
    expect(
      blastRadiusNodeCount({
        anchorSrn: "srn:secret:a/K",
        allNodeIds: ["srn:secret:a/K", "srn:svc:a", "srn:svc:a", "srn:door:a/public"],
      }),
    ).toBe(2);
    expect(
      blastRadiusNodeCount({
        anchorSrn: "srn:res:a/queue",
        allNodeIds: ["srn:svc:worker", "srn:door:a/ingest"],
      }),
    ).toBe(2);

    expect(formatFrameBlastRadiusLabel(0)).toBe("Frame blast radius (0)");
    expect(formatFrameBlastRadiusLabel(1)).toBe("Frame blast radius (1)");
    expect(formatFrameBlastRadiusLabel(7)).toBe("Frame blast radius (7)");

    expect(formatFrameBlastRadiusTitle("secret", 1)).toBe(
      "Frame this secret and its 1 impacted node on the canvas",
    );
    expect(formatFrameBlastRadiusTitle("secret", 7)).toBe(
      "Frame this secret and its 7 impacted nodes on the canvas",
    );
    expect(formatFrameBlastRadiusTitle("res", 1)).toBe(
      "Frame this resource and its 1 impacted node on the canvas",
    );
    expect(formatFrameBlastRadiusTitle("res", 8)).toBe(
      "Frame this resource and its 8 impacted nodes on the canvas",
    );
  });

  // admits: integration: real indexGraph + walk + sceneOf + answer("secrets") + auditAnchorBlastRadius pipeline verifies cross-surface count alignment across ask-trust.ts and inspector.tsx while preserving anchor-inclusive allNodeIds.
  test("secretsLens Custody row figures and Node Inspector Frame blast radius counts agree across isolated, single-impact, multi-impact, self-forgeable, and resource anchors while preserving anchor-inclusive allNodeIds", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:auth-broker", "svc", "auth-broker"),
        mkNode("srn:svc:checkout-api", "svc", "checkout-api"),
        mkNode("srn:svc:catalog-api", "svc", "catalog-api"),
        mkNode("srn:svc:ledger-worker", "svc", "ledger-worker"),
        mkNode("srn:svc:audit-sink", "svc", "audit-sink"),
        mkNode("srn:door:checkout-api/orders", "door", "checkout-api/orders"),
        mkNode("srn:door:audit-sink/ingest", "door", "audit-sink/ingest"),
        {
          ...mkNode("srn:obj:core/Order", "obj", "Order"),
          states: { verified: { kind: "minted", independent: true } },
        },
        mkNode("srn:secret:ISOLATED_KEY", "secret", "ISOLATED_KEY"),
        mkNode("srn:secret:SOLO_KEY", "secret", "SOLO_KEY"),
        mkNode("srn:secret:JWT_SIGNING_PRIVATE_KEY", "secret", "JWT_SIGNING_PRIVATE_KEY"),
        mkNode("srn:secret:FORGE_KEY", "secret", "FORGE_KEY"),
        mkNode("srn:res:queue/events", "res", "queue/events"),
      ],
      [
        mkEdge("e-solo", "srn:svc:ledger-worker", "srn:secret:SOLO_KEY", "reads"),
        mkEdge("e-auth-jwt", "srn:svc:auth-broker", "srn:secret:JWT_SIGNING_PRIVATE_KEY", "reads"),
        mkEdge("e-auth-co", "srn:svc:auth-broker", "srn:svc:checkout-api", "calls", "service-binding"),
        mkEdge("e-auth-cat", "srn:svc:auth-broker", "srn:svc:catalog-api", "calls", "service-binding"),
        mkEdge("e-auth-orders", "srn:svc:auth-broker", "srn:door:checkout-api/orders", "calls", "service-binding"),
        mkEdge("e-auth-audit", "srn:svc:auth-broker", "srn:svc:audit-sink", "calls", "queue"),
        mkEdge("e-co-ledger", "srn:svc:checkout-api", "srn:svc:ledger-worker", "calls", "queue"),
        mkEdge("e-co-audit", "srn:svc:checkout-api", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-cat-audit", "srn:svc:catalog-api", "srn:door:audit-sink/ingest", "calls", "queue"),
        mkEdge("e-forge-read", "srn:svc:catalog-api", "srn:secret:FORGE_KEY", "reads"),
        {
          ...mkEdge("e-forge-call", "srn:svc:catalog-api", "srn:svc:ledger-worker", "calls", "https"),
          out: ["srn:obj:core/Order#verified"],
          trustAnchors: { srn: "srn:secret:FORGE_KEY" },
        },
        mkEdge("e-cat-queue", "srn:svc:catalog-api", "srn:res:queue/events", "reads"),
      ],
    );
    const idx = indexGraph(graph);
    const allKinds = new Set<NodeKind>(NODE_KINDS);
    const allTypes = new Set<EdgeType>(EDGE_TYPES);
    const scene = sceneOf(
      idx,
      walk(idx, { root: null, dir: "out", depth: 0, kinds: allKinds, types: allTypes })!,
      false,
      new Set(),
    );
    const custodyRows = new Map(
      answer("secrets", { idx, scene, target: null })
        .flatMap((section) => section.rows)
        .map((row) => [row.id, row]),
    );

    const cases: readonly {
      readonly srn: string;
      readonly kind: "secret" | "res";
      readonly expectedCount: number;
      readonly expectedServices: number;
      readonly expectedDoors: number;
      readonly expectedCustodyFigure: string | null;
    }[] = [
      {
        srn: "srn:secret:ISOLATED_KEY",
        kind: "secret",
        expectedCount: 0,
        expectedServices: 0,
        expectedDoors: 0,
        expectedCustodyFigure: "0 in blast",
      },
      {
        srn: "srn:secret:SOLO_KEY",
        kind: "secret",
        expectedCount: 1,
        expectedServices: 1,
        expectedDoors: 0,
        expectedCustodyFigure: "1 in blast",
      },
      {
        srn: "srn:secret:JWT_SIGNING_PRIVATE_KEY",
        kind: "secret",
        expectedCount: 7,
        expectedServices: 5,
        expectedDoors: 2,
        expectedCustodyFigure: "7 in blast",
      },
      {
        srn: "srn:secret:FORGE_KEY",
        kind: "secret",
        expectedCount: 3,
        expectedServices: 2,
        expectedDoors: 1,
        expectedCustodyFigure: "forges",
      },
      {
        srn: "srn:res:queue/events",
        kind: "res",
        expectedCount: 3,
        expectedServices: 2,
        expectedDoors: 1,
        expectedCustodyFigure: null,
      },
    ];

    for (const c of cases) {
      const blast = auditAnchorBlastRadius(c.srn, idx);
      const count = blastRadiusNodeCount(blast);
      expect(count).toBe(c.expectedCount);
      expect(blast.services.length).toBe(c.expectedServices);
      expect(blast.doors.length).toBe(c.expectedDoors);
      expect(blast.allNodeIds).toContain(c.srn);
      expect(blast.allNodeIds.length).toBe(c.expectedCount + 1);
      expect(formatFrameBlastRadiusLabel(count)).toBe(`Frame blast radius (${c.expectedCount})`);
      if (c.expectedCustodyFigure !== null) {
        const row = custodyRows.get(`secret:${c.srn}`);
        expect(row?.figure).toBe(c.expectedCustodyFigure);
        expect(row?.nodes).toEqual(blast.allNodeIds);
      }
    }
  });
});

function syntheticPosture(formula: string): TrustPostureResult {
  return {
    status: "anchored",
    label: "Anchored",
    summary: "summary",
    formula,
    leaves: [],
    selfForgeableSecrets: [],
    unprobedAnchors: [],
    unobservedAnchors: [],
    touchesIndependentState: false,
  };
}

describe("graph-lab surface door posture subtitle formatting", () => {
  // admits: algorithmic: runtime recursive empty-combinator detection in formatTrustFormula and status/sentinel branching in formatDoorPostureSummary across all 6 TrustPostureStatus values and null/open states cannot be proven by TypeScript types or ast-grep.
  test("formatTrustFormula and formatDoorPostureSummary omit empty/unanchored formula suffixes without double parentheses across all 6 TrustPostureStatus states", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:caller", "svc", "caller"),
        mkNode("srn:svc:callee", "svc", "callee"),
        {
          ...mkNode("srn:door:edge/open", "door", "open"),
          owner: "edge",
          exposure: "public",
          open: { because: "Public health endpoint" },
        },
        mkNode("srn:secret:vendor/EXT_SIGNING_KEY", "secret", "EXT_SIGNING_KEY"),
        mkNode("srn:secret:core/ESTATE_SECRET", "secret", "ESTATE_SECRET"),
        mkNode("srn:res:vendor/jwks-unprobed", "res", "jwks-unprobed"),
        { ...mkNode("srn:res:vendor/jwks-unobserved", "res", "jwks-unobserved"), probe: "jwks", observed: false },
        { ...mkNode("srn:res:vendor/jwks-ok", "res", "jwks-ok"), probe: "jwks", observed: true },
        {
          ...mkNode("srn:obj:core/Order", "obj", "Order"),
          states: { verified: { kind: "minted", independent: true } },
        },
      ],
      [
        mkEdge("e-reads-estate", "srn:svc:caller", "srn:secret:core/ESTATE_SECRET", "reads"),
        {
          ...mkEdge("e-anchored", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { srn: "srn:secret:vendor/EXT_SIGNING_KEY" },
        },
        {
          ...mkEdge("e-compound", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: {
            allOf: [{ srn: "srn:secret:vendor/EXT_SIGNING_KEY" }, { srn: "srn:res:vendor/jwks-ok" }],
          },
        },
        mkEdge("e-open", "srn:door:edge/open", "srn:svc:callee", "calls", "https"),
        mkEdge("e-unanchored", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
        {
          ...mkEdge("e-unanchored-null", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: null,
        },
        {
          ...mkEdge("e-unanchored-empty-all", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { allOf: [] },
        },
        {
          ...mkEdge("e-unanchored-empty-any", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { anyOf: [] },
        },
        {
          ...mkEdge("e-unanchored-nested-empty", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { allOf: [{ anyOf: [] }] },
        },
        {
          ...mkEdge("e-unprobed", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { srn: "srn:res:vendor/jwks-unprobed" },
        },
        {
          ...mkEdge("e-unobserved", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          trustAnchors: { srn: "srn:res:vendor/jwks-unobserved" },
        },
        {
          ...mkEdge("e-self-forgeable", "srn:svc:caller", "srn:svc:callee", "calls", "https"),
          out: ["srn:obj:core/Order#verified"],
          trustAnchors: { srn: "srn:secret:core/ESTATE_SECRET" },
        },
      ],
    );
    const idx = indexGraph(graph);

    // formatTrustFormula aligns missing and structurally empty combinators on "(none)".
    expect(formatTrustFormula(undefined, idx)).toBe("(none)");
    expect(formatTrustFormula(null, idx)).toBe("(none)");
    expect(formatTrustFormula({ allOf: [] }, idx)).toBe("(none)");
    expect(formatTrustFormula({ anyOf: [] }, idx)).toBe("(none)");
    expect(formatTrustFormula({ allOf: [{ anyOf: [] }] }, idx)).toBe("(none)");
    expect(formatTrustFormula({ srn: "srn:secret:vendor/EXT_SIGNING_KEY" }, idx)).toBe("vendor/EXT_SIGNING_KEY");
    expect(
      formatTrustFormula(
        { anyOf: [{ srn: "srn:secret:vendor/EXT_SIGNING_KEY" }, { srn: "srn:res:vendor/jwks-ok" }] },
        idx,
      ),
    ).toBe("anyOf(vendor/EXT_SIGNING_KEY, vendor/jwks-ok)");

    // formatDoorPostureSummary handles null posture (with/without open) and every TrustPostureStatus branch.
    expect(formatDoorPostureSummary(null)).toBe("no outbound calls seam");
    expect(formatDoorPostureSummary(null, { because: "Static status page" })).toBe("Open: Static status page");

    const cases: readonly (readonly [string, TrustPostureStatus, string])[] = [
      ["e-anchored", "anchored", "Anchored (vendor/EXT_SIGNING_KEY)"],
      ["e-compound", "anchored", "Anchored (allOf(vendor/EXT_SIGNING_KEY, vendor/jwks-ok))"],
      ["e-open", "open-justified", "Open: Public health endpoint"],
      ["e-unanchored", "alarm-unanchored", "Unanchored"],
      ["e-unanchored-null", "alarm-unanchored", "Unanchored"],
      ["e-unanchored-empty-all", "alarm-unanchored", "Unanchored"],
      ["e-unanchored-empty-any", "alarm-unanchored", "Unanchored"],
      ["e-unanchored-nested-empty", "alarm-unanchored", "Unanchored"],
      ["e-unprobed", "alarm-unprobed", "Unprobed (vendor/jwks-unprobed)"],
      ["e-unobserved", "alarm-unobserved", "Unobserved (vendor/jwks-unobserved)"],
      ["e-self-forgeable", "alarm-self-forgeable", "Self-forgeable (core/ESTATE_SECRET)"],
    ];
    const coveredStatuses = new Set<TrustPostureStatus>();
    for (const [edgeId, expectedStatus, expectedSummary] of cases) {
      const edge = idx.edges.get(edgeId);
      if (!edge) throw new Error(`Missing edge ${edgeId}`);
      const posture = evaluateTrustPosture(edge, idx);
      expect(posture.status).toBe(expectedStatus);
      coveredStatuses.add(posture.status);
      const formatted = formatDoorPostureSummary(posture);
      expect(formatted).toBe(expectedSummary);
      expect(formatted).not.toContain("((");
    }
    expect(coveredStatuses).toEqual(
      new Set<TrustPostureStatus>([
        "anchored",
        "open-justified",
        "alarm-unanchored",
        "alarm-unprobed",
        "alarm-unobserved",
        "alarm-self-forgeable",
      ]),
    );

    // Defensive guard against synthetic "(none)" or blank formulas regardless of status.
    expect(formatDoorPostureSummary(syntheticPosture("(none)"))).toBe("Anchored");
    expect(formatDoorPostureSummary(syntheticPosture(""))).toBe("Anchored");
    expect(formatDoorPostureSummary(syntheticPosture("   "))).toBe("Anchored");
  });

  // admits: integration: real indexGraph + walk + sceneOf + answer("surface") / answer("trust") / buildSeamAgentPrompt pipeline across missing and empty-combinator trustAnchors verifies end-to-end posture formatting and sibling caller closure.
  test("surface, trustLens, and buildSeamAgentPrompt format unanchored, open, anchored, alarm, and outbound-less doors without double parentheses", () => {
    const graph = mkGraph(
      [
        {
          ...mkNode("srn:door:edge-gateway/public", "door", "edge-gateway/public"),
          owner: "edge-gateway",
          exposure: "public",
          open: { because: "Public browser storefront ingress" },
        },
        { ...mkNode("srn:door:auth-broker/jwks", "door", "jwks"), owner: "auth-broker", exposure: "public" },
        { ...mkNode("srn:door:webhook-ingest/billing", "door", "billing-hook"), owner: "webhook-ingest", exposure: "webhook" },
        { ...mkNode("srn:door:webhook-ingest/events", "door", "webhook-events"), owner: "webhook-ingest", exposure: "webhook" },
        { ...mkNode("srn:door:partner/anchored", "door", "anchored"), owner: "partner", exposure: "webhook" },
        { ...mkNode("srn:door:partner/unprobed", "door", "unprobed"), owner: "partner", exposure: "webhook" },
        { ...mkNode("srn:door:checkout-api/orders", "door", "checkout-api/orders"), owner: "checkout-api", exposure: "binding" },
        {
          ...mkNode("srn:door:health/ping", "door", "ping"),
          owner: "health",
          exposure: "public",
          open: { because: "Read-only liveness check" },
        },
        mkNode("srn:svc:edge-gateway", "svc", "edge-gateway"),
        mkNode("srn:svc:auth-broker", "svc", "auth-broker"),
        mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"),
        mkNode("srn:svc:partner-api", "svc", "partner-api"),
        mkNode("srn:secret:partner/HMAC_KEY", "secret", "HMAC_KEY"),
        mkNode("srn:res:partner/jwks", "res", "jwks"),
      ],
      [
        mkEdge("e-pub-gw", "srn:door:edge-gateway/public", "srn:svc:edge-gateway", "calls", "https"),
        mkEdge("e-jwks-auth", "srn:door:auth-broker/jwks", "srn:svc:auth-broker", "calls", "https"),
        {
          ...mkEdge("e-bill-ing", "srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest", "calls", "https"),
          trustAnchors: null,
        },
        {
          ...mkEdge("e-ev-ing", "srn:door:webhook-ingest/events", "srn:svc:webhook-ingest", "calls", "https"),
          trustAnchors: { allOf: [] },
        },
        {
          ...mkEdge("e-partner-anchored", "srn:door:partner/anchored", "srn:svc:partner-api", "calls", "https"),
          trustAnchors: { srn: "srn:secret:partner/HMAC_KEY" },
        },
        {
          ...mkEdge("e-partner-unprobed", "srn:door:partner/unprobed", "srn:svc:partner-api", "calls", "https"),
          trustAnchors: { srn: "srn:res:partner/jwks" },
        },
      ],
    );
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set<NodeKind>(["svc", "door", "secret", "res"]),
      types: new Set<EdgeType>(["calls"]),
    })!;
    const scene = sceneOf(idx, reach, false, new Set());

    const surfaceByText = new Map(
      answer("surface", { idx, scene, target: null })
        .flatMap((s) => s.rows)
        .map((r) => [r.text, r]),
    );
    expect(surfaceByText.get("auth-broker/jwks")?.detail).toBe("no accepted object · Unanchored · into auth-broker");
    expect(surfaceByText.get("webhook-ingest/billing-hook")?.detail).toBe("no accepted object · Unanchored · into webhook-ingest");
    expect(surfaceByText.get("webhook-ingest/webhook-events")?.detail).toBe("no accepted object · Unanchored · into webhook-ingest");
    expect(surfaceByText.get("edge-gateway/public")?.detail).toBe(
      "Anonymous · Open: Public browser storefront ingress · into edge-gateway",
    );
    expect(surfaceByText.get("partner/anchored")?.detail).toBe("no accepted object · Anchored (partner/HMAC_KEY) · into partner-api");
    expect(surfaceByText.get("partner/unprobed")?.detail).toBe("no accepted object · Unprobed (partner/jwks) · into partner-api");
    expect(surfaceByText.get("checkout-api/orders")?.detail).toBe("no accepted object · no outbound calls seam");
    expect(surfaceByText.get("health/ping")?.detail).toBe("Anonymous · Open: Read-only liveness check");

    for (const row of surfaceByText.values()) {
      expect(row.detail).not.toContain("((");
      expect(row.detail).not.toContain("(none)");
    }

    // Sibling callers: trustLens and buildSeamAgentPrompt emit zero double parentheses.
    for (const row of answer("trust", { idx, scene, target: null }).flatMap((s) => s.rows)) {
      expect(row.text).not.toContain("((");
      if (row.detail !== undefined) expect(row.detail).not.toContain("((");
    }
    for (const edge of graph.edges) {
      const prompt = buildSeamAgentPrompt({ edge, idx, githubOwner: null }).text;
      expect(prompt).not.toContain("((");
    }
    expect(buildSeamAgentPrompt({ edge: idx.edges.get("e-ev-ing")!, idx, githubOwner: null }).text).toContain(
      '    formula: "(none)"',
    );
  });
});

describe("graph-lab Reach lens focus retention across door inspection", () => {
  // admits: integration: real indexGraph + walk + sceneOf + reachFocus + askText + answer("reach") pipeline verifies multi-precedence door-vs-service fallback and stale-id rejection that static types cannot enforce.
  test("reachFocus, askText('reach'), and answer('reach') preserve active non-door service focus when inspecting a door and reject door or unknown reachTarget values", () => {
    const graph = mkGraph(
      [
        { ...mkNode("srn:door:edge-gateway/public", "door", "edge-gateway/public"), owner: "edge-gateway", exposure: "public" },
        { ...mkNode("srn:door:webhook-ingest/billing", "door", "billing-hook"), owner: "webhook-ingest", exposure: "webhook" },
        { ...mkNode("srn:svc:edge-gateway", "svc", "edge-gateway"), owner: "platform" },
        { ...mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"), owner: "platform" },
        { ...mkNode("srn:svc:checkout-api", "svc", "checkout-api"), owner: "commerce" },
        { ...mkNode("srn:svc:catalog-api", "svc", "catalog-api"), owner: "commerce" },
      ],
      [
        mkEdge("e-pub-gw", "srn:door:edge-gateway/public", "srn:svc:edge-gateway", "calls", "https"),
        mkEdge("e-pub-co", "srn:door:edge-gateway/public", "srn:svc:checkout-api", "calls", "https"),
        mkEdge("e-bill-ing", "srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest", "calls", "https"),
        mkEdge("e-ing-co", "srn:svc:webhook-ingest", "srn:svc:checkout-api", "calls", "service-binding"),
        mkEdge("e-gw-cat", "srn:svc:edge-gateway", "srn:svc:catalog-api", "calls", "service-binding"),
      ],
    );
    const idx = indexGraph(graph);
    const allKinds = new Set<NodeKind>(["svc", "door"]);
    const allTypes = new Set<EdgeType>(EDGE_TYPES);
    const unrooted = sceneOf(idx, walk(idx, { root: null, dir: "out", depth: 0, kinds: allKinds, types: allTypes })!, false, new Set());
    const rootedCatalog = sceneOf(
      idx,
      walk(idx, { root: "srn:svc:catalog-api", dir: "both", depth: 4, kinds: allKinds, types: allTypes })!,
      false,
      new Set(),
    );

    // 1. Unrooted with a door selected and checkout-api as reachTarget keeps checkout-api focused.
    const doorInspectCtx = {
      idx,
      scene: unrooted,
      target: "srn:door:edge-gateway/public",
      reachTarget: "srn:svc:checkout-api",
    };
    expect(reachFocus(doorInspectCtx)).toBe("srn:svc:checkout-api");
    expect(askText("reach", idx, unrooted, "srn:door:edge-gateway/public", "srn:svc:checkout-api")).toBe(
      "Which external doors reach checkout-api?",
    );
    const doorSections = answer("reach", doorInspectCtx);
    expect(doorSections.find((s) => s.heading?.startsWith("External"))?.rows.map((r) => r.text)).toEqual([
      "edge-gateway/public",
      "webhook-ingest/billing-hook",
    ]);

    // 2. Closing Inspector (target: null) while reachTarget stays checkout-api keeps checkout-api focused.
    expect(reachFocus({ idx, scene: unrooted, target: null, reachTarget: "srn:svc:checkout-api" })).toBe("srn:svc:checkout-api");
    expect(askText("reach", idx, unrooted, null, "srn:svc:checkout-api")).toBe("Which external doors reach checkout-api?");

    // 3. Selecting a different non-door service takes precedence over saved reachTarget.
    expect(reachFocus({ idx, scene: unrooted, target: "srn:svc:catalog-api", reachTarget: "srn:svc:checkout-api" })).toBe(
      "srn:svc:catalog-api",
    );
    expect(askText("reach", idx, unrooted, "srn:svc:catalog-api", "srn:svc:checkout-api")).toBe(
      "Which external doors reach catalog-api?",
    );

    // 4. Rooted graph with a door target prefers explicit reachTarget over scene.root, and falls back to scene.root when reachTarget is absent or stale.
    expect(
      reachFocus({ idx, scene: rootedCatalog, target: "srn:door:edge-gateway/public", reachTarget: "srn:svc:checkout-api" }),
    ).toBe("srn:svc:checkout-api");
    expect(reachFocus({ idx, scene: rootedCatalog, target: "srn:door:edge-gateway/public", reachTarget: null })).toBe(
      "srn:svc:catalog-api",
    );
    expect(reachFocus({ idx, scene: rootedCatalog, target: "srn:door:edge-gateway/public", reachTarget: "srn:svc:deleted" })).toBe(
      "srn:svc:catalog-api",
    );

    // 5. Door or unknown reachTarget in unrooted mode fails closed back to null ("Pick a service").
    expect(
      reachFocus({ idx, scene: unrooted, target: "srn:door:edge-gateway/public", reachTarget: "srn:door:webhook-ingest/billing" }),
    ).toBeNull();
    expect(reachFocus({ idx, scene: unrooted, target: "srn:door:edge-gateway/public", reachTarget: "srn:svc:missing" })).toBeNull();
    expect(askText("reach", idx, unrooted, "srn:door:edge-gateway/public")).toBe("Which external doors reach a service?");
    expect(answer("reach", { idx, scene: unrooted, target: "srn:door:edge-gateway/public" })[0]?.heading).toBe("Pick a service");
  });
});

function shiftedStripItems(widths: readonly number[], scrollLeft: number, pad = 16, gap = 4): readonly StripItemMetric[] {
  let cursor = pad;
  return widths.map((width) => {
    const item = { left: cursor - scrollLeft, right: cursor + width - scrollLeft };
    cursor += width + gap;
    return item;
  });
}

describe("graph-lab FilterBar horizontal scroll affordance state and grammar", () => {
  // admits: algorithmic: viewport-relative horizontal item partition arithmetic, edge clamping, step-size bounds, and singular-vs-plural filter scroll-hint formatting across overflow boundaries cannot be proven by TypeScript types or ast-grep.
  test("computeStripScrollState, formatFilterBarScrollHint, formatStripVisibleRange, and computeStripScrollStep cover non-overflow, start, mid, singular, near-end, end, clipped-left, single-visible, and step bounds", () => {
    const widths11 = [114, 100, 86, 111, 97, 85, 95, 86, 95, 87, 87] as const;
    const totalWidth11 = 16 + widths11.reduce((sum, w) => sum + w, 0) + (widths11.length - 1) * 4 + 16;
    const clientWidth = 375;

    // 1. Empty and pre-layout (zero-width) strips never claim overflow.
    const empty = computeStripScrollState({ scrollLeft: 0, clientWidth, scrollWidth: 32, items: [] });
    expect(empty.overflows).toBe(false);
    expect(formatFilterBarScrollHint(empty)).toBeNull();
    expect(formatStripVisibleRange(empty)).toBe("");

    const unlaidOut = computeStripScrollState({
      scrollLeft: 0,
      clientWidth: 0,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, 0),
    });
    expect(unlaidOut.overflows).toBe(false);
    expect(formatFilterBarScrollHint(unlaidOut)).toBeNull();

    // 2. Short or wrapped strip fitting cleanly within viewport hides fades and scroll hint.
    const fits = computeStripScrollState({
      scrollLeft: 0,
      clientWidth: 1024,
      scrollWidth: 1024,
      items: shiftedStripItems([114, 100, 86], 0),
    });
    expect(fits).toEqual({
      overflows: false,
      canScrollLeft: false,
      canScrollRight: false,
      beforeCount: 0,
      visibleStart: 1,
      visibleEnd: 3,
      afterCount: 0,
      total: 3,
    });
    expect(formatFilterBarScrollHint(fits)).toBeNull();
    expect(formatStripVisibleRange(fits)).toBe("1\u20133 of 3");

    // 3. Start of 11-chip packed strip at 375px: items 1–4 intersect (>= 24px readable), 7 hidden to the right.
    const atStart = computeStripScrollState({
      scrollLeft: 0,
      clientWidth,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, 0),
    });
    expect(atStart).toEqual({
      overflows: true,
      canScrollLeft: false,
      canScrollRight: true,
      beforeCount: 0,
      visibleStart: 1,
      visibleEnd: 4,
      afterCount: 7,
      total: 11,
    });
    expect(atStart.beforeCount + (atStart.visibleEnd - atStart.visibleStart + 1) + atStart.afterCount).toBe(11);
    expect(formatFilterBarScrollHint(atStart)).toBe("Scroll · 7 more filters");
    expect(formatStripVisibleRange(atStart)).toBe("1\u20134 of 11");

    // 4. Mid-scroll: both fades active and exact partition preserved.
    const mid = computeStripScrollState({
      scrollLeft: 320,
      clientWidth,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, 320),
    });
    expect(mid.overflows).toBe(true);
    expect(mid.canScrollLeft).toBe(true);
    expect(mid.canScrollRight).toBe(true);
    expect(mid.beforeCount).toBeGreaterThan(0);
    expect(mid.afterCount).toBeGreaterThan(0);
    expect(mid.beforeCount + (mid.visibleEnd - mid.visibleStart + 1) + mid.afterCount).toBe(11);
    expect(formatFilterBarScrollHint(mid)).toBe(`Scroll · ${mid.afterCount} more filters`);

    // 5. Singular 1 filter hidden to the right and near-end clipped tail fallback.
    const maxScroll = totalWidth11 - clientWidth;
    const oneAfter = computeStripScrollState({
      scrollLeft: maxScroll - 100,
      clientWidth,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, maxScroll - 100),
    });
    expect(oneAfter.canScrollRight).toBe(true);
    expect(oneAfter.afterCount).toBe(1);
    expect(formatFilterBarScrollHint(oneAfter)).toBe("Scroll · 1 more filter");

    const nearEnd = computeStripScrollState({
      scrollLeft: maxScroll - 20,
      clientWidth,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, maxScroll - 20),
    });
    expect(nearEnd.canScrollRight).toBe(true);
    expect(nearEnd.afterCount).toBe(0);
    expect(formatFilterBarScrollHint(nearEnd)).toBe("Scroll for more");

    // 6. Scroll end: right fade clears, left fade active, switches to Scroll left copy.
    const atEnd = computeStripScrollState({
      scrollLeft: maxScroll,
      clientWidth,
      scrollWidth: totalWidth11,
      items: shiftedStripItems(widths11, maxScroll),
    });
    expect(atEnd.canScrollLeft).toBe(true);
    expect(atEnd.canScrollRight).toBe(false);
    expect(atEnd.afterCount).toBe(0);
    expect(atEnd.beforeCount).toBe(7);
    expect(atEnd.visibleStart).toBe(8);
    expect(atEnd.visibleEnd).toBe(11);
    expect(atEnd.beforeCount + (atEnd.visibleEnd - atEnd.visibleStart + 1) + atEnd.afterCount).toBe(11);
    expect(formatFilterBarScrollHint(atEnd)).toBe("Scroll left · 7 filters");
    expect(formatStripVisibleRange(atEnd)).toBe("8\u201311 of 11");

    // 7. Singular 1 filter hidden to the left and clipped-left-only fallback.
    const oneBefore = computeStripScrollState({
      scrollLeft: 120,
      clientWidth: 260,
      scrollWidth: 380,
      items: shiftedStripItems([100, 100, 100], 120),
    });
    expect(oneBefore.canScrollLeft).toBe(true);
    expect(oneBefore.canScrollRight).toBe(false);
    expect(oneBefore.beforeCount).toBe(1);
    expect(formatFilterBarScrollHint(oneBefore)).toBe("Scroll left · 1 filter");

    const clippedLeftOnly = computeStripScrollState({
      scrollLeft: 20,
      clientWidth: 320,
      scrollWidth: 340,
      items: shiftedStripItems([100, 100, 100], 20),
    });
    expect(clippedLeftOnly.canScrollLeft).toBe(true);
    expect(clippedLeftOnly.canScrollRight).toBe(false);
    expect(clippedLeftOnly.beforeCount).toBe(0);
    expect(formatFilterBarScrollHint(clippedLeftOnly)).toBe("Scroll left");

    // 8. Single visible chip formats without redundant en-dash, and step size clamps cleanly.
    const singleVisible = computeStripScrollState({
      scrollLeft: 0,
      clientWidth: 130,
      scrollWidth: 280,
      items: [
        { left: 16, right: 116 },
        { left: 120, right: 220 },
      ],
    });
    expect(singleVisible.visibleStart).toBe(1);
    expect(singleVisible.visibleEnd).toBe(1);
    expect(formatStripVisibleRange(singleVisible)).toBe("1 of 2");

    expect(computeStripScrollStep(0)).toBe(120);
    expect(computeStripScrollStep(150)).toBe(120);
    expect(computeStripScrollStep(375)).toBe(270);
    expect(computeStripScrollStep(768)).toBe(553);
  });
});

describe("graph-lab resource blast-radius heading and reader attribution", () => {
  // admits: algorithmic: multi-branch trust-root predicate (secret vs res with trimmed probe, observed, or anchoredEdges), set deduplication, self-loop and dangling-id exclusion, deterministic sort order, and heading/direct-attribution dispatch cannot be proven by TypeScript types or ast-grep.
  test("isTrustRootNode, auditAnchorBlastRadius.readers, and describeAnchorBlast classify secrets, trust-root resources, plain resources, duplicate/self-loop reads, whitespace probes, and isolated resources", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"),
        mkNode("srn:svc:checkout-api", "svc", "checkout-api"),
        mkNode("srn:svc:auth-broker", "svc", "auth-broker"),
        mkNode("srn:svc:ledger-worker", "svc", "ledger-worker"),
        mkNode("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY"),
        mkNode("srn:res:queue/events", "res", "queue/events"),
        { ...mkNode("srn:res:whitespace-probe", "res", "whitespace-probe"), probe: "   " },
        { ...mkNode("srn:res:vendor/jwks", "res", "jwks"), probe: "jwks", observed: true },
        { ...mkNode("srn:res:vendor/observed-only", "res", "observed-only"), observed: false },
        mkNode("srn:res:vendor/unprobed-anchor", "res", "unprobed-anchor"),
        mkNode("srn:res:isolated-bucket", "res", "isolated-bucket"),
      ],
      [
        mkEdge("e-ing-hmac", "srn:svc:webhook-ingest", "srn:secret:WEBHOOK_HMAC_KEY", "reads"),
        // Duplicate reads edges, unsorted reader order, self-loop, and dangling source ID.
        mkEdge("e-ing-queue-1", "srn:svc:webhook-ingest", "srn:res:queue/events", "reads"),
        mkEdge("e-ing-queue-2", "srn:svc:webhook-ingest", "srn:res:queue/events", "reads"),
        mkEdge("e-co-queue", "srn:svc:checkout-api", "srn:res:queue/events", "reads"),
        mkEdge("e-self-queue", "srn:res:queue/events", "srn:res:queue/events", "reads"),
        mkEdge("e-dangling-queue", "srn:svc:deleted", "srn:res:queue/events", "reads"),
        mkEdge("e-ing-auth", "srn:svc:webhook-ingest", "srn:svc:auth-broker", "calls", "service-binding"),
        mkEdge("e-co-ledger", "srn:svc:checkout-api", "srn:svc:ledger-worker", "calls", "queue"),
        mkEdge("e-auth-jwks", "srn:svc:auth-broker", "srn:res:vendor/jwks", "reads"),
        {
          ...mkEdge("e-anchored-unprobed", "srn:svc:auth-broker", "srn:svc:ledger-worker", "calls", "https"),
          trustAnchors: { srn: "srn:res:vendor/unprobed-anchor" },
        },
      ],
    );
    const idx = indexGraph(graph);

    // 1. Secret: always trust root, keeps Custodians (reads) and secretCustodians.
    const secretNode = idx.nodes.get("srn:secret:WEBHOOK_HMAC_KEY")!;
    const secretBlast = auditAnchorBlastRadius(secretNode.id, idx);
    expect(isTrustRootNode(secretNode, secretBlast)).toBe(true);
    expect(secretBlast.custodians.map((n) => n.id)).toEqual(["srn:svc:webhook-ingest"]);
    expect(secretBlast.readers.map((n) => n.id)).toEqual(["srn:svc:webhook-ingest"]);
    expect(describeAnchorBlast(secretNode, secretBlast)).toEqual({
      heading: "Root-of-trust blast radius",
      isTrustRoot: true,
      directHeading: "Custodians (reads)",
      directNodes: secretBlast.custodians,
    });

    // 2. Plain resource: not a trust root; readers deduplicated, sorted by ID, excluding self-loop and dangling ID.
    const queueNode = idx.nodes.get("srn:res:queue/events")!;
    const queueBlast = auditAnchorBlastRadius(queueNode.id, idx);
    expect(isTrustRootNode(queueNode, queueBlast)).toBe(false);
    expect(queueBlast.custodians).toEqual([]);
    expect(queueBlast.readers.map((n) => n.id)).toEqual(["srn:svc:checkout-api", "srn:svc:webhook-ingest"]);
    expect(describeAnchorBlast(queueNode, queueBlast)).toEqual({
      heading: "Resource blast radius",
      isTrustRoot: false,
      directHeading: "Readers (reads)",
      directNodes: queueBlast.readers,
    });

    // 3. Whitespace-only probe does not promote a plain resource into a trust root.
    const wsProbeNode = idx.nodes.get("srn:res:whitespace-probe")!;
    const wsProbeBlast = auditAnchorBlastRadius(wsProbeNode.id, idx);
    expect(isTrustRootNode(wsProbeNode, wsProbeBlast)).toBe(false);
    expect(describeAnchorBlast(wsProbeNode, wsProbeBlast)?.heading).toBe("Resource blast radius");

    // 4. Probed, observed-only, and trustAnchors-referenced resources are trust roots with Readers (reads) attribution.
    for (const [srn, expectedReaders] of [
      ["srn:res:vendor/jwks", ["srn:svc:auth-broker"]],
      ["srn:res:vendor/observed-only", []],
      ["srn:res:vendor/unprobed-anchor", []],
    ] as const) {
      const node = idx.nodes.get(srn)!;
      const blast = auditAnchorBlastRadius(srn, idx);
      expect(isTrustRootNode(node, blast)).toBe(true);
      expect(blast.readers.map((n) => n.id)).toEqual([...expectedReaders]);
      expect(describeAnchorBlast(node, blast)).toEqual({
        heading: "Root-of-trust blast radius",
        isTrustRoot: true,
        directHeading: "Readers (reads)",
        directNodes: blast.readers,
      });
    }

    // 5. Non-secret / non-res kinds fail closed to false / null.
    const svcNode = idx.nodes.get("srn:svc:webhook-ingest")!;
    const svcBlast = auditAnchorBlastRadius(svcNode.id, idx);
    expect(isTrustRootNode(svcNode, svcBlast)).toBe(false);
    expect(describeAnchorBlast(svcNode, svcBlast)).toBeNull();
  });

  // admits: integration: real indexGraph + auditAnchorBlastRadius + buildNodeAgentPrompt pipeline verifies YAML heading and reader attribution parity with Node Inspector across secret, trust-root res, plain res, and isolated res nodes.
  test("buildNodeAgentPrompt emits resource_blast_radius with readers for plain resources, trust_root_blast_radius for secrets and trust-root resources, and omits blast block for isolated plain resources", () => {
    const graph = mkGraph(
      [
        mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest"),
        mkNode("srn:svc:auth-broker", "svc", "auth-broker"),
        mkNode("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY"),
        mkNode("srn:res:queue/events", "res", "queue/events"),
        { ...mkNode("srn:res:vendor/jwks", "res", "jwks"), probe: "jwks", observed: true },
        mkNode("srn:res:isolated-bucket", "res", "isolated-bucket"),
      ],
      [
        mkEdge("e-ing-hmac", "srn:svc:webhook-ingest", "srn:secret:WEBHOOK_HMAC_KEY", "reads"),
        mkEdge("e-ing-queue", "srn:svc:webhook-ingest", "srn:res:queue/events", "reads"),
        mkEdge("e-ing-auth", "srn:svc:webhook-ingest", "srn:svc:auth-broker", "calls", "service-binding"),
        mkEdge("e-auth-jwks", "srn:svc:auth-broker", "srn:res:vendor/jwks", "reads"),
      ],
    );
    const idx = indexGraph(graph);

    const plainPrompt = buildNodeAgentPrompt({
      node: idx.nodes.get("srn:res:queue/events")!,
      idx,
      includeNeighbors: false,
      githubOwner: null,
    }).text;
    expect(plainPrompt).toContain("  resource_blast_radius:");
    expect(plainPrompt).toContain('    readers: ["srn:svc:webhook-ingest"]');
    expect(plainPrompt).not.toContain("trust_root_blast_radius:");
    expect(plainPrompt).not.toContain("estate_held_secret:");
    expect(plainPrompt).not.toContain("custodians:");

    const trustRootResPrompt = buildNodeAgentPrompt({
      node: idx.nodes.get("srn:res:vendor/jwks")!,
      idx,
      includeNeighbors: false,
      githubOwner: null,
    }).text;
    expect(trustRootResPrompt).toContain("  trust_root_blast_radius:");
    expect(trustRootResPrompt).toContain('    readers: ["srn:svc:auth-broker"]');
    expect(trustRootResPrompt).toContain("    anchored_edges: 0");
    expect(trustRootResPrompt).not.toContain("estate_held_secret:");

    const secretPrompt = buildNodeAgentPrompt({
      node: idx.nodes.get("srn:secret:WEBHOOK_HMAC_KEY")!,
      idx,
      includeNeighbors: false,
      githubOwner: null,
    }).text;
    expect(secretPrompt).toContain("  trust_root_blast_radius:");
    expect(secretPrompt).toContain("    estate_held_secret: true");
    expect(secretPrompt).toContain('    custodians: ["srn:svc:webhook-ingest"]');

    const isolatedPrompt = buildNodeAgentPrompt({
      node: idx.nodes.get("srn:res:isolated-bucket")!,
      idx,
      includeNeighbors: false,
      githubOwner: null,
    }).text;
    expect(isolatedPrompt).not.toContain("resource_blast_radius:");
    expect(isolatedPrompt).not.toContain("trust_root_blast_radius:");
  });
});

describe("graph-lab vertical scroll-bounds state", () => {
  // admits: algorithmic: numeric overflow threshold (SCROLL_EPS = 1), zero-height guard, boundary clamping for canScrollUp/canScrollDown, and field-wise equality branching in computeVerticalScrollState/sameVerticalScrollState cannot be proven by TypeScript types or ast-grep.
  test("computeVerticalScrollState and sameVerticalScrollState handle pre-layout, fit, epsilon boundary, top, mid, and scroll-end states", () => {
    expect(computeVerticalScrollState({ scrollTop: 0, clientHeight: 0, scrollHeight: 400 })).toEqual(EMPTY_VERTICAL_SCROLL_STATE);
    expect(computeVerticalScrollState({ scrollTop: 0, clientHeight: 706, scrollHeight: 706 })).toEqual(EMPTY_VERTICAL_SCROLL_STATE);
    // Within 1px epsilon does not claim overflow.
    expect(computeVerticalScrollState({ scrollTop: 0, clientHeight: 706, scrollHeight: 707 })).toEqual(EMPTY_VERTICAL_SCROLL_STATE);

    // Just past epsilon overflows with canScrollDown only at top.
    const atTop = computeVerticalScrollState({ scrollTop: 0, clientHeight: 634, scrollHeight: 733 });
    expect(atTop).toEqual({ overflows: true, canScrollUp: false, canScrollDown: true });

    // 1px scrollTop stays within top epsilon; 2px enables canScrollUp.
    expect(computeVerticalScrollState({ scrollTop: 1, clientHeight: 634, scrollHeight: 733 })).toEqual({
      overflows: true,
      canScrollUp: false,
      canScrollDown: true,
    });
    const atMid = computeVerticalScrollState({ scrollTop: 40, clientHeight: 634, scrollHeight: 733 });
    expect(atMid).toEqual({ overflows: true, canScrollUp: true, canScrollDown: true });

    // 2px remaining still allows scrolling down; <= 1px remaining clears canScrollDown.
    expect(computeVerticalScrollState({ scrollTop: 97, clientHeight: 634, scrollHeight: 733 })).toEqual({
      overflows: true,
      canScrollUp: true,
      canScrollDown: true,
    });
    const nearEnd = computeVerticalScrollState({ scrollTop: 98, clientHeight: 634, scrollHeight: 733 });
    expect(nearEnd).toEqual({ overflows: true, canScrollUp: true, canScrollDown: false });
    const atEnd = computeVerticalScrollState({ scrollTop: 99, clientHeight: 634, scrollHeight: 733 });
    expect(atEnd).toEqual({ overflows: true, canScrollUp: true, canScrollDown: false });

    expect(sameVerticalScrollState(nearEnd, atEnd)).toBe(true);
    expect(sameVerticalScrollState(EMPTY_VERTICAL_SCROLL_STATE, atTop)).toBe(false);
    expect(sameVerticalScrollState(atTop, atMid)).toBe(false);
    expect(sameVerticalScrollState(atMid, atEnd)).toBe(false);
  });
});

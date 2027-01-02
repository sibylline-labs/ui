import { describe, expect, test } from "bun:test";
import type { Row } from "../src/graph-lab/ask.ts";
import type { CanvasPalette } from "../src/graph-lab/canvas-theme.ts";
import {
  buildSpatialIndex,
  indexGraph,
  labGraphFromPragma,
  layoutScene,
  planRadialLabels,
  sceneOf,
  walk,
  type PragmaGraphJson,
  type RadialLabelInput,
  type ViewportRect,
} from "../src/graph-lab/index.ts";
import {
  DIMMED_CARD_ALPHA_FLOOR,
  DIMMED_DOT_ALPHA_FLOOR,
  DIMMED_EDGE_ALPHA_FLOOR,
  DIMMED_LABEL_ALPHA_FLOOR,
  dimmedAlpha,
  drawGraphFrame,
  prepareScene,
} from "../src/graph-lab/renderer.ts";
import { frameFocusedTarget, resolveLitSets } from "../src/graph-lab/use-canvas-engine.ts";
import {
  computeFocusBanner,
  computeHighlight,
  hoverEdgeScopeKey,
  nextSavedReachTarget,
  reachTargetScopeKey,
  resolveReachTarget,
  shouldClearPinnedOnSelection,
} from "../src/graph-lab/use-graph-lab.ts";

function sampleGraph(): PragmaGraphJson {
  return {
    schema_version: "2.0.0-alpha5",
    nodes: [
      { id: "srn:svc:edge-gateway", kind: "svc", name: "edge-gateway", owner: "platform", provenance: "authored" },
      { id: "srn:svc:auth-broker", kind: "svc", name: "auth-broker", owner: "identity", provenance: "authored" },
      { id: "srn:svc:ledger-api", kind: "svc", name: "ledger-api", owner: "finance", provenance: "authored" },
      { id: "srn:door:audit-sink/ingest", kind: "door", name: "audit-sink/ingest", owner: "security", exposure: "queue", provenance: "authored" },
      { id: "srn:secret:LEDGER_SIGNING_KEY", kind: "secret", name: "LEDGER_SIGNING_KEY", owner: "finance", provenance: "authored" },
    ],
    edges: [
      { id: "e-gw-auth", from: "srn:svc:edge-gateway", to: "srn:svc:auth-broker", type: "calls", via: "service-binding", provenance: "authored" },
      { id: "e-auth-ledger", from: "srn:svc:auth-broker", to: "srn:svc:ledger-api", type: "calls", via: "https", provenance: "authored" },
      { id: "e-ledger-audit", from: "srn:svc:ledger-api", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored" },
      { id: "e-ledger-secret", from: "srn:svc:ledger-api", to: "srn:secret:LEDGER_SIGNING_KEY", type: "reads", provenance: "authored" },
    ],
  };
}

function makePalette(isDark: boolean): CanvasPalette {
  return {
    isDark,
    ground: isDark ? "oklch(0.2 0.03 185)" : "oklch(0.96 0.01 80)",
    sunken: isDark ? "oklch(0.17 0.03 185)" : "oklch(0.94 0.01 80)",
    panel: isDark ? "oklch(0.24 0.03 185)" : "oklch(0.99 0.005 80)",
    raised: isDark ? "oklch(0.27 0.03 185)" : "oklch(0.99 0.005 80)",
    ink: isDark ? "rgb(245 242 238)" : "rgb(10 10 10)",
    ink2: isDark ? "rgb(245 242 238 / 0.82)" : "rgb(10 10 10 / 0.72)",
    ink3: isDark ? "rgb(245 242 238 / 0.66)" : "rgb(10 10 10 / 0.6)",
    hairline: isDark ? "rgb(245 242 238 / 0.12)" : "rgb(10 10 10 / 0.1)",
    hairlineStrong: isDark ? "rgb(245 242 238 / 0.26)" : "rgb(10 10 10 / 0.2)",
    rule: isDark ? "rgb(245 242 238 / 0.34)" : "rgb(10 10 10 / 0.3)",
    accent: isDark ? "oklch(0.77 0.16 128)" : "oklch(0.45 0.11 152)",
    action: "oklch(0.77 0.16 128)",
    danger: isDark ? "oklch(0.75 0.15 35)" : "oklch(0.49 0.17 28)",
    ok: isDark ? "oklch(0.83 0.14 128)" : "oklch(0.45 0.11 152)",
    warn: isDark ? "oklch(0.84 0.12 85)" : "oklch(0.51 0.12 75)",
    secret: isDark ? "oklch(0.8 0.12 78)" : "oklch(0.44 0.12 78)",
    viewportFill: isDark ? "rgb(245 242 238 / 0.1)" : "rgb(10 10 10 / 0.06)",
    columnTint: isDark ? "rgb(245 242 238 / 0.04)" : "rgb(10 10 10 / 0.025)",
    lostHalo: isDark ? "rgb(220 38 38 / 0.16)" : "rgb(185 28 28 / 0.12)",
    lostDotHalo: isDark ? "rgb(220 38 38 / 0.18)" : "rgb(185 28 28 / 0.14)",
    cardShadow: isDark ? "rgb(0 0 0 / 0.34)" : "rgb(13 46 43 / 0.13)",
    fontSans: "sans-serif",
    fontMono: "monospace",
    kind: {
      svc: isDark ? "oklch(0.8 0.12 52)" : "oklch(0.44 0.12 52)",
      door: isDark ? "oklch(0.79 0.13 278)" : "oklch(0.43 0.13 278)",
      res: isDark ? "oklch(0.79 0.09 205)" : "oklch(0.43 0.09 205)",
      obj: isDark ? "oklch(0.79 0.13 305)" : "oklch(0.43 0.13 305)",
      wire: isDark ? "oklch(0.8 0.14 345)" : "oklch(0.44 0.14 345)",
      secret: isDark ? "oklch(0.8 0.12 78)" : "oklch(0.44 0.12 78)",
      flag: isDark ? "oklch(0.79 0.12 152)" : "oklch(0.43 0.12 152)",
      config: isDark ? "oklch(0.8 0.08 240)" : "oklch(0.44 0.08 240)",
    },
    type: {
      calls: isDark ? "oklch(0.8 0.12 52)" : "oklch(0.44 0.12 52)",
      reads: isDark ? "oklch(0.8 0.12 248)" : "oklch(0.44 0.12 248)",
    },
  };
}

type RecordedOp = { readonly kind: "fill" | "stroke" | "fillRect" | "fillText"; readonly alpha: number; readonly text?: string };

function createRecordingContext(): { readonly ctx: CanvasRenderingContext2D; readonly ops: RecordedOp[] } {
  const ops: RecordedOp[] = [];
  let curAlpha = 1;
  const alphaStack: number[] = [];
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get(_target, prop) {
      if (prop === "globalAlpha") return curAlpha;
      if (prop === "save") return () => alphaStack.push(curAlpha);
      if (prop === "restore") return () => { curAlpha = alphaStack.pop() ?? 1; };
      if (prop === "measureText") return (text: string) => ({ width: text.length * 6.5 });
      if (prop === "fill") return () => ops.push({ kind: "fill", alpha: curAlpha });
      if (prop === "stroke") return () => ops.push({ kind: "stroke", alpha: curAlpha });
      if (prop === "fillRect") return () => ops.push({ kind: "fillRect", alpha: curAlpha });
      if (prop === "fillText") return (text: string) => ops.push({ kind: "fillText", alpha: curAlpha, text: String(text) });
      return () => {};
    },
    set(_target, prop, value) {
      if (prop === "globalAlpha") curAlpha = Number(value);
      return true;
    },
  });
  return { ctx, ops };
}

function buildTestScene() {
  const graph = labGraphFromPragma(sampleGraph());
  const idx = indexGraph(graph);
  const reach = walk(idx, {
    root: null,
    dir: "out",
    depth: 0,
    kinds: new Set(["svc", "door", "secret"]),
    types: new Set(["calls", "reads"]),
  });
  if (!reach) throw new Error("expected whole-estate reach");
  const scene = sceneOf(idx, reach, false, new Set());
  return { idx, scene };
}

describe("graph-lab hoverEdge scoping and dimmed legibility", () => {
  // admits: algorithmic: scope-key concatenation across selection, lens, root, scope, and folding plus active-row vs hoverEdge highlight precedence are runtime branching logic that types and lint cannot enforce.
  test("hoverEdgeScopeKey invalidates on seam click, Inspector close, node switch, and scope/root/lens/folding changes", () => {
    const { scene } = buildTestScene();
    const baseAskKey = "relies||out|0||";
    const onNodeKey = hoverEdgeScopeKey(baseAskKey, "srn:door:audit-sink/ingest", null, true);

    // Clicking a drawn seam transitions Inspector from NodeView to SeamInspectorView.
    const onSeamKey = hoverEdgeScopeKey(baseAskKey, null, "e-ledger-audit", true);
    expect(onSeamKey).not.toBe(onNodeKey);

    // Closing Inspector from either NodeView or SeamInspectorView changes the scope key.
    const closedKey = hoverEdgeScopeKey(baseAskKey, null, null, true);
    expect(closedKey).not.toBe(onNodeKey);
    expect(closedKey).not.toBe(onSeamKey);

    // Selecting another node, toggling folding, or changing ask lens / root / estate scope all invalidate hoverEdge.
    expect(hoverEdgeScopeKey(baseAskKey, "srn:svc:ledger-api", null, true)).not.toBe(onNodeKey);
    expect(hoverEdgeScopeKey(baseAskKey, "srn:door:audit-sink/ingest", null, false)).not.toBe(onNodeKey);
    expect(hoverEdgeScopeKey("trust||out|0||", "srn:door:audit-sink/ingest", null, true)).not.toBe(onNodeKey);
    expect(hoverEdgeScopeKey("relies|storefront|out|0||", "srn:door:audit-sink/ingest", null, true)).not.toBe(onNodeKey);
    expect(hoverEdgeScopeKey("relies||srn:svc:ledger-api|out|2||", "srn:door:audit-sink/ingest", null, true)).not.toBe(onNodeKey);

    // Active hoverEdge lights its two endpoints and edge; clearing hoverEdge drops highlight cleanly to null.
    const lit = computeHighlight(scene, null, "e-ledger-audit");
    expect(lit).not.toBeNull();
    expect([...(lit?.nodes ?? [])].toSorted()).toEqual(["srn:door:audit-sink/ingest", "srn:svc:ledger-api"]);
    expect([...(lit?.edges ?? [])]).toEqual(["e-ledger-audit"]);
    expect(computeHighlight(scene, null, null)).toBeNull();

    // Active Ask row takes precedence over hoverEdge until cleared.
    const activeRow = {
      id: "row:gw",
      text: "edge-gateway",
      tone: "neutral" as const,
      nodes: ["srn:svc:edge-gateway", "srn:svc:auth-broker"],
      edges: ["e-gw-auth"],
    };
    const rowHighlight = computeHighlight(scene, activeRow, "e-ledger-audit");
    expect([...(rowHighlight?.edges ?? [])]).toEqual(["e-gw-auth"]);
    expect(computeHighlight(scene, null, null)).toBeNull();
  });

  // admits: algorithmic: multi-branch predicate over pinned, pinnedRow.select, pinnedRow.selectEdge, nextKind, and nextId has 7 distinct runtime decision paths that TypeScript types and ast-grep cannot enforce.
  test("shouldClearPinnedOnSelection distinguishes matching targets, divergent node/seam targets, collection rows, dangling pin ids, and null deselection", () => {
    const nodeRow = { select: "srn:door:audit-sink/ingest" };
    const seamRow = { selectEdge: "e-auth-checkout" };
    const collectionRow = {};

    // Unpinned or null deselection (empty canvas click) never clears.
    expect(shouldClearPinnedOnSelection(null, nodeRow, "node", "srn:svc:auth-broker")).toBe(false);
    expect(shouldClearPinnedOnSelection("called:audit", nodeRow, "node", null)).toBe(false);
    expect(shouldClearPinnedOnSelection("kind:svc", collectionRow, "node", null)).toBe(false);

    // Dangling pin id whose row is absent clears on any non-null navigation.
    expect(shouldClearPinnedOnSelection("stale:id", null, "node", "srn:svc:auth-broker")).toBe(true);
    expect(shouldClearPinnedOnSelection("stale:id", null, "edge", "e-auth-checkout")).toBe(true);

    // Node-bound pin stays for the same node and clears for a different node or any seam.
    expect(shouldClearPinnedOnSelection("called:audit", nodeRow, "node", "srn:door:audit-sink/ingest")).toBe(false);
    expect(shouldClearPinnedOnSelection("called:audit", nodeRow, "node", "srn:svc:catalog-api")).toBe(true);
    expect(shouldClearPinnedOnSelection("called:audit", nodeRow, "edge", "e-catalog-audit")).toBe(true);

    // Seam-bound pin stays for the same seam and clears for a different seam or any node (EndpointChip / CustodyReadsSection).
    expect(shouldClearPinnedOnSelection("trust:edge:e-auth-checkout", seamRow, "edge", "e-auth-checkout")).toBe(false);
    expect(shouldClearPinnedOnSelection("trust:edge:e-auth-checkout", seamRow, "edge", "e-auth-catalog")).toBe(true);
    expect(shouldClearPinnedOnSelection("trust:edge:e-auth-checkout", seamRow, "node", "srn:secret:JWT_SIGNING_PRIVATE_KEY")).toBe(true);
    expect(shouldClearPinnedOnSelection("trust:edge:e-auth-checkout", seamRow, "node", "srn:svc:auth-broker")).toBe(true);

    // Collection Ask rows (no select / selectEdge) clear when navigating to a specific node or seam.
    expect(shouldClearPinnedOnSelection("kind:svc", collectionRow, "node", "srn:svc:auth-broker")).toBe(true);
    expect(shouldClearPinnedOnSelection("unanchored", collectionRow, "edge", "e-auth-checkout")).toBe(true);
  });

  // admits: algorithmic: runtime scene-membership guard in resolveLitSets prevents a stale canvas hoverNode from dimming every node after a filter or root rebuild.
  test("resolveLitSets ignores stale canvas hoverNode absent from the active scene", () => {
    const { scene } = buildTestScene();
    const layout = layoutScene(scene, "bands");
    const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
    const prepared = prepareScene(scene, layout, spatial);

    // A node present in the scene produces a local neighborhood highlight.
    const present = resolveLitSets({ scene, prepared, highlight: null }, { hoverNode: "srn:svc:auth-broker", hoverEdge: null });
    expect(present.nodes?.has("srn:svc:auth-broker")).toBe(true);
    expect(present.edges?.size).toBeGreaterThan(0);

    // A stale hoverNode removed by a scope/filter change resolves cleanly to no highlight (no dimming).
    const staleNode = resolveLitSets({ scene, prepared, highlight: null }, { hoverNode: "srn:svc:removed-node", hoverEdge: null });
    expect(staleNode).toEqual({ nodes: null, edges: null });

    // A stale canvas hoverEdge removed by a filter change also resolves cleanly to no highlight.
    const staleEdge = resolveLitSets({ scene, prepared, highlight: null }, { hoverNode: null, hoverEdge: "e-removed" });
    expect(staleEdge).toEqual({ nodes: null, edges: null });
  });

  // admits: algorithmic: mobile narrow-viewport zoom floor and horizontal span clustering in frameFocusedTarget cannot be held by types or lint.
  test("frameFocusedTarget preserves readable zoom on narrow mobile viewports while framing full focus span on desktop", () => {
    const { scene } = buildTestScene();
    const layout = layoutScene(scene, "bands");
    const ids = ["srn:door:audit-sink/ingest", "srn:svc:edge-gateway", "srn:svc:ledger-api"];

    // On a 375px phone, framing distant layers stays >= 0.55 zoom centered vertically on the canvas rather than collapsing into macro bars.
    const mobile = frameFocusedTarget(layout, ids, 375, 580, 375, 0);
    expect(mobile).not.toBeNull();
    expect(mobile!.k).toBeGreaterThanOrEqual(0.55);
    const primaryBox = layout.boxes.get("srn:door:audit-sink/ingest")!;
    const primaryScreenY = mobile!.y + primaryBox.y * mobile!.k;
    expect(primaryScreenY).toBeGreaterThan(80);
    expect(primaryScreenY).toBeLessThan(500);

    // On a 1280px desktop, all focused nodes fit cleanly inside the canvas width.
    const desktop = frameFocusedTarget(layout, ids, 960, 720, 1280, 0);
    expect(desktop).not.toBeNull();
    for (const id of ids) {
      const b = layout.boxes.get(id)!;
      expect(desktop!.x + (b.x - b.w / 2) * desktop!.k).toBeGreaterThanOrEqual(10);
      expect(desktop!.x + (b.x + b.w / 2) * desktop!.k).toBeLessThanOrEqual(950);
    }
  });

  // admits: algorithmic: numeric dimmedAlpha floor interpolation, Canvas 2D label emission for dimmed cards/dots/callouts, and radial label priority ranking require runtime execution across light and dark palettes.
  test("drawGraphFrame renders legible dimmed node cards, dots, radial labels, and macro callouts above alpha floors on light and dark palettes", () => {
    expect(dimmedAlpha(0, DIMMED_CARD_ALPHA_FLOOR)).toBe(1);
    expect(dimmedAlpha(1, DIMMED_CARD_ALPHA_FLOOR)).toBe(DIMMED_CARD_ALPHA_FLOOR);
    expect(dimmedAlpha(1, DIMMED_LABEL_ALPHA_FLOOR)).toBe(DIMMED_LABEL_ALPHA_FLOOR);
    expect(dimmedAlpha(1, DIMMED_DOT_ALPHA_FLOOR)).toBe(DIMMED_DOT_ALPHA_FLOOR);
    expect(dimmedAlpha(1, DIMMED_EDGE_ALPHA_FLOOR)).toBe(DIMMED_EDGE_ALPHA_FLOOR);
    expect(dimmedAlpha(0.5, DIMMED_LABEL_ALPHA_FLOOR)).toBeCloseTo(0.5 + 0.5 * DIMMED_LABEL_ALPHA_FLOOR, 6);
    expect(dimmedAlpha(2, DIMMED_CARD_ALPHA_FLOOR)).toBe(DIMMED_CARD_ALPHA_FLOOR);
    expect(dimmedAlpha(-1, DIMMED_CARD_ALPHA_FLOOR)).toBe(1);

    const { scene } = buildTestScene();
    const litNodes = new Set(["srn:svc:ledger-api", "srn:door:audit-sink/ingest"]);
    const litEdges = new Set(["e-ledger-audit"]);
    const dimmedNames = ["edge-gateway", "auth-broker", "LEDGER_SIGNING_KEY"];
    const litNames = ["ledger-api", "audit-sink/ingest"];

    for (const isDark of [false, true] as const) {
      const palette = makePalette(isDark);

      // 1. Bands & Web card views: dimmed nodes must draw labels (not blank boxes) and stay above card/label floors.
      for (const kind of ["bands", "web"] as const) {
        const layout = layoutScene(scene, kind);
        const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
        const prepared = prepareScene(scene, layout, spatial);
        const { ctx, ops } = createRecordingContext();
        drawGraphFrame({
          ctx,
          width: 1400,
          height: 900,
          dpr: 1,
          view: { x: 700, y: 450, k: 1 },
          palette,
          prepared,
          scene,
          prevBoxes: null,
          morphT: 1,
          litNodes,
          litEdges,
          dimAlpha: 1,
          cut: null,
          lost: null,
          selected: null,
          selectedEdge: null,
          hoverNode: null,
          hoverEdge: null,
          pulsePhase: 0,
          pulseActive: false,
        });

        const textByName = new Map(ops.filter((op) => op.kind === "fillText" && op.text).map((op) => [op.text!, op.alpha]));
        for (const name of dimmedNames) {
          const alpha = textByName.get(name);
          expect(alpha).toBeDefined();
          expect(alpha!).toBeGreaterThanOrEqual(DIMMED_LABEL_ALPHA_FLOOR);
          expect(alpha!).toBeLessThan(1);
        }
        for (const name of litNames) {
          expect(textByName.get(name)).toBe(1);
        }

        // Card fill alphas stay at or above DIMMED_CARD_ALPHA_FLOOR (never dropping to ~0.08).
        const fillAlphas = ops.filter((op) => op.kind === "fill").map((op) => op.alpha);
        expect(fillAlphas.some((a) => Math.abs(a - DIMMED_CARD_ALPHA_FLOOR) < 0.001)).toBe(true);
        expect(Math.min(...fillAlphas)).toBeGreaterThanOrEqual(DIMMED_CARD_ALPHA_FLOOR - 0.001);
      }

      // 2. Rings (dot) view: dimmed dots stay >= DIMMED_DOT_ALPHA_FLOOR and dimmed radial labels still paint cleanly.
      {
        const layout = layoutScene(scene, "radial");
        const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
        const prepared = prepareScene(scene, layout, spatial);
        const { ctx, ops } = createRecordingContext();
        drawGraphFrame({
          ctx,
          width: 1400,
          height: 900,
          dpr: 1,
          view: { x: 700, y: 450, k: 0.9 },
          palette,
          prepared,
          scene,
          prevBoxes: null,
          morphT: 1,
          litNodes,
          litEdges,
          dimAlpha: 1,
          cut: null,
          lost: null,
          selected: null,
          selectedEdge: null,
          hoverNode: null,
          hoverEdge: null,
          pulsePhase: 0,
          pulseActive: false,
        });

        const textByName = new Map(ops.filter((op) => op.kind === "fillText" && op.text).map((op) => [op.text!, op.alpha]));
        for (const name of dimmedNames) {
          const alpha = textByName.get(name);
          expect(alpha).toBeDefined();
          expect(alpha!).toBeGreaterThanOrEqual(DIMMED_LABEL_ALPHA_FLOOR);
          expect(alpha!).toBeLessThan(1);
        }
        for (const name of litNames) {
          expect(textByName.get(name)).toBe(1);
        }
        const dotAndPillFills = ops.filter((op) => op.kind === "fill").map((op) => op.alpha);
        expect(dotAndPillFills.some((a) => Math.abs(a - DIMMED_DOT_ALPHA_FLOOR) < 0.001)).toBe(true);
        expect(Math.min(...dotAndPillFills)).toBeGreaterThanOrEqual(0.94 * DIMMED_CARD_ALPHA_FLOOR - 0.01);
      }

      // 3. Macro zoomed-out bands view (k < 0.32): dimmed service callouts remain legible context instead of disappearing.
      {
        const layout = layoutScene(scene, "bands");
        const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
        const prepared = prepareScene(scene, layout, spatial);
        const { ctx, ops } = createRecordingContext();
        drawGraphFrame({
          ctx,
          width: 1400,
          height: 900,
          dpr: 1,
          view: { x: 700, y: 450, k: 0.25 },
          palette,
          prepared,
          scene,
          prevBoxes: null,
          morphT: 1,
          litNodes,
          litEdges,
          dimAlpha: 1,
          cut: null,
          lost: null,
          selected: null,
          selectedEdge: null,
          hoverNode: null,
          hoverEdge: null,
          pulsePhase: 0,
          pulseActive: false,
        });

        const textByName = new Map(ops.filter((op) => op.kind === "fillText" && op.text).map((op) => [op.text!, op.alpha]));
        expect(textByName.get("ledger-api")).toBe(1);
        expect(textByName.get("edge-gateway")).toBeGreaterThanOrEqual(DIMMED_LABEL_ALPHA_FLOOR);
        expect(textByName.get("edge-gateway")).toBeLessThan(1);
      }
    }

    // 4. Unfocused frame (litNodes = null, dimAlpha = 0): every node label renders at full alpha 1.
    {
      const layout = layoutScene(scene, "bands");
      const spatial = buildSpatialIndex(layout, scene.nodes.keys(), scene.edges.map((e) => e.id));
      const prepared = prepareScene(scene, layout, spatial);
      const { ctx, ops } = createRecordingContext();
      drawGraphFrame({
        ctx,
        width: 1400,
        height: 900,
        dpr: 1,
        view: { x: 700, y: 450, k: 1 },
        palette: makePalette(false),
        prepared,
        scene,
        prevBoxes: null,
        morphT: 1,
        litNodes: null,
        litEdges: null,
        dimAlpha: 0,
        cut: null,
        lost: null,
        selected: null,
        selectedEdge: null,
        hoverNode: null,
        hoverEdge: null,
        pulsePhase: 0,
        pulseActive: false,
      });
      const textByName = new Map(ops.filter((op) => op.kind === "fillText" && op.text).map((op) => [op.text!, op.alpha]));
      for (const name of [...dimmedNames, ...litNames]) {
        expect(textByName.get(name)).toBe(1);
      }
    }

    // 5. planRadialLabels prioritizes lit labels ahead of dimmed service labels so lit labels win contended slots.
    {
      const layout = layoutScene(scene, "radial");
      const vp: ViewportRect = { minX: -1e5, minY: -1e5, maxX: 1e5, maxY: 1e5 };
      const sharedBox = { x: 180, y: 0, w: 12, h: 12 };
      const items: RadialLabelInput[] = [
        { id: "dim-svc", kind: "svc", depth: 1, text: "dimmed-service", pos: sharedBox, box: sharedBox, bw: 110, bh: 18, isPriority: false, isLit: false, isDimmed: true },
        { id: "lit-door", kind: "door", depth: 1, text: "lit-door", pos: sharedBox, box: sharedBox, bw: 80, bh: 15, isPriority: false, isLit: true, isDimmed: false },
      ];
      const planned = planRadialLabels(items, layout, 1, vp);
      expect(planned[0]?.id).toBe("lit-door");
    }
  });

  // admits: algorithmic: 10-branch precedence matrix across scene, outcome, offFlags cardinality, pinnedRow.id equality, hoverRow.flag vs non-flag, 0-node hoverRow, and projected scene node counts cannot be enforced by TypeScript types or ast-grep.
  test("computeFocusBanner aligns previewed hoverRow with pinnedRow and offFlags across all branches", () => {
    const graph = labGraphFromPragma({
      ...sampleGraph(),
      nodes: [
        ...sampleGraph().nodes,
        { id: "srn:flag:checkout-v2", kind: "flag", name: "checkout-v2", owner: "finance", provenance: "authored" },
        { id: "srn:flag:audit-strict", kind: "flag", name: "audit-strict", owner: "security", provenance: "authored" },
      ],
    });
    const idx = indexGraph(graph);
    const reach = walk(idx, {
      root: null,
      dir: "out",
      depth: 0,
      kinds: new Set(["svc", "door", "secret", "flag"]),
      types: new Set(["calls", "reads"]),
    });
    if (!reach) throw new Error("expected whole-estate reach");
    const scene = sceneOf(idx, reach, false, new Set());
    const nameOf = (id: string) => idx.nodes.get(id)?.name ?? id;
    const emptyFlags = new Set<string>();

    const auditRow: Row = {
      id: "called:srn:door:audit-sink/ingest",
      text: "audit-sink/ingest",
      tone: "neutral",
      nodes: ["srn:door:audit-sink/ingest", "srn:svc:ledger-api"],
      edges: ["e-ledger-audit"],
      select: "srn:door:audit-sink/ingest",
    };
    const authRow: Row = {
      id: "called:srn:svc:auth-broker",
      text: "auth-broker",
      tone: "neutral",
      nodes: ["srn:svc:auth-broker", "srn:svc:edge-gateway", "srn:svc:ledger-api"],
      edges: ["e-gw-auth", "e-auth-ledger"],
      select: "srn:svc:auth-broker",
    };
    const spofRow: Row = {
      id: "spof:srn:svc:auth-broker",
      text: "auth-broker (spof)",
      tone: "warn",
      nodes: ["srn:svc:edge-gateway", "srn:svc:auth-broker"],
      edges: [],
      lost: ["srn:svc:ledger-api", "srn:door:audit-sink/ingest"],
    };
    const zeroRow: Row = {
      id: "unanchored",
      text: "Calls without trust_anchors or open.because",
      tone: "ok",
      nodes: [],
      edges: [],
    };
    const flagARow: Row = {
      id: "flag:srn:flag:checkout-v2",
      text: "checkout-v2",
      tone: "warn",
      nodes: ["srn:flag:checkout-v2"],
      edges: [],
      cut: ["e-auth-ledger"],
      lost: ["srn:svc:ledger-api"],
      flag: "srn:flag:checkout-v2",
    };
    const flagBRow: Row = {
      id: "flag:srn:flag:audit-strict",
      text: "audit-strict",
      tone: "warn",
      nodes: ["srn:flag:audit-strict"],
      edges: [],
      cut: ["e-ledger-audit", "e-ledger-secret"],
      lost: [],
      flag: "srn:flag:audit-strict",
    };

    // 1. Null scene or unpinned hover keeps FocusBanner absent (no hover pop-in).
    expect(computeFocusBanner(null, null, emptyFlags, auditRow, authRow, nameOf)).toBeNull();
    expect(computeFocusBanner(scene, null, emptyFlags, null, null, nameOf)).toBeNull();
    expect(computeFocusBanner(scene, null, emptyFlags, null, authRow, nameOf)).toBeNull();
    expect(computeFocusBanner(scene, null, emptyFlags, zeroRow, authRow, nameOf)).toBeNull();

    // 2. Pinned row with no hover or hovering the same pinned row stays in committed pinned state.
    const pinnedOnly = computeFocusBanner(scene, null, emptyFlags, auditRow, null, nameOf);
    expect(pinnedOnly).toEqual({
      label: "audit-sink/ingest",
      detail: "2 lit",
      nodeIds: ["srn:door:audit-sink/ingest", "srn:svc:ledger-api"],
      preview: false,
    });
    expect(computeFocusBanner(scene, null, emptyFlags, auditRow, auditRow, nameOf)).toEqual(pinnedOnly);

    // 3. Hovering or focusing a different AskPanel row updates FocusBanner to preview that row and its projected count.
    expect(computeFocusBanner(scene, null, emptyFlags, auditRow, authRow, nameOf)).toEqual({
      label: "auth-broker",
      detail: "3 lit",
      nodeIds: ["srn:svc:auth-broker", "srn:svc:edge-gateway", "srn:svc:ledger-api"],
      preview: true,
    });

    // 4. Previewing a row with `lost` nodes counts both `nodes` and `lost` projected into scene.
    const spofPreview = computeFocusBanner(scene, null, emptyFlags, auditRow, spofRow, nameOf);
    expect(spofPreview).toEqual({
      label: "auth-broker (spof)",
      detail: "4 lit",
      nodeIds: ["srn:svc:edge-gateway", "srn:svc:auth-broker", "srn:svc:ledger-api", "srn:door:audit-sink/ingest"],
      preview: true,
    });

    // 5. Previewing a zero-node row while pinned shows `0 lit` preview rather than stale pinned label.
    expect(computeFocusBanner(scene, null, emptyFlags, auditRow, zeroRow, nameOf)).toEqual({
      label: "Calls without trust_anchors or open.because",
      detail: "0 lit",
      nodeIds: [],
      preview: true,
    });

    // 6. Active offFlags: no hover or hovering the exact single active flag stays committed (preview: false).
    const oneFlag = new Set(["srn:flag:checkout-v2"]);
    const oneOutcome = { cut: ["e-auth-ledger"], lost: ["srn:svc:ledger-api"] };
    const committedFlag = computeFocusBanner(scene, oneOutcome, oneFlag, null, null, nameOf);
    expect(committedFlag).toEqual({
      label: "checkout-v2 off",
      detail: "1 cut · 1 stranded",
      nodeIds: ["srn:flag:checkout-v2", "srn:svc:ledger-api"],
      preview: false,
    });
    expect(computeFocusBanner(scene, oneOutcome, oneFlag, null, flagARow, nameOf)).toEqual(committedFlag);

    // 7. Active offFlags: hovering a different flag row previews that flag's cut/stranded counts.
    expect(computeFocusBanner(scene, oneOutcome, oneFlag, null, flagBRow, nameOf)).toEqual({
      label: "audit-strict off",
      detail: "2 cut · 0 stranded",
      nodeIds: ["srn:flag:audit-strict"],
      preview: true,
    });

    // 8. Multiple active offFlags: hovering one of those flags previews that single flag (matching canvas `active = hoverRow`).
    const twoFlags = new Set(["srn:flag:checkout-v2", "srn:flag:audit-strict"]);
    const twoOutcome = { cut: ["e-auth-ledger", "e-ledger-audit"], lost: ["srn:svc:ledger-api"] };
    expect(computeFocusBanner(scene, twoOutcome, twoFlags, null, flagARow, nameOf)).toEqual({
      label: "checkout-v2 off",
      detail: "1 cut · 1 stranded",
      nodeIds: ["srn:flag:checkout-v2", "srn:svc:ledger-api"],
      preview: true,
    });

    // 9. Active offFlags + cross-lens non-flag row hover previews the hovered row's lit nodes.
    expect(computeFocusBanner(scene, oneOutcome, oneFlag, null, authRow, nameOf)).toEqual({
      label: "auth-broker",
      detail: "3 lit",
      nodeIds: ["srn:svc:auth-broker", "srn:svc:edge-gateway", "srn:svc:ledger-api"],
      preview: true,
    });
  });

  // admits: algorithmic: multi-branch scope-key invalidation and node-kind transition rules across ask, source, root, target, and savedReachTarget are runtime branching logic that TypeScript types and ast-grep cannot enforce.
  test("reachTargetScopeKey, resolveReachTarget, and nextSavedReachTarget preserve Reach service across door/seam/close transitions and reset on lens, source, root, or non-door switches", () => {
    const { idx } = buildTestScene();

    // 1. Scope key invalidates on ask lens, estate source, or root changes.
    const baseKey = reachTargetScopeKey("reach", undefined, null);
    expect(reachTargetScopeKey("surface", undefined, null)).not.toBe(baseKey);
    expect(reachTargetScopeKey("reach", "storefront", null)).not.toBe(baseKey);
    expect(reachTargetScopeKey("reach", undefined, "srn:svc:auth-broker")).not.toBe(baseKey);
    expect(reachTargetScopeKey("reach", undefined, null)).toBe(baseKey);

    // 2. resolveReachTarget prefers non-door live target, falls back to valid non-door savedReachTarget when inspecting a door or null, and ignores doors/unknown IDs.
    expect(resolveReachTarget(idx, "srn:svc:ledger-api", "srn:svc:auth-broker")).toBe("srn:svc:ledger-api");
    expect(resolveReachTarget(idx, "srn:door:audit-sink/ingest", "srn:svc:ledger-api")).toBe("srn:svc:ledger-api");
    expect(resolveReachTarget(idx, null, "srn:svc:ledger-api")).toBe("srn:svc:ledger-api");
    expect(resolveReachTarget(idx, "srn:door:audit-sink/ingest", null)).toBeNull();
    expect(resolveReachTarget(idx, "srn:door:audit-sink/ingest", "srn:door:audit-sink/ingest")).toBeNull();
    expect(resolveReachTarget(idx, "srn:door:audit-sink/ingest", "srn:svc:missing")).toBeNull();

    // 3. nextSavedReachTarget resets outside Reach, updates on non-door node selection, and preserves current focus on door selection, seam selection (null), or Inspector close (null).
    expect(nextSavedReachTarget(idx, "surface", "srn:svc:ledger-api", "srn:svc:auth-broker")).toBeNull();
    expect(nextSavedReachTarget(idx, "reach", null, "srn:svc:ledger-api")).toBe("srn:svc:ledger-api");
    expect(nextSavedReachTarget(idx, "reach", "srn:svc:ledger-api", "srn:door:audit-sink/ingest")).toBe("srn:svc:ledger-api");
    expect(nextSavedReachTarget(idx, "reach", "srn:svc:ledger-api", null)).toBe("srn:svc:ledger-api");
    expect(nextSavedReachTarget(idx, "reach", "srn:svc:ledger-api", "srn:svc:auth-broker")).toBe("srn:svc:auth-broker");
    expect(nextSavedReachTarget(idx, "reach", "srn:svc:ledger-api", "srn:svc:missing")).toBe("srn:svc:ledger-api");
  });
});

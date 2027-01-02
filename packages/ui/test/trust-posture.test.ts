import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  evaluateTrustPosture,
  explainMeta,
  indexGraph,
  SeamInspectorView,
  TrustPostureBadge,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type TrustPostureResult,
  type TrustPostureStatus,
} from "../src/graph-lab/index.ts";
import { shouldShowPostureSummary } from "../src/graph-lab/seam-inspector-view.tsx";
import { resolveEffectiveOpen } from "../src/graph-lab/trust.ts";
import { trustPostureDisplay, type TrustPostureTone } from "../src/graph-lab/trust-posture.tsx";
import { shouldHandleGraphLabKey } from "../src/graph-lab/use-graph-lab.ts";

function mkNode(id: string, kind: LabNode["kind"], name: string, extra: Partial<LabNode> = {}): LabNode {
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
    ...extra,
  };
}

function mkEdge(id: string, from: string, to: string, extra: Partial<LabEdge> = {}): LabEdge {
  return {
    id,
    from,
    to,
    type: "calls",
    via: "https",
    provenance: "authored",
    drift: null,
    ...extra,
  };
}

function buildAllPostureCases(): readonly {
  readonly status: TrustPostureStatus;
  readonly expectedLabel: string;
  readonly expectedTone: TrustPostureTone;
  readonly posture: TrustPostureResult;
}[] {
  const nodes: readonly LabNode[] = [
    mkNode("srn:svc:caller", "svc", "caller"),
    mkNode("srn:svc:callee", "svc", "callee"),
    mkNode("srn:door:caller/public", "door", "caller/public", {
      exposure: "public",
      open: { because: "Public health endpoint" },
    }),
    mkNode("srn:secret:vendor/EXT_SIGNING_KEY", "secret", "EXT_SIGNING_KEY"),
    mkNode("srn:secret:core/ESTATE_SECRET", "secret", "ESTATE_SECRET"),
    mkNode("srn:res:vendor/jwks-unprobed", "res", "jwks-unprobed"),
    mkNode("srn:res:vendor/jwks-unobserved", "res", "jwks-unobserved", { probe: "jwks", observed: false }),
    mkNode("srn:obj:core/Order", "obj", "Order", {
      states: { verified: { kind: "minted", independent: true } },
    }),
  ];

  const edges: readonly LabEdge[] = [
    // Holds ESTATE_SECRET inside the estate so a branch relying solely on it is self-forgeable.
    mkEdge("e-reads-secret", "srn:svc:caller", "srn:secret:core/ESTATE_SECRET", { type: "reads" }),
    mkEdge("e-anchored", "srn:svc:caller", "srn:svc:callee", {
      trustAnchors: { srn: "srn:secret:vendor/EXT_SIGNING_KEY" },
    }),
    mkEdge("e-open", "srn:door:caller/public", "srn:svc:callee"),
    mkEdge("e-unanchored", "srn:svc:caller", "srn:svc:callee"),
    mkEdge("e-unprobed", "srn:svc:caller", "srn:svc:callee", {
      trustAnchors: { srn: "srn:res:vendor/jwks-unprobed" },
    }),
    mkEdge("e-unobserved", "srn:svc:caller", "srn:svc:callee", {
      trustAnchors: { srn: "srn:res:vendor/jwks-unobserved" },
    }),
    mkEdge("e-self-forgeable", "srn:svc:caller", "srn:svc:callee", {
      out: ["srn:obj:core/Order#verified"],
      trustAnchors: { srn: "srn:secret:core/ESTATE_SECRET" },
    }),
  ];

  const graph: LabGraph = {
    generatedAt: "2027-01-02T00:00:00Z",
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

  const specs: readonly { readonly edgeId: string; readonly status: TrustPostureStatus; readonly expectedLabel: string; readonly expectedTone: TrustPostureTone }[] = [
    { edgeId: "e-anchored", status: "anchored", expectedLabel: "Anchored", expectedTone: "ok" },
    { edgeId: "e-open", status: "open-justified", expectedLabel: "Open", expectedTone: "scope" },
    { edgeId: "e-unanchored", status: "alarm-unanchored", expectedLabel: "Unanchored", expectedTone: "danger" },
    { edgeId: "e-unprobed", status: "alarm-unprobed", expectedLabel: "Unprobed", expectedTone: "warn" },
    { edgeId: "e-unobserved", status: "alarm-unobserved", expectedLabel: "Unobserved", expectedTone: "warn" },
    { edgeId: "e-self-forgeable", status: "alarm-self-forgeable", expectedLabel: "Self-forgeable", expectedTone: "danger" },
  ];

  return specs.map((spec) => {
    const edge = idx.edges.get(spec.edgeId);
    if (!edge) throw new Error(`Missing test edge ${spec.edgeId}`);
    const posture = evaluateTrustPosture(edge, idx);
    return { ...spec, posture };
  });
}

function decodeHtml(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function stripTags(html: string): string {
  return decodeHtml(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

describe("graph-lab TrustPostureBadge", () => {
  // admits: algorithmic: runtime switch tone mapping across all 6 evaluateTrustPosture branches and glossary lookup fallback cannot be proven by types or lint alone.
  test("trustPostureDisplay maps all 6 evaluated TrustPostureStatus states to their tone, single label, and glossary tip", () => {
    for (const { status, expectedLabel, expectedTone, posture } of buildAllPostureCases()) {
      expect(posture.status).toBe(status);
      const display = trustPostureDisplay(posture);
      expect(display.tone).toBe(expectedTone);
      expect(display.label).toBe(expectedLabel);
      expect(display.tooltip).toBe(explainMeta("posture", status));
      expect(display.tooltip).toBeDefined();
    }

    // Defensive fallback when an unknown status has no glossary entry.
    const unmapped: TrustPostureResult = {
      status: "unmapped-status" as TrustPostureStatus,
      label: "Custom",
      summary: "summary",
      formula: "(none)",
      leaves: [],
      selfForgeableSecrets: [],
      unprobedAnchors: [],
      unobservedAnchors: [],
      touchesIndependentState: false,
    };
    const fallback = trustPostureDisplay(unmapped);
    expect(fallback.label).toBe("Custom");
    expect(fallback.tooltip).toBeUndefined();
  });

  // admits: integration: evaluates real edges through evaluateTrustPosture -> TrustPostureBadge -> @ui-sdk/react/tooltip and verifies single-status DOM output with aria-describedby linkage to the hidden glossary tooltip and no adjacent duplicate status word.
  test("TrustPostureBadge renders each evaluated posture status once with ARIA-linked glossary tooltip and zero duplicate status text", () => {
    for (const { status, expectedLabel, posture } of buildAllPostureCases()) {
      const html = renderToStaticMarkup(createElement(TrustPostureBadge, { posture }));
      const expectedTip = explainMeta("posture", status);
      expect(expectedTip).toBeDefined();

      // Exactly one tooltip trigger button inside the badge container and zero legacy title-only MetaValue spans.
      const triggerMatches = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)];
      expect(triggerMatches.length).toBe(1);
      expect(html).not.toMatch(/<span[^>]*\btitle=/);

      const triggerAttrs = triggerMatches[0]?.[1] ?? "";
      const triggerInner = triggerMatches[0]?.[2] ?? "";
      expect(triggerAttrs).toContain('data-slot="tooltip-trigger"');
      expect(triggerAttrs).toContain('type="button"');
      expect(stripTags(triggerInner)).toBe(expectedLabel);

      // Visible badge content (excluding hidden tooltip content) carries only the single label — never "Unanchored unanchored".
      const withoutTooltip = html.replace(/<div\b[^>]*role="tooltip"[^>]*>[\s\S]*?<\/div>\s*<\/div>$/, "</div>");
      expect(stripTags(withoutTooltip)).toBe(expectedLabel);

      // Trigger aria-describedby links directly to the hidden role="tooltip" element holding the glossary definition.
      const describedBy = triggerAttrs.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeDefined();
      const tooltipMatch = html.match(/<div\b([^>]*role="tooltip"[^>]*)>([\s\S]*?)<\/div>\s*<\/div>$/);
      expect(tooltipMatch).not.toBeNull();
      const tooltipAttrs = tooltipMatch?.[1] ?? "";
      const tooltipInner = tooltipMatch?.[2] ?? "";
      expect(tooltipAttrs).toContain(`id="${describedBy}"`);
      expect(tooltipAttrs).toContain('data-slot="tooltip-content"');
      expect(tooltipAttrs).toContain("hidden");
      expect(stripTags(tooltipInner)).toBe(expectedTip!.replaceAll("`", "").replace(/\s+/g, " ").trim());
      expect(tooltipInner).not.toContain("`");
      expect(tooltipInner).toContain('<code class="font-mono">');
    }

    // Missing glossary entry falls back to a bare chip without an empty tooltip trigger or tooltip node.
    const unmapped: TrustPostureResult = {
      status: "unmapped-status" as TrustPostureStatus,
      label: "Custom",
      summary: "summary",
      formula: "(none)",
      leaves: [],
      selfForgeableSecrets: [],
      unprobedAnchors: [],
      unobservedAnchors: [],
      touchesIndependentState: false,
    };
    const fallbackHtml = renderToStaticMarkup(createElement(TrustPostureBadge, { posture: unmapped }));
    expect(fallbackHtml).not.toContain('role="tooltip"');
    expect(fallbackHtml).not.toContain('data-slot="tooltip-trigger"');
    expect(stripTags(fallbackHtml)).toBe("Custom");
  });

  // admits: algorithmic: boolean guard branching across defaultPrevented, paletteOpen, modifier keys, and typing targets keeps Escape tooltip dismissal from closing Seam Inspector.
  test("shouldHandleGraphLabKey ignores defaultPrevented events, open palettes, modifiers, and typing targets", () => {
    const base = { defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, target: { tagName: "BUTTON" } };
    expect(shouldHandleGraphLabKey(base, false)).toBe(true);
    expect(shouldHandleGraphLabKey({ ...base, target: null }, false)).toBe(true);

    // Events already handled by an open tooltip/popover layer (event.preventDefault()) must not bubble into GraphLab shortcuts.
    expect(shouldHandleGraphLabKey({ ...base, defaultPrevented: true }, false)).toBe(false);
    expect(shouldHandleGraphLabKey(base, true)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, metaKey: true }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, ctrlKey: true }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, altKey: true }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, target: { tagName: "INPUT" } }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, target: { tagName: "TEXTAREA" } }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, target: { tagName: "SELECT" } }, false)).toBe(false);
    expect(shouldHandleGraphLabKey({ ...base, target: { tagName: "DIV", isContentEditable: true } }, false)).toBe(false);
    expect(
      shouldHandleGraphLabKey({ ...base, target: { tagName: "DIV", getAttribute: (name) => (name === "role" ? "combobox" : null) } }, false),
    ).toBe(false);
  });

  // admits: algorithmic: multi-branch precedence between seam.open and door fromNode.open with whitespace trimming plus 6-status visibility gating cannot be proven by types or lint alone.
  test("resolveEffectiveOpen and shouldShowPostureSummary enforce trimmed seam-over-door precedence and suppress posture.summary only for open-justified seams with effectiveOpen", () => {
    const doorWithOpen = mkNode("srn:door:edge/public", "door", "edge/public", {
      exposure: "public",
      open: { because: "  Public storefront ingress  " },
    });
    const doorBlankOpen = mkNode("srn:door:edge/blank", "door", "edge/blank", {
      exposure: "public",
      open: { because: "   " },
    });
    const svcWithOpen = mkNode("srn:svc:edge", "svc", "edge", {
      open: { because: "Non-door open should not inherit" },
    });

    // Seam-level non-empty open overrides door-level open and trims outer whitespace.
    expect(resolveEffectiveOpen({ open: { because: "  Seam override  " } }, doorWithOpen)).toEqual({ because: "Seam override" });
    // Absent or whitespace-only seam.open falls back to door fromNode.open.
    expect(resolveEffectiveOpen({}, doorWithOpen)).toEqual({ because: "Public storefront ingress" });
    expect(resolveEffectiveOpen({ open: { because: "   \t " } }, doorWithOpen)).toEqual({ because: "Public storefront ingress" });
    // Both blank or non-door source resolves to undefined.
    expect(resolveEffectiveOpen({ open: { because: "   " } }, doorBlankOpen)).toBeUndefined();
    expect(resolveEffectiveOpen({}, svcWithOpen)).toBeUndefined();

    // Only open-justified paired with a resolved effectiveOpen omits posture.summary.
    for (const { status, posture } of buildAllPostureCases()) {
      const openReason = { because: "Public health endpoint" };
      expect(shouldShowPostureSummary(posture, openReason)).toBe(status !== "open-justified");
      expect(shouldShowPostureSummary(posture, undefined)).toBe(true);
    }
  });

  // admits: integration: evaluates real edges through evaluateTrustPosture -> SeamInspectorView -> TrustPostureBadge + OpenBecauseBadge and verifies non-duplicated DOM text across all 6 posture statuses, door-inherited vs seam-level open, whitespace-open fallback, and anchored-with-open.
  test("SeamInspectorView renders open.because once via OpenBecauseBadge for open-justified seams while preserving posture.summary for non-open-justified postures", () => {
    const nodes: readonly LabNode[] = [
      mkNode("srn:svc:caller", "svc", "caller"),
      mkNode("srn:svc:callee", "svc", "callee"),
      mkNode("srn:door:caller/public", "door", "caller/public", {
        exposure: "public",
        open: { because: "Public browser storefront ingress" },
      }),
      mkNode("srn:secret:vendor/EXT_SIGNING_KEY", "secret", "EXT_SIGNING_KEY"),
      mkNode("srn:secret:core/ESTATE_SECRET", "secret", "ESTATE_SECRET"),
      mkNode("srn:res:vendor/jwks-unprobed", "res", "jwks-unprobed"),
      mkNode("srn:res:vendor/jwks-unobserved", "res", "jwks-unobserved", { probe: "jwks", observed: false }),
      mkNode("srn:obj:core/Order", "obj", "Order", {
        states: { verified: { kind: "minted", independent: true } },
      }),
    ];

    const edges: readonly LabEdge[] = [
      mkEdge("e-reads-secret", "srn:svc:caller", "srn:secret:core/ESTATE_SECRET", { type: "reads" }),
      mkEdge("e-open-door", "srn:door:caller/public", "srn:svc:callee"),
      mkEdge("e-open-seam", "srn:svc:caller", "srn:svc:callee", { open: { because: "Direct seam justification" } }),
      mkEdge("e-open-blank-seam", "srn:door:caller/public", "srn:svc:callee", { open: { because: "   " } }),
      mkEdge("e-blank-only", "srn:svc:caller", "srn:svc:callee", { open: { because: "   " } }),
      mkEdge("e-anchored", "srn:svc:caller", "srn:svc:callee", {
        trustAnchors: { srn: "srn:secret:vendor/EXT_SIGNING_KEY" },
      }),
      mkEdge("e-anchored-with-open", "srn:door:caller/public", "srn:svc:callee", {
        trustAnchors: { srn: "srn:secret:vendor/EXT_SIGNING_KEY" },
      }),
      mkEdge("e-unanchored", "srn:svc:caller", "srn:svc:callee"),
      mkEdge("e-unprobed", "srn:svc:caller", "srn:svc:callee", {
        trustAnchors: { srn: "srn:res:vendor/jwks-unprobed" },
      }),
      mkEdge("e-unobserved", "srn:svc:caller", "srn:svc:callee", {
        trustAnchors: { srn: "srn:res:vendor/jwks-unobserved" },
      }),
      mkEdge("e-self-forgeable", "srn:svc:caller", "srn:svc:callee", {
        out: ["srn:obj:core/Order#verified"],
        trustAnchors: { srn: "srn:secret:core/ESTATE_SECRET" },
      }),
    ];

    const idx = indexGraph({
      generatedAt: "2027-01-02T00:00:00Z",
      nodes,
      edges,
      transitions: [],
      anchorObservations: [],
      serviceEnvs: {},
      drift: [],
      unplacedDrift: 0,
      sources: [],
    });

    const renderTrustSection = (edgeId: string) => {
      const seam = idx.edges.get(edgeId);
      if (!seam) throw new Error(`Missing edge ${edgeId}`);
      const posture = evaluateTrustPosture(seam, idx);
      const html = renderToStaticMarkup(
        createElement(SeamInspectorView, {
          idx,
          seam,
          githubOwner: null,
          onSelect: () => {},
          onFocusNodes: () => {},
          onRoot: () => {},
        }),
      );
      const sectionMatch = html.match(/<section><h3[^>]*>Trust posture &amp; anchors<\/h3>([\s\S]*?)<\/section>/);
      expect(sectionMatch).not.toBeNull();
      const sectionHtml = sectionMatch?.[1] ?? "";
      return { posture, sectionHtml, sectionText: stripTags(sectionHtml) };
    };

    // Door-inherited, seam-level, and whitespace-seam-fallback open-justified seams render OpenBecauseBadge once with no duplicate summary paragraph.
    for (const [edgeId, reason] of [
      ["e-open-door", "Public browser storefront ingress"],
      ["e-open-seam", "Direct seam justification"],
      ["e-open-blank-seam", "Public browser storefront ingress"],
    ] as const) {
      const { posture, sectionHtml, sectionText } = renderTrustSection(edgeId);
      expect(posture.status).toBe("open-justified");
      expect(sectionHtml).toContain('data-slot="open-because-badge"');
      expect(sectionHtml).not.toContain(`Open by design: ${reason}`);
      expect(sectionText.match(/Open by design/g)?.length ?? 0).toBe(1);
      expect(sectionText.match(new RegExp(reason, "g"))?.length ?? 0).toBe(1);
    }

    // Whitespace-only seam.open with no door fallback stays alarm-unanchored with summary visible and no blank badge.
    const blankOnly = renderTrustSection("e-blank-only");
    expect(blankOnly.posture.status).toBe("alarm-unanchored");
    expect(blankOnly.sectionHtml).not.toContain('data-slot="open-because-badge"');
    expect(blankOnly.sectionText).toContain(blankOnly.posture.summary);

    // Non-open-justified postures retain posture.summary; an anchored seam on an open door keeps both its anchor summary and OpenBecauseBadge.
    for (const edgeId of ["e-anchored", "e-anchored-with-open", "e-unanchored", "e-unprobed", "e-unobserved", "e-self-forgeable"] as const) {
      const { posture, sectionHtml, sectionText } = renderTrustSection(edgeId);
      expect(posture.status).not.toBe("open-justified");
      expect(sectionText).toContain(posture.summary);
      expect(sectionHtml.includes('data-slot="open-because-badge"')).toBe(edgeId === "e-anchored-with-open");
    }
  });
});

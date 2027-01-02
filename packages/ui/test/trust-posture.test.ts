import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  evaluateTrustPosture,
  explainMeta,
  indexGraph,
  TrustPostureBadge,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type TrustPostureResult,
  type TrustPostureStatus,
} from "../src/graph-lab/index.ts";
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
});

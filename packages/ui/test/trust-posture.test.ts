import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  anchorFreshness,
  buildSeamAgentPrompt,
  evaluateTrustPosture,
  explainMeta,
  formatFreshnessChip,
  indexGraph,
  seamCustodyReads,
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

  // admits: integration: evaluates real edges through evaluateTrustPosture -> TrustPostureBadge -> GraphChip + @ui-sdk/react/tooltip and verifies single-indicator DOM output (dotCount + svgCount === 1), aria-describedby linkage to the hidden glossary tooltip, and no adjacent duplicate status word across all 6 TrustPostureStatus variants.
  test("TrustPostureBadge renders each evaluated posture status once with a single leading indicator, ARIA-linked glossary tooltip, and zero duplicate status text", () => {
    for (const { status, expectedLabel, expectedTone, posture } of buildAllPostureCases()) {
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

      // Exactly one leading visual status indicator: GraphChip tone dot for dot-bearing tones, Globe icon for open-justified.
      const dotCount = (triggerInner.match(/<span aria-hidden="true"[^>]*><\/span>/g) ?? []).length;
      const svgCount = (triggerInner.match(/<svg\b/g) ?? []).length;
      const expectsDot = expectedTone !== "scope";
      expect({ status, dotCount, svgCount, totalIndicators: dotCount + svgCount }).toEqual({
        status,
        dotCount: expectsDot ? 1 : 0,
        svgCount: expectsDot ? 0 : 1,
        totalIndicators: 1,
      });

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

    // Missing glossary entry falls back to a bare chip without an empty tooltip trigger, tooltip node, or spurious icon.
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
    expect((fallbackHtml.match(/<span aria-hidden="true"[^>]*><\/span>/g) ?? []).length).toBe(0);
    expect((fallbackHtml.match(/<svg\b/g) ?? []).length).toBe(0);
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

  // admits: algorithmic: multi-branch freshness state precedence (stale > observed > failed > unobserved), finite clock/TTL guards, and whitespace-trimming chip qualifier joins cannot be proven by types or lint alone.
  test("anchorFreshness and formatFreshnessChip format sentence-case freshness labels across all states and clock/TTL/qualifier edge cases", () => {
    const now = Date.parse("2027-01-02T00:00:00Z");

    // Observed state: timed, zero-age/future-skew clamped, missing/invalid timestamp, and non-finite clock.
    const obs5m = anchorFreshness({ observed: true, observedAt: "2027-01-01T23:55:00Z" }, now);
    expect(obs5m).toEqual({ state: "observed", label: "Observed · 5m" });
    expect(anchorFreshness({ observed: true, observedAt: "2027-01-02T00:00:30Z" }, now)).toEqual({
      state: "observed",
      label: "Observed · 0s",
    });
    expect(anchorFreshness({ observed: true, observedAt: "2026-12-30T00:00:00Z" }, now)).toEqual({
      state: "observed",
      label: "Observed · 3d",
    });
    expect(anchorFreshness({ observed: true }, now)).toEqual({ state: "observed", label: "Observed" });
    expect(anchorFreshness({ observed: true, observedAt: "not-a-date" }, now)).toEqual({ state: "observed", label: "Observed" });
    expect(anchorFreshness({ observed: true, observedAt: "2027-01-01T23:55:00Z" }, Number.NaN)).toEqual({
      state: "observed",
      label: "Observed",
    });

    // Stale state takes precedence over observed=true/false and guards against non-positive or non-finite TTLs.
    const stale1h = anchorFreshness({ stale: true, observed: true, ttlSeconds: 3600 }, now);
    expect(stale1h).toEqual({ state: "stale", label: "Stale · >1h" });
    expect(anchorFreshness({ stale: true, observed: false, ttlSeconds: 90 }, now)).toEqual({
      state: "stale",
      label: "Stale · >1m",
    });
    expect(anchorFreshness({ stale: true }, now)).toEqual({ state: "stale", label: "Stale" });
    expect(anchorFreshness({ stale: true, ttlSeconds: 0 }, now)).toEqual({ state: "stale", label: "Stale" });
    expect(anchorFreshness({ stale: true, ttlSeconds: -30 }, now)).toEqual({ state: "stale", label: "Stale" });
    expect(anchorFreshness({ stale: true, ttlSeconds: Number.NaN }, now)).toEqual({ state: "stale", label: "Stale" });
    expect(anchorFreshness({ stale: true, ttlSeconds: Number.POSITIVE_INFINITY }, now)).toEqual({
      state: "stale",
      label: "Stale",
    });

    // Failed and unobserved states.
    const failed = anchorFreshness({ observed: false }, now);
    const unobserved = anchorFreshness({}, now);
    expect(failed).toEqual({ state: "failed", label: "Failed" });
    expect(unobserved).toEqual({ state: "unobserved", label: "Unobserved" });

    // Shared qualifier joiner trims and skips blanks without glyphs, ALL-CAPS, or stacked parentheticals.
    const formatted = [
      formatFreshnessChip(obs5m, "jwks"),
      formatFreshnessChip(obs5m, "  prod  "),
      formatFreshnessChip(obs5m, "   ", undefined),
      formatFreshnessChip(stale1h, "oidc"),
      formatFreshnessChip(failed, "tls-cert"),
      formatFreshnessChip(unobserved, "jwks"),
    ];
    expect(formatted).toEqual([
      "Observed · 5m · jwks",
      "Observed · 5m · prod",
      "Observed · 5m",
      "Stale · >1h · oidc",
      "Failed · tls-cert",
      "Unobserved · jwks",
    ]);
    for (const text of formatted) {
      expect(text).not.toMatch(/[✓◷⚠]/);
      expect(text).not.toMatch(/\b(OBSERVED|STALE|FAILED|UNOBSERVED)\b/);
      expect(text).not.toContain("(");
    }
  });
});

function buildCustodyGraph(): ReturnType<typeof indexGraph> {
  const nodes: readonly LabNode[] = [
    mkNode("srn:svc:webhook-ingest", "svc", "webhook-ingest", { owner: "platform" }),
    mkNode("srn:svc:auth-broker", "svc", "auth-broker", { owner: "identity" }),
    mkNode("srn:svc:checkout-api", "svc", "checkout-api", { owner: "commerce" }),
    mkNode("srn:door:webhook-ingest/billing", "door", "billing-hook", { owner: "webhook-ingest", exposure: "webhook" }),
    mkNode("srn:door:webhook-ingest/direct", "door", "direct-hook", { owner: "webhook-ingest", exposure: "webhook" }),
    mkNode("srn:door:checkout-api/orders", "door", "checkout-api/orders", { owner: "checkout-api", exposure: "binding" }),
    mkNode("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY", { owner: "platform" }),
    mkNode("srn:secret:JWT_SIGNING_PRIVATE_KEY", "secret", "JWT_SIGNING_PRIVATE_KEY", { owner: "identity" }),
    mkNode("srn:res:queue/events", "res", "queue/events", { owner: "platform" }),
    mkNode("srn:res:ledger-postgres", "res", "ledger-postgres", { owner: "finance" }),
    mkNode("srn:config:APP_ORIGIN", "config", "APP_ORIGIN", { owner: "commerce" }),
    mkNode("srn:config:SHARED_CONFIG", "config", "SHARED_CONFIG", { owner: "platform" }),
    mkNode("srn:config:DOOR_ONLY_CONFIG", "config", "DOOR_ONLY_CONFIG", { owner: "platform" }),
  ];

  const edges: readonly LabEdge[] = [
    // Service and direct door reads.
    mkEdge("r-ing-hmac", "srn:svc:webhook-ingest", "srn:secret:WEBHOOK_HMAC_KEY", { type: "reads" }),
    mkEdge("r-ing-queue", "srn:svc:webhook-ingest", "srn:res:queue/events", { type: "reads" }),
    mkEdge("r-ing-shared", "srn:svc:webhook-ingest", "srn:config:SHARED_CONFIG", { type: "reads" }),
    mkEdge("r-auth-jwt", "srn:svc:auth-broker", "srn:secret:JWT_SIGNING_PRIVATE_KEY", { type: "reads" }),
    mkEdge("r-auth-origin", "srn:svc:auth-broker", "srn:config:APP_ORIGIN", { type: "reads" }),
    mkEdge("r-auth-shared", "srn:svc:auth-broker", "srn:config:SHARED_CONFIG", { type: "reads" }),
    mkEdge("r-checkout-db", "srn:svc:checkout-api", "srn:res:ledger-postgres", { type: "reads" }),
    mkEdge("r-checkout-shared", "srn:svc:checkout-api", "srn:config:SHARED_CONFIG", { type: "reads" }),
    mkEdge("r-direct-door-only", "srn:door:webhook-ingest/direct", "srn:config:DOOR_ONLY_CONFIG", { type: "reads" }),
    mkEdge("r-direct-door-queue", "srn:door:webhook-ingest/direct", "srn:res:queue/events", { type: "reads" }),

    // Seams covering door->owner, direct-door->owner, owner->door, cross-service door->svc, svc->door, and door->door.
    mkEdge("e-bill-ing", "srn:door:webhook-ingest/billing", "srn:svc:webhook-ingest"),
    mkEdge("e-direct-ing", "srn:door:webhook-ingest/direct", "srn:svc:webhook-ingest"),
    mkEdge("e-ing-bill", "srn:svc:webhook-ingest", "srn:door:webhook-ingest/billing"),
    mkEdge("e-bill-checkout", "srn:door:webhook-ingest/billing", "srn:svc:checkout-api"),
    mkEdge("e-auth-orders", "srn:svc:auth-broker", "srn:door:checkout-api/orders", { via: "service-binding" }),
    mkEdge("e-bill-orders", "srn:door:webhook-ingest/billing", "srn:door:checkout-api/orders"),
  ];

  return indexGraph({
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
}

describe("graph-lab seamCustodyReads", () => {

  // admits: algorithmic: multi-branch endpoint ownership and direction attribution across door->owner, owner->door, direct door reads, cross-service door->svc, svc->door, door->door, and reads seams cannot be proven by types or lint alone.
  test("seamCustodyReads skips door owner expansion when opposite endpoint is the owning service while preserving cross-service and direct door reads", () => {
    const idx = buildCustodyGraph();
    const summaryOf = (edgeId: string) => {
      const edge = idx.edges.get(edgeId);
      if (!edge) throw new Error(`Missing edge ${edgeId}`);
      return seamCustodyReads(edge, idx).map((r) => ({
        name: r.node.name,
        side: r.side,
        isEstateHeldSecret: r.isEstateHeldSecret,
      }));
    };

    // door -> owning-service badges owning service's reads as callee, never both.
    expect(summaryOf("e-bill-ing")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "callee", isEstateHeldSecret: true },
      { name: "queue/events", side: "callee", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "callee", isEstateHeldSecret: false },
    ]);

    // Direct reads authored on the door itself remain attributed to caller (or both if both directly read the same target).
    expect(summaryOf("e-direct-ing")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "callee", isEstateHeldSecret: true },
      { name: "DOOR_ONLY_CONFIG", side: "caller", isEstateHeldSecret: false },
      { name: "queue/events", side: "both", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "callee", isEstateHeldSecret: false },
    ]);

    // Symmetric owning-service -> door badges owning service's reads as caller, never both.
    expect(summaryOf("e-ing-bill")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "caller", isEstateHeldSecret: true },
      { name: "queue/events", side: "caller", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "caller", isEstateHeldSecret: false },
    ]);

    // Cross-service doorA -> svcB keeps owner(doorA) reads as caller, svcB reads as callee, shared reads as both.
    expect(summaryOf("e-bill-checkout")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "caller", isEstateHeldSecret: true },
      { name: "ledger-postgres", side: "callee", isEstateHeldSecret: false },
      { name: "queue/events", side: "caller", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "both", isEstateHeldSecret: false },
    ]);

    // Cross-service svcA -> doorB keeps svcA reads as caller, owner(doorB) reads as callee, shared reads as both.
    expect(summaryOf("e-auth-orders")).toEqual([
      { name: "JWT_SIGNING_PRIVATE_KEY", side: "caller", isEstateHeldSecret: true },
      { name: "APP_ORIGIN", side: "caller", isEstateHeldSecret: false },
      { name: "ledger-postgres", side: "callee", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "both", isEstateHeldSecret: false },
    ]);

    // Cross-service doorA -> doorB keeps both doors' owners attributed to their respective sides.
    expect(summaryOf("e-bill-orders")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "caller", isEstateHeldSecret: true },
      { name: "ledger-postgres", side: "callee", isEstateHeldSecret: false },
      { name: "queue/events", side: "caller", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "both", isEstateHeldSecret: false },
    ]);

    // Direct reads edge retains caller attribution.
    expect(summaryOf("r-ing-hmac")).toEqual([
      { name: "WEBHOOK_HMAC_KEY", side: "caller", isEstateHeldSecret: true },
      { name: "queue/events", side: "caller", isEstateHeldSecret: false },
      { name: "SHARED_CONFIG", side: "caller", isEstateHeldSecret: false },
    ]);
  });

  // admits: integration: exercises real indexGraph -> seamCustodyReads -> buildSeamAgentPrompt YAML serialization across door-to-owner and cross-service seams (not covered by DOM browser tests).
  test("buildSeamAgentPrompt annotates door-to-owner custody reads as callee and preserves cross-service caller/callee annotations", () => {
    const idx = buildCustodyGraph();
    const doorToOwnerPrompt = buildSeamAgentPrompt({
      edge: idx.edges.get("e-bill-ing")!,
      idx,
      githubOwner: null,
    }).text;
    expect(doorToOwnerPrompt).toContain('- "srn:secret:WEBHOOK_HMAC_KEY" # callee, estate-held-secret');
    expect(doorToOwnerPrompt).toContain('- "srn:res:queue/events" # callee');
    expect(doorToOwnerPrompt).not.toContain("# both");

    const crossServicePrompt = buildSeamAgentPrompt({
      edge: idx.edges.get("e-auth-orders")!,
      idx,
      githubOwner: null,
    }).text;
    expect(crossServicePrompt).toContain('- "srn:secret:JWT_SIGNING_PRIVATE_KEY" # caller, estate-held-secret');
    expect(crossServicePrompt).toContain('- "srn:res:ledger-postgres" # callee');
    expect(crossServicePrompt).toContain('- "srn:config:SHARED_CONFIG" # both');
  });
});

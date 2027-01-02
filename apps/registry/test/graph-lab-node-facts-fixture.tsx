/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-node-facts.test.ts`.
 * Mounts real `GraphLab` with a door (`accepts` + `open`), object (`states` + `derivedFrom`),
 * wire (`refusals`), and calls seam so Chrome tests exercise compiled Tailwind CSS, skin tokens,
 * and `axe-core` WCAG 2.2 AA `<dl>` compliance across every Inspector fact group.
 */
import { GraphLab, type LabGraph, type LabNode } from "@sibylline-labs/ui/graph-lab";
import { createRoot } from "react-dom/client";

function node(
  id: string,
  kind: LabNode["kind"],
  name: string,
  owner: string,
  extra: Partial<LabNode> = {},
): LabNode {
  return {
    id,
    kind,
    name,
    owner,
    provenance: "authored",
    repos: ["platform"],
    envs: ["prod"],
    drift: null,
    driftCases: 0,
    ...extra,
  };
}

const GRAPH: LabGraph = {
  generatedAt: "2026-12-31T00:00:00Z",
  nodes: [
    node("srn:door:edge-gateway/checkout", "door", "edge-gateway/checkout", "edge-gateway", {
      exposure: "public",
      impactFloor: "U1",
      via: "https",
      envelope: "srn:wire:edge-gateway/checkout-result@1",
      accepts: ["srn:obj:auth-broker/session#verified", "srn:obj:auth-broker/session#delegated", "srn:principal:guest"],
      open: { because: "Public checkout ingress with optional verified session" },
    }),
    node("srn:obj:auth-broker/session", "obj", "session", "auth-broker", {
      alias: "Session",
      version: "1",
      states: {
        raw: { kind: "entry" },
        verified: { kind: "minted" },
        delegated: { kind: "minted", independent: true },
        revoked: { kind: "minted", terminal: true },
      },
      derivedFrom: ["srn:obj:auth-broker/credential"],
    }),
    node("srn:obj:auth-broker/credential", "obj", "credential", "auth-broker", {
      version: "1",
    }),
    node("srn:wire:edge-gateway/checkout-result@1", "wire", "checkout-result@1", "edge-gateway", {
      version: "1",
      refusals: [
        { code: "rate_limited", retryable: true },
        { code: "invalid_signature", retryable: false },
      ],
    }),
    node("srn:svc:checkout-api", "svc", "checkout-api", "commerce"),
  ],
  edges: [
    {
      id: "e-checkout-call",
      from: "srn:door:edge-gateway/checkout",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "https",
      pin: "v1",
      envelope: "srn:wire:edge-gateway/checkout-result@1",
      open: { because: "Public checkout ingress with optional verified session" },
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-session-read",
      from: "srn:svc:checkout-api",
      to: "srn:obj:auth-broker/session",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
  ],
  transitions: [],
  anchorObservations: [],
  serviceEnvs: {},
  drift: [],
  unplacedDrift: 0,
  sources: [],
};

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

const sel = new URLSearchParams(window.location.search).get("sel") ?? undefined;

createRoot(root).render(
  <main className="flex h-dvh min-h-0 flex-col">
    <GraphLab
      graph={GRAPH}
      title="Graph Lab"
      telemetryMode="snapshot"
      initialSearch={sel ? { sel } : undefined}
    />
  </main>,
);

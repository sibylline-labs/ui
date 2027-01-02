/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-objects-states.test.ts`.
 * Mounts real `<GraphLab>` with domain objects carrying 0, 1, 2, and 3 declared states so Chrome
 * tests exercise live `objectsLens` rendering, compiled Tailwind CSS, skin tokens, and layout checks.
 */
import { GraphLab, type LabGraph, type LabNode } from "@sibylline-labs/ui/graph-lab";
import { createRoot } from "react-dom/client";

const PUSHED_AT = "2026-12-21T14:00:00Z";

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
    envs: [],
    drift: null,
    driftCases: 0,
    source: "platform",
    ...extra,
  };
}

const NODES: readonly LabNode[] = [
  node("srn:door:edge-gateway/public", "door", "edge-gateway/public", "edge-gateway", {
    exposure: "public",
    open: { because: "Public storefront ingress" },
  }),
  node("srn:svc:edge-gateway", "svc", "edge-gateway", "platform"),
  node("srn:svc:auth-broker", "svc", "auth-broker", "identity"),
  node("srn:svc:checkout-api", "svc", "checkout-api", "commerce"),
  node("srn:svc:ledger-worker", "svc", "ledger-worker", "finance"),
  node("srn:secret:JWT_SIGNING_PRIVATE_KEY", "secret", "JWT_SIGNING_PRIVATE_KEY", "identity"),
  node("srn:obj:audit-note", "obj", "audit-note", "ledger-worker"),
  node("srn:obj:session", "obj", "session", "auth-broker", {
    states: {
      active: { kind: "entry" },
    },
  }),
  node("srn:obj:payment-auth", "obj", "payment-auth", "checkout-api", {
    alias: "PaymentAuthorization",
    states: {
      pending: { kind: "entry" },
      verified: { kind: "minted" },
    },
  }),
  node("srn:obj:settlement", "obj", "settlement", "ledger-worker", {
    states: {
      queued: { kind: "entry" },
      authorized: { kind: "minted" },
      settled: { kind: "minted", terminal: true },
    },
  }),
];

const GRAPH: LabGraph = {
  generatedAt: "2026-12-31T00:00:00Z",
  nodes: NODES,
  edges: [
    {
      id: "e-pub-gw",
      from: "srn:door:edge-gateway/public",
      to: "srn:svc:edge-gateway",
      type: "calls",
      via: "https",
      open: { because: "Public storefront ingress" },
      provenance: "authored",
      drift: null,
      source: "platform",
    },
    {
      id: "e-gw-auth",
      from: "srn:svc:edge-gateway",
      to: "srn:svc:auth-broker",
      type: "calls",
      via: "service-binding",
      in: ["srn:obj:session#active"],
      out: ["srn:obj:payment-auth#verified"],
      trustAnchors: { srn: "srn:secret:JWT_SIGNING_PRIVATE_KEY" },
      provenance: "authored",
      drift: null,
      source: "platform",
    },
    {
      id: "e-auth-checkout",
      from: "srn:svc:auth-broker",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "service-binding",
      in: ["srn:obj:payment-auth#verified"],
      out: ["srn:obj:settlement#authorized"],
      trustAnchors: { srn: "srn:secret:JWT_SIGNING_PRIVATE_KEY" },
      provenance: "authored",
      drift: null,
      source: "platform",
    },
    {
      id: "e-checkout-ledger",
      from: "srn:svc:checkout-api",
      to: "srn:svc:ledger-worker",
      type: "calls",
      via: "queue",
      in: ["srn:obj:settlement#authorized"],
      out: ["srn:obj:settlement#settled"],
      trustAnchors: { srn: "srn:secret:JWT_SIGNING_PRIVATE_KEY" },
      provenance: "authored",
      drift: null,
      source: "platform",
    },
    {
      id: "e-auth-jwt",
      from: "srn:svc:auth-broker",
      to: "srn:secret:JWT_SIGNING_PRIVATE_KEY",
      type: "reads",
      provenance: "authored",
      drift: null,
      source: "platform",
    },
  ],
  transitions: [],
  anchorObservations: [],
  serviceEnvs: {},
  drift: [],
  unplacedDrift: 0,
  sources: [{ source: "platform", appliedAt: PUSHED_AT, nodeCount: NODES.length }],
};

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
  <main className="flex h-dvh min-h-0 flex-col">
    <GraphLab graph={GRAPH} title="Graph Lab" telemetryMode="snapshot" />
  </main>,
);

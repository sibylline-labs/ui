/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-anchor-freshness.test.ts`.
 * Mounts real `GraphLab` with probed trust-root resources in all four freshness states
 * (observed with age and env, stale past TTL, failed, unobserved) and a compound `allOf`/`anyOf`
 * seam referencing all four so Chrome tests verify both `AnchorBlastSection` and `TrustFormulaTree`.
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
  generatedAt: "2027-01-02T00:00:00Z",
  nodes: [
    node("srn:svc:edge-gateway", "svc", "edge-gateway", "platform"),
    node("srn:svc:auth-broker", "svc", "auth-broker", "identity"),
    node("srn:svc:checkout-api", "svc", "checkout-api", "commerce"),
    node("srn:svc:webhook-ingest", "svc", "webhook-ingest", "platform"),
    node("srn:res:vendor/jwks", "res", "jwks", "identity", {
      probe: "jwks",
      observed: true,
      observedAt: "2027-01-01T23:55:00Z",
      env: "prod",
    }),
    node("srn:res:vendor/oidc-certs", "res", "oidc-certs", "identity", {
      probe: "oidc",
      observed: true,
      stale: true,
      ttlSeconds: 3600,
    }),
    node("srn:res:vendor/webhook-cert", "res", "webhook-cert", "platform", {
      probe: "tls-cert",
      observed: false,
    }),
    node("srn:res:vendor/partner-jwks", "res", "partner-jwks", "commerce", {
      probe: "jwks",
    }),
  ],
  edges: [
    {
      id: "e-auth-jwks",
      from: "srn:svc:auth-broker",
      to: "srn:res:vendor/jwks",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-auth-oidc",
      from: "srn:svc:auth-broker",
      to: "srn:res:vendor/oidc-certs",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-ing-cert",
      from: "srn:svc:webhook-ingest",
      to: "srn:res:vendor/webhook-cert",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-co-partner",
      from: "srn:svc:checkout-api",
      to: "srn:res:vendor/partner-jwks",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-gw-auth",
      from: "srn:svc:edge-gateway",
      to: "srn:svc:auth-broker",
      type: "calls",
      via: "service-binding",
      trustAnchors: {
        allOf: [
          { srn: "srn:res:vendor/jwks" },
          {
            anyOf: [
              { srn: "srn:res:vendor/oidc-certs" },
              { srn: "srn:res:vendor/webhook-cert" },
              { srn: "srn:res:vendor/partner-jwks" },
            ],
          },
        ],
      },
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-auth-co",
      from: "srn:svc:auth-broker",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "service-binding",
      trustAnchors: { srn: "srn:res:vendor/jwks" },
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-ing-co",
      from: "srn:svc:webhook-ingest",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "queue",
      trustAnchors: { srn: "srn:res:vendor/webhook-cert" },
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

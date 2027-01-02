/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-trust-formula-rows.test.ts`.
 * Mounts real `GraphLab` with:
 * - `e-gw-auth`: compound `allOf` / nested `anyOf` seam exercising single-line nested rows
 *   (`vendor/jwks`, `vendor/oidc-certs`, `vendor/webhook-cert`, `vendor/partner-jwks`).
 * - `e-deep-wrap`: deeply nested `anyOf` / `allOf` / `anyOf` seam exercising long underscore
 *   identifiers (`self-forges`), medium label + long freshness chip, non-clickable missing-node
 *   `<div>` rows (`unprobed`), and `depth = 2` nesting (`external` + `Unobserved`).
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
    node("srn:obj:core/Order", "obj", "Order", "commerce", {
      states: { verified: { kind: "minted", independent: true } },
    }),
    node(
      "srn:secret:identity-platform-eu-west/JWT_SIGNING_PRIVATE_KEY",
      "secret",
      "JWT_SIGNING_PRIVATE_KEY",
      "identity-platform-eu-west",
    ),
    node("srn:secret:vendor/EXT_PARTNER_SIGNING_KEY", "secret", "EXT_PARTNER_SIGNING_KEY", "vendor"),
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
    node("srn:res:vendor/partner-jwks-observed", "res", "partner-jwks-observed", "commerce", {
      probe: "jwks",
      observed: true,
      observedAt: "2027-01-01T23:55:00Z",
      env: "prod",
    }),
  ],
  edges: [
    {
      id: "e-auth-estate-secret",
      from: "srn:svc:auth-broker",
      to: "srn:secret:identity-platform-eu-west/JWT_SIGNING_PRIVATE_KEY",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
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
      id: "e-deep-wrap",
      from: "srn:svc:auth-broker",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "service-binding",
      out: ["srn:obj:core/Order#verified"],
      trustAnchors: {
        anyOf: [
          { srn: "srn:secret:identity-platform-eu-west/JWT_SIGNING_PRIVATE_KEY" },
          {
            allOf: [
              { srn: "srn:res:vendor/partner-jwks-observed" },
              { srn: "srn:res:vendor/unprobed-missing-node" },
              {
                anyOf: [
                  { srn: "srn:secret:vendor/EXT_PARTNER_SIGNING_KEY" },
                  { srn: "srn:res:vendor/partner-jwks" },
                ],
              },
            ],
          },
        ],
      },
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

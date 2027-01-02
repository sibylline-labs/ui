/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-resource-blast.test.ts`.
 * Mounts real `GraphLab` with probed/observed and unprobed trust-root resources, a multi-reader
 * plain resource (with duplicate `reads` edges), an isolated plain resource, and an estate-held
 * secret so Chrome tests exercise compiled Tailwind CSS, skin tokens, and WCAG 2.2 AA contrast.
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
    node("srn:svc:webhook-ingest", "svc", "webhook-ingest", "platform"),
    node("srn:svc:auth-broker", "svc", "auth-broker", "identity"),
    node("srn:svc:checkout-api", "svc", "checkout-api", "commerce"),
    node("srn:svc:ledger-worker", "svc", "ledger-worker", "finance"),
    node("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY", "platform"),
    node("srn:res:queue/shared-events", "res", "queue/shared-events", "platform"),
    node("srn:res:vendor/jwks", "res", "jwks", "identity", {
      probe: "jwks",
      observed: true,
      observedAt: "2027-01-01T23:55:00Z",
    }),
    node("srn:res:vendor/unprobed-anchor", "res", "unprobed-anchor", "identity"),
    node("srn:res:isolated-bucket", "res", "isolated-bucket", "platform"),
  ],
  edges: [
    {
      id: "e-ing-hmac",
      from: "srn:svc:webhook-ingest",
      to: "srn:secret:WEBHOOK_HMAC_KEY",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-ing-shared-1",
      from: "srn:svc:webhook-ingest",
      to: "srn:res:queue/shared-events",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-ing-shared-2",
      from: "srn:svc:webhook-ingest",
      to: "srn:res:queue/shared-events",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-co-shared",
      from: "srn:svc:checkout-api",
      to: "srn:res:queue/shared-events",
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
      id: "e-ing-auth",
      from: "srn:svc:webhook-ingest",
      to: "srn:svc:auth-broker",
      type: "calls",
      via: "service-binding",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-auth-co",
      from: "srn:svc:auth-broker",
      to: "srn:svc:checkout-api",
      type: "calls",
      via: "service-binding",
      trustAnchors: { srn: "srn:res:vendor/unprobed-anchor" },
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-co-ledger",
      from: "srn:svc:checkout-api",
      to: "srn:svc:ledger-worker",
      type: "calls",
      via: "queue",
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

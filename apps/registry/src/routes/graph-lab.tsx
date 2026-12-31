import { GraphLab, labGraphFromPragma, type PragmaGraphJson } from "@sibylline-labs/ui/graph-lab";
import { createFileRoute, Link } from "@tanstack/react-router";

const DEMO_GRAPH: PragmaGraphJson = {
  schema_version: "2.0.0-alpha5",
  generated_at: "2026-12-31T00:00:00Z",
  nodes: [
    { id: "srn:svc:edge-gateway", kind: "svc", name: "edge-gateway", owner: "platform", provenance: "authored" },
    { id: "srn:svc:auth-broker", kind: "svc", name: "auth-broker", owner: "identity", provenance: "authored" },
    { id: "srn:svc:checkout-api", kind: "svc", name: "checkout-api", owner: "commerce", provenance: "authored" },
    { id: "srn:svc:ledger-worker", kind: "svc", name: "ledger-worker", owner: "finance", provenance: "authored" },
    { id: "srn:svc:audit-sink", kind: "svc", name: "audit-sink", owner: "security", provenance: "authored" },
    {
      id: "srn:door:edge-gateway/public",
      kind: "door",
      name: "edge-gateway/public",
      owner: "platform",
      exposure: "public",
      open: { because: "Public browser storefront ingress" },
      provenance: "authored",
    },
    {
      id: "srn:door:auth-broker/verify",
      kind: "door",
      name: "auth-broker/verify",
      owner: "identity",
      exposure: "binding",
      provenance: "authored",
    },
    {
      id: "srn:door:checkout-api/orders",
      kind: "door",
      name: "checkout-api/orders",
      owner: "commerce",
      exposure: "binding",
      provenance: "authored",
    },
    {
      id: "srn:door:ledger-worker/post",
      kind: "door",
      name: "ledger-worker/post",
      owner: "finance",
      exposure: "queue",
      provenance: "authored",
    },
    {
      id: "srn:door:audit-sink/ingest",
      kind: "door",
      name: "audit-sink/ingest",
      owner: "security",
      exposure: "queue",
      provenance: "authored",
    },
    {
      id: "srn:secret:JWT_SIGNING_PRIVATE_KEY",
      kind: "secret",
      name: "JWT_SIGNING_PRIVATE_KEY",
      owner: "identity",
      provenance: "authored",
    },
    {
      id: "srn:res:ledger-postgres",
      kind: "res",
      name: "ledger-postgres",
      owner: "finance",
      provenance: "authored",
    },
  ],
  edges: [
    { id: "e-gw-auth", from: "srn:svc:edge-gateway", to: "srn:door:auth-broker/verify", type: "calls", via: "service-binding", provenance: "authored" },
    { id: "e-gw-checkout", from: "srn:svc:edge-gateway", to: "srn:door:checkout-api/orders", type: "calls", via: "service-binding", provenance: "authored" },
    { id: "e-checkout-ledger", from: "srn:svc:checkout-api", to: "srn:door:ledger-worker/post", type: "calls", via: "queue", provenance: "authored" },
    { id: "e-gw-audit", from: "srn:svc:edge-gateway", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored" },
    { id: "e-ledger-audit", from: "srn:svc:ledger-worker", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored" },
    { id: "e-auth-key", from: "srn:svc:auth-broker", to: "srn:secret:JWT_SIGNING_PRIVATE_KEY", type: "reads", provenance: "authored" },
    { id: "e-ledger-db", from: "srn:svc:ledger-worker", to: "srn:res:ledger-postgres", type: "reads", provenance: "authored" },
  ],
};

const GRAPH = labGraphFromPragma(DEMO_GRAPH);

function GraphLabShowcase() {
  return (
    <main className="flex h-dvh min-h-0 flex-col">
      <GraphLab
        graph={GRAPH}
        title="Graph Lab"
        telemetryMode="snapshot"
        headerLinks={
          <Link to="/" className="text-micro text-ink-3 underline-offset-2 hover:text-ink hover:underline">
            Registry
          </Link>
        }
      />
    </main>
  );
}

export const Route = createFileRoute("/graph-lab")({ component: GraphLabShowcase });

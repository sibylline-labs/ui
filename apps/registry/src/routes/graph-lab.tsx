import { GraphLab, type LabGraph, type LabNode } from "@sibylline-labs/ui/graph-lab";
import { createFileRoute, Link } from "@tanstack/react-router";

const PUSHED_AT = "2026-12-21T14:00:00Z";

function node(
  id: string,
  kind: LabNode["kind"],
  name: string,
  owner: string,
  source?: string,
  extra: Partial<LabNode> = {},
): LabNode {
  return {
    id,
    kind,
    name,
    owner,
    provenance: "authored",
    repos: source ? [source] : [],
    envs: [],
    drift: null,
    driftCases: 0,
    ...(source !== undefined ? { source } : {}),
    ...extra,
  };
}

const NODES: readonly LabNode[] = [
  // Layer 0 — ingress doors, domain objects, wire envelope, and shared boundary gates/configs.
  node("srn:door:edge-gateway/public", "door", "edge-gateway/public", "edge-gateway", "storefront", {
    exposure: "public",
    open: { because: "Public browser storefront ingress" },
  }),
  node("srn:door:webhook-ingest/billing", "door", "billing-hook", "webhook-ingest", "storefront", { exposure: "webhook" }),
  node("srn:door:webhook-ingest/events", "door", "webhook-events", "webhook-ingest", "storefront", { exposure: "webhook" }),
  node("srn:door:auth-broker/jwks", "door", "jwks", "auth-broker", "platform", { exposure: "public" }),
  node("srn:obj:session", "obj", "session", "auth-broker", "platform"),
  node("srn:obj:order", "obj", "order", "checkout-api", "platform"),
  node("srn:obj:invoice", "obj", "invoice", "ledger-worker", "platform"),
  node("srn:wire:api-result@1", "wire", "api-result@1", "edge-gateway", "storefront"),
  node("srn:flag:checkout_v2", "flag", "checkout_v2", "checkout-api"),
  node("srn:flag:strict_origin", "flag", "strict_origin", "edge-gateway"),
  node("srn:flag:audit_stream", "flag", "audit_stream", "audit-sink"),
  node("srn:config:rate_limit_per_minute", "config", "rate_limit_per_minute", "edge-gateway"),
  node("srn:config:session_ttl_days", "config", "session_ttl_days", "auth-broker"),
  node("srn:config:trial_days", "config", "trial_days", "checkout-api"),

  // Layer 1 — edge services.
  node("srn:svc:edge-gateway", "svc", "edge-gateway", "platform", "storefront"),
  node("srn:svc:webhook-ingest", "svc", "webhook-ingest", "platform", "storefront"),

  // Layer 2 — identity & message broker.
  node("srn:svc:auth-broker", "svc", "auth-broker", "identity", "platform"),
  node("srn:secret:WEBHOOK_HMAC_KEY", "secret", "WEBHOOK_HMAC_KEY", "platform", "platform"),
  node("srn:res:queue/events", "res", "queue/events", "platform", "platform"),

  // Layer 3 — core commerce services & doors.
  node("srn:svc:checkout-api", "svc", "checkout-api", "commerce", "platform"),
  node("srn:svc:catalog-api", "svc", "catalog-api", "commerce", "platform"),
  node("srn:door:checkout-api/orders", "door", "checkout-api/orders", "checkout-api", "platform", { exposure: "binding" }),
  node("srn:config:APP_ORIGIN", "config", "APP_ORIGIN", "commerce", "platform"),

  // Layer 4 — settlement, audit, stores & signing secrets.
  node("srn:svc:ledger-worker", "svc", "ledger-worker", "finance", "platform"),
  node("srn:svc:audit-sink", "svc", "audit-sink", "security", "platform"),
  node("srn:door:audit-sink/ingest", "door", "audit-sink/ingest", "audit-sink", "platform", { exposure: "queue" }),
  node("srn:res:ledger-postgres", "res", "ledger-postgres", "finance", "platform"),
  node("srn:secret:JWT_SIGNING_PRIVATE_KEY", "secret", "JWT_SIGNING_PRIVATE_KEY", "identity", "platform"),
  node("srn:secret:LEDGER_SIGNING_KEY", "secret", "LEDGER_SIGNING_KEY", "finance", "platform"),
  node("srn:config:SETTLEMENT_TTL", "config", "SETTLEMENT_TTL", "finance", "platform"),
];

const GRAPH: LabGraph = {
  generatedAt: "2026-12-31T00:00:00Z",
  nodes: NODES,
  edges: [
    // Layer 0 -> Layer 1
    { id: "e-pub-gw", from: "srn:door:edge-gateway/public", to: "srn:svc:edge-gateway", type: "calls", via: "https", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-bill-ing", from: "srn:door:webhook-ingest/billing", to: "srn:svc:webhook-ingest", type: "calls", via: "https", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-ev-ing", from: "srn:door:webhook-ingest/events", to: "srn:svc:webhook-ingest", type: "calls", via: "https", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-jwks-auth", from: "srn:door:auth-broker/jwks", to: "srn:svc:auth-broker", type: "calls", via: "https", provenance: "authored", drift: null, source: "platform" },
    // Layer 1 -> Layer 2
    { id: "e-gw-auth", from: "srn:svc:edge-gateway", to: "srn:svc:auth-broker", type: "calls", via: "service-binding", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-ing-auth", from: "srn:svc:webhook-ingest", to: "srn:svc:auth-broker", type: "calls", via: "service-binding", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-ing-hmac", from: "srn:svc:webhook-ingest", to: "srn:secret:WEBHOOK_HMAC_KEY", type: "reads", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-ing-queue", from: "srn:svc:webhook-ingest", to: "srn:res:queue/events", type: "reads", provenance: "authored", drift: null, source: "storefront" },
    // Layer 2 -> Layer 3
    { id: "e-auth-checkout", from: "srn:svc:auth-broker", to: "srn:svc:checkout-api", type: "calls", via: "service-binding", provenance: "authored", drift: null, source: "platform" },
    { id: "e-auth-catalog", from: "srn:svc:auth-broker", to: "srn:svc:catalog-api", type: "calls", via: "service-binding", provenance: "authored", drift: null, source: "platform" },
    { id: "e-auth-orders", from: "srn:svc:auth-broker", to: "srn:door:checkout-api/orders", type: "calls", via: "service-binding", provenance: "authored", drift: null, source: "platform" },
    { id: "e-auth-origin", from: "srn:svc:auth-broker", to: "srn:config:APP_ORIGIN", type: "reads", provenance: "authored", drift: null, source: "platform" },
    // Layer 3 -> Layer 4
    { id: "e-checkout-ledger", from: "srn:svc:checkout-api", to: "srn:svc:ledger-worker", type: "calls", via: "queue", provenance: "authored", drift: null, source: "platform" },
    { id: "e-checkout-audit", from: "srn:svc:checkout-api", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored", drift: null, source: "platform" },
    { id: "e-catalog-audit", from: "srn:svc:catalog-api", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored", drift: null, source: "platform" },
    { id: "e-checkout-db", from: "srn:svc:checkout-api", to: "srn:res:ledger-postgres", type: "reads", provenance: "authored", drift: null, source: "platform" },
    { id: "e-catalog-key", from: "srn:svc:catalog-api", to: "srn:secret:LEDGER_SIGNING_KEY", type: "reads", provenance: "authored", drift: null, source: "platform" },
    { id: "e-catalog-ttl", from: "srn:svc:catalog-api", to: "srn:config:SETTLEMENT_TTL", type: "reads", provenance: "authored", drift: null, source: "platform" },
    // Skip-layer arcs (Layer 0 -> Layer 3 and Layer 2 -> Layer 4) to exercise heading-clear bypass routing.
    { id: "e-pub-checkout", from: "srn:door:edge-gateway/public", to: "srn:svc:checkout-api", type: "calls", via: "https", provenance: "authored", drift: null, source: "storefront" },
    { id: "e-auth-audit", from: "srn:svc:auth-broker", to: "srn:svc:audit-sink", type: "calls", via: "queue", provenance: "authored", drift: null, source: "platform" },
    { id: "e-auth-jwt", from: "srn:svc:auth-broker", to: "srn:secret:JWT_SIGNING_PRIVATE_KEY", type: "reads", provenance: "authored", drift: null, source: "platform" },
    { id: "e-gw-audit", from: "srn:svc:edge-gateway", to: "srn:door:audit-sink/ingest", type: "calls", via: "queue", provenance: "authored", drift: null, source: "storefront" },
  ],
  transitions: [],
  anchorObservations: [],
  serviceEnvs: {},
  drift: [],
  unplacedDrift: 0,
  sources: [
    { source: "storefront", appliedAt: PUSHED_AT, nodeCount: NODES.filter((n) => n.source === "storefront").length },
    { source: "platform", appliedAt: PUSHED_AT, nodeCount: NODES.filter((n) => n.source === "platform").length },
  ],
};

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

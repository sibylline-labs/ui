/**
 * Test-only browser fixture for `apps/registry/test/graph-lab-identifier-wrapping.test.ts`.
 * Mounts real `GraphLab` with extra-long `SCREAMING_SNAKE_CASE` secret identifiers so phone
 * (`375x812`) `AskPanel` overlays and full-screen `NodeView` headings genuinely wrap across
 * multiple lines and prove token-boundary line breaking under compiled Tailwind CSS and all skins.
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
    node("srn:svc:auth-broker", "svc", "auth-broker", "identity"),
    node("srn:svc:ledger-worker", "svc", "ledger-worker", "finance"),
    node(
      "srn:secret:PLATFORM_PRODUCTION_JWT_SIGNING_PRIVATE_KEY",
      "secret",
      "PLATFORM_PRODUCTION_JWT_SIGNING_PRIVATE_KEY",
      "identity",
    ),
    node("srn:secret:LEDGER_SETTLEMENT_SIGNING_KEY", "secret", "LEDGER_SETTLEMENT_SIGNING_KEY", "finance"),
  ],
  edges: [
    {
      id: "e-auth-jwt",
      from: "srn:svc:auth-broker",
      to: "srn:secret:PLATFORM_PRODUCTION_JWT_SIGNING_PRIVATE_KEY",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-ledger-key",
      from: "srn:svc:ledger-worker",
      to: "srn:secret:LEDGER_SETTLEMENT_SIGNING_KEY",
      type: "reads",
      provenance: "authored",
      drift: null,
    },
    {
      id: "e-auth-ledger",
      from: "srn:svc:auth-broker",
      to: "srn:svc:ledger-worker",
      type: "calls",
      via: "service-binding",
      trustAnchors: { srn: "srn:secret:PLATFORM_PRODUCTION_JWT_SIGNING_PRIVATE_KEY" },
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

const params = new URLSearchParams(window.location.search);
const sel = params.get("sel") ?? undefined;
const ask = params.get("ask") === "secrets" ? ("secrets" as const) : undefined;

createRoot(root).render(
  <main className="flex h-dvh min-h-0 flex-col">
    <GraphLab
      graph={GRAPH}
      title="Graph Lab"
      telemetryMode="snapshot"
      initialSearch={{ ...(ask ? { ask } : {}), ...(sel ? { sel } : {}) }}
    />
  </main>,
);

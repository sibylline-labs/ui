/**
 * Copyable, self-contained Pragma 2.0 YAML agent handoff prompts.
 * Never includes secret values; carries boolean `trust_anchors`, `open.because`, `in`/`out`,
 * `envelope`, `guards`, `reads` custody, and root-of-trust blast radius.
 */
import { type LabEdge, type LabNode, resolveSiteHref } from "./model.ts";
import type { GraphIndex } from "./scene.ts";
import { declarationsOf, pragmaGap } from "./seam-inspector.ts";
import {
  auditAnchorBlastRadius,
  evaluateTrustPosture,
  isTrustRootNode,
  resolvePrincipalChip,
  seamCustodyReads,
} from "./trust.ts";

export type PromptResult = {
  readonly text: string;
  readonly lines: number;
  readonly tokens: number;
};

export type NodeRecordSummary = {
  readonly observed: readonly { readonly env: string }[];
  readonly drift: readonly unknown[];
  readonly verdicts: readonly unknown[];
  readonly audit: readonly { readonly action: string; readonly type: string; readonly actor: string; readonly at: string }[];
};

const MAX_NEIGHBOR_ROWS = 40;

const PREAMBLE = [
  "# Architecture Context (exported from Graph Lab · Pragma 2.0)",
  "# SRN grammar: srn:<svc|door|res|obj|wire|secret|flag|config>:<locator>. Edges: calls | reads.",
  "# Guardrails: never print secret values or read .secret.env; verify CLI verbs with `--help` before running.",
];

function finalize(lines: readonly string[]): PromptResult {
  const text = lines.join("\n");
  return { text, lines: lines.length, tokens: Math.ceil(text.length / 4) };
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

function yamlComment(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

function formatDeclsYaml(decls: ReturnType<typeof declarationsOf>, githubOwner: string | null): string[] {
  if (decls.length === 0) return ["declarations: [] # none recorded in graph"];
  const out = ["declarations:"];
  for (const d of decls) {
    const href = resolveSiteHref(d, githubOwner);
    const linePart = d.line !== undefined ? `:${d.line}` : "";
    const sym = d.symbol ? `#${d.symbol}` : "";
    const sha = d.commitSha ? ` @ ${d.commitSha.slice(0, 8)}` : "";
    const prefix = d.repo !== "" ? `${d.repo}/` : "";
    out.push(`  - site: ${yamlString(`${prefix}${d.path}${linePart}${sym}${sha}`)}`);
    if (href) out.push(`    url: ${yamlString(href)}`);
  }
  return out;
}

export function buildNodeAgentPrompt(opts: {
  readonly node: LabNode;
  readonly idx: GraphIndex;
  readonly includeNeighbors: boolean;
  readonly githubOwner: string | null;
  readonly detail?: NodeRecordSummary | null;
}): PromptResult {
  const { node, idx, includeNeighbors, githubOwner, detail } = opts;
  const out = idx.out.get(node.id) ?? [];
  const inn = idx.in.get(node.id) ?? [];
  const decls = declarationsOf(node);

  const lines: string[] = [
    ...PREAMBLE,
    "",
    "subject:",
    `  srn: ${yamlString(node.id)}`,
    `  kind: ${node.kind}`,
    `  name: ${yamlString(node.name)}`,
    `  owner: ${yamlString(node.owner)}`,
    `  provenance: ${yamlString(node.provenance)}`,
    `  edges_in: ${inn.length}`,
    `  edges_out: ${out.length}`,
    `  open_drift: ${node.driftCases}`,
  ];
  if (node.exposure) lines.push(`  exposure: ${yamlString(node.exposure)}`);
  if (node.impactFloor) lines.push(`  impact_floor: ${yamlString(node.impactFloor)}`);
  if (node.open) lines.push(`  open_because: ${yamlString(node.open.because)}`);
  if (node.envelope) lines.push(`  envelope: ${yamlString(node.envelope)}`);
  if (node.alias) lines.push(`  alias: ${yamlString(node.alias)}`);
  if (node.probe) lines.push(`  probe: ${yamlString(node.probe)}`);
  if (node.observed !== undefined) lines.push(`  observed: ${node.observed}`);
  if (node.env) lines.push(`  env: ${yamlString(node.env)}`);

  if (node.kind === "secret" || node.kind === "res") {
    const blast = auditAnchorBlastRadius(node.id, idx);
    const isTrustRoot = isTrustRootNode(node, blast);
    const hasBlast =
      isTrustRoot ||
      blast.readers.length > 0 ||
      blast.doors.length > 0 ||
      blast.services.length > 0;
    if (hasBlast) {
      lines.push(isTrustRoot ? "  trust_root_blast_radius:" : "  resource_blast_radius:");
      if (node.kind === "secret") {
        lines.push(`    estate_held_secret: ${blast.isEstateHeld}`);
        lines.push(`    custodians: [${blast.custodians.map((c) => yamlString(c.id)).join(", ")}]`);
      } else {
        lines.push(`    readers: [${blast.readers.map((r) => yamlString(r.id)).join(", ")}]`);
      }
      if (isTrustRoot) {
        lines.push(`    anchored_edges: ${blast.anchoredEdges.length}`);
      }
      lines.push(`    impacted_doors: [${blast.doors.map((d) => yamlString(d.id)).join(", ")}]`);
      lines.push(`    impacted_services: [${blast.services.map((s) => yamlString(s.id)).join(", ")}]`);
    }
  }
  lines.push(...formatDeclsYaml(decls, githubOwner));

  if (detail) {
    lines.push("live_record:");
    lines.push(`  observed_envs: [${detail.observed.map((o) => yamlString(o.env)).join(", ")}]`);
    lines.push(`  open_drift_cases: ${detail.drift.length}`);
    lines.push(`  probe_verdicts: ${detail.verdicts.length}`);
    lines.push(`  audit_events: ${detail.audit.length}`);
    const latest = detail.audit[0];
    if (latest) lines.push(`  last_change: ${yamlString(`${latest.action} (${latest.type}) by ${latest.actor} at ${latest.at}`)}`);
  }

  if (includeNeighbors) {
    lines.push("", inn.length === 0 ? "direct_inbound: []" : "direct_inbound:");
    for (const e of inn.slice(0, MAX_NEIGHBOR_ROWS)) {
      const fromName = idx.nodes.get(e.from)?.name ?? e.from;
      const posture = e.type === "calls" ? evaluateTrustPosture(e, idx).status : "reads";
      lines.push(`  - ${yamlString(`${fromName} --[${e.type}${e.via ? ` via=${e.via}` : ""} (${posture})]--> ${node.name}`)}`);
    }
    lines.push("", out.length === 0 ? "direct_outbound: []" : "direct_outbound:");
    for (const e of out.slice(0, MAX_NEIGHBOR_ROWS)) {
      const toName = idx.nodes.get(e.to)?.name ?? e.to;
      const posture = e.type === "calls" ? evaluateTrustPosture(e, idx).status : "reads";
      lines.push(`  - ${yamlString(`${node.name} --[${e.type}${e.via ? ` via=${e.via}` : ""} (${posture})]--> ${toName}`)}`);
    }
  }

  lines.push("", "task: |");
  lines.push(`  Inspect ${yamlComment(node.name)} (${yamlComment(node.id)}) from its declarations above and confirm trust posture and blast radius before making changes.`);
  return finalize(lines);
}

export function buildSeamAgentPrompt(opts: {
  readonly edge: LabEdge;
  readonly idx: GraphIndex;
  readonly githubOwner: string | null;
}): PromptResult {
  const { edge, idx, githubOwner } = opts;
  const fromName = idx.nodes.get(edge.from)?.name ?? edge.from;
  const toName = idx.nodes.get(edge.to)?.name ?? edge.to;
  const posture = edge.type === "calls" ? evaluateTrustPosture(edge, idx) : null;
  const custody = seamCustodyReads(edge, idx);
  const decls = declarationsOf(edge);

  const lines: string[] = [
    ...PREAMBLE,
    "",
    "seam:",
    `  id: ${yamlString(edge.id)}`,
    `  type: ${edge.type}`,
    `  from: ${yamlString(edge.from)} # ${yamlComment(fromName)}`,
    `  to: ${yamlString(edge.to)} # ${yamlComment(toName)}`,
    `  via: ${yamlString(edge.via ?? "unstated")}`,
    `  provenance: ${yamlString(edge.provenance)}`,
  ];
  if (edge.pin) lines.push(`  pin: ${yamlString(edge.pin)}`);
  if (edge.envelope) lines.push(`  envelope: ${yamlString(edge.envelope)}`);
  if (edge.in && edge.in.length > 0) {
    lines.push("  in:");
    for (const s of edge.in) {
      const chip = resolvePrincipalChip(idx, s);
      lines.push(`    - ${yamlString(s)}${chip.aliased ? ` # ${chip.label}` : ""}`);
    }
  }
  if (edge.out && edge.out.length > 0) {
    lines.push("  out:");
    for (const s of edge.out) {
      const chip = resolvePrincipalChip(idx, s);
      lines.push(`    - ${yamlString(s)}${chip.aliased ? ` # ${chip.label}` : ""}`);
    }
  }
  if (edge.guards && edge.guards.length > 0) lines.push(`  guards: [${edge.guards.map(yamlString).join(", ")}]`);
  if (edge.open) lines.push(`  open_because: ${yamlString(edge.open.because)}`);
  if (posture) {
    lines.push("  trust_posture:");
    lines.push(`    status: ${posture.status}`);
    lines.push(`    formula: ${yamlString(posture.formula)}`);
    lines.push(`    summary: ${yamlString(posture.summary)}`);
    lines.push(`  trust_anchors: ${JSON.stringify(edge.trustAnchors ?? null)}`);
  }
  if (custody.length > 0) {
    lines.push("  reads_custody:");
    for (const row of custody) {
      lines.push(`    - ${yamlString(row.node.id)} # ${row.side}${row.isEstateHeldSecret ? ", estate-held-secret" : ""}`);
    }
  }
  lines.push(...formatDeclsYaml(decls, githubOwner));
  lines.push("", "task: |");
  lines.push(`  Verify the ${yamlComment(fromName)} -> ${yamlComment(toName)} (${edge.type}) seam at every declaration above and confirm its trust_anchors / custody before editing.`);
  return finalize(lines);
}

const PRAGMA_CALLS = ["@", "pragma", ":calls"].join("");

export function buildPragmaFixPrompt(edge: LabEdge, idx: GraphIndex, githubOwner: string | null): PromptResult {
  const missing = pragmaGap(edge, idx);
  const posture = edge.type === "calls" ? evaluateTrustPosture(edge, idx) : null;
  const fromName = idx.nodes.get(edge.from)?.name ?? edge.from;
  const toName = idx.nodes.get(edge.to)?.name ?? edge.to;
  const decls = declarationsOf(edge);
  const lines: string[] = [
    ...PREAMBLE,
    "",
    `# Remediate trust/pragma gap on seam: ${yamlComment(fromName)} -> ${yamlComment(toName)}`,
    `# Issues: ${missing.length > 0 ? missing.join(", ") : "none"}`,
    ...(posture ? [`# Current posture: ${posture.status} — ${yamlComment(posture.summary)}`] : []),
    `seam_id: ${yamlString(edge.id)}`,
    `from: ${yamlString(edge.from)}`,
    `to: ${yamlString(edge.to)}`,
    ...formatDeclsYaml(decls, githubOwner),
    "",
    "target_pragma_shape: |",
    `  ${PRAGMA_CALLS} ${yamlComment(edge.to)}`,
    `    via: ${yamlComment(edge.via ?? "<binding|https|queue:push|queue:pull>")}`,
    `    trust_anchors: ${edge.trustAnchors ? JSON.stringify(edge.trustAnchors) : "<{ srn: srn:secret:... } | { allOf: [...] } | open: { because: ... }>"}`,
    "",
    "steps:",
    `  - ${yamlString("Open the declaration site(s) above and inspect the actual runtime trust check.")}`,
    `  - ${yamlString("Attach a derived trust anchor or explicit open.because justification (or attach a live probe for external srn:res anchors).")}`,
    `  - ${yamlString("Run `pragma lint --strict` and verify the updated graph.")}`,
  ];
  return finalize(lines);
}

/**
 * Pure Pragma 2.0 seam inspection helpers: SRN splitting, wire envelope resolution, guard
 * resolution, declaration listing, missing pragma gap detection, and GitHub owner inference.
 */
import type { LabEdge, LabNode, LabWireRefusal, Site } from "./model.ts";
import type { GraphIndex } from "./scene.ts";
import { evaluateTrustPosture, isAlarmPosture, seamCustodyReads, type SeamCustodyReadRow } from "./trust.ts";

export { seamCustodyReads, type SeamCustodyReadRow };

export type ParsedSrn = {
  readonly prefix: string;
  readonly locator: string;
  readonly service: string | null;
  readonly name: string;
};

export function parseSrn(srn: string): ParsedSrn | null {
  const match = /^srn:([^:]+):(.+)$/.exec(srn);
  if (!match) return null;
  const prefix = match[1];
  const locator = match[2];
  if (!prefix || !locator) return null;
  const slash = locator.indexOf("/");
  if (slash === -1) return { prefix, locator, service: null, name: locator };
  return { prefix, locator, service: locator.slice(0, slash), name: locator.slice(slash + 1) };
}

export function ownerOf(srn: string, label: string): string | null {
  const parsed = parseSrn(srn);
  if (!parsed?.service) return null;
  return label.toLowerCase().includes(parsed.service.toLowerCase()) ? null : parsed.service;
}

export type GuardRef = {
  readonly srn: string;
  readonly name: string;
  readonly kind: LabNode["kind"] | "dangling";
  readonly node: LabNode | null;
};

export function resolveGuards(guards: readonly string[] | undefined, idx: GraphIndex): readonly GuardRef[] {
  if (!guards || guards.length === 0) return [];
  return guards.map((srn) => {
    const node = idx.nodes.get(srn) ?? null;
    const parsed = parseSrn(srn);
    return { srn, name: node?.name ?? parsed?.name ?? srn, kind: node?.kind ?? "dangling", node };
  });
}

export type WireEnvelopeResolution =
  | { readonly state: "undeclared" }
  | { readonly state: "unbacked"; readonly srn: string; readonly name: string }
  | { readonly state: "resolved"; readonly srn: string; readonly name: string; readonly node: LabNode; readonly refusals: readonly LabWireRefusal[] };

export function resolveWireEnvelope(edge: LabEdge, idx: GraphIndex): WireEnvelopeResolution {
  if (!edge.envelope) return { state: "undeclared" };
  const srn = edge.envelope;
  const node = idx.nodes.get(srn) ?? null;
  const name = node?.name ?? parseSrn(srn)?.name ?? srn;
  if (!node) return { state: "unbacked", srn, name };
  return { state: "resolved", srn, name, node, refusals: node.refusals ?? [] };
}

export function declarationsOf(item: { readonly site?: Site; readonly declarations?: readonly Site[] }): readonly Site[] {
  if (item.declarations && item.declarations.length > 0) return item.declarations;
  return item.site ? [item.site] : [];
}

export type PragmaMissingField = "trust_anchors" | "probe" | "self_forgeable" | "via";

export function pragmaGap(edge: LabEdge, idx?: GraphIndex): readonly PragmaMissingField[] {
  if (edge.type !== "calls") return [];
  const missing: PragmaMissingField[] = [];
  if (idx) {
    const posture = evaluateTrustPosture(edge, idx);
    if (isAlarmPosture(posture.status)) {
      if (posture.status === "alarm-self-forgeable") missing.push("self_forgeable");
      else if (posture.status === "alarm-unanchored") missing.push("trust_anchors");
      else missing.push("probe");
    }
  } else if (!edge.trustAnchors && !edge.open) {
    missing.push("trust_anchors");
  }
  if (!edge.via) missing.push("via");
  return missing;
}

const GH_OWNER_SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;

export function inferGithubOwner(explicitOrg: string | null | undefined, repos: Iterable<string>): string | null {
  if (explicitOrg && GH_OWNER_SLUG.test(explicitOrg)) return explicitOrg;
  for (const r of repos) {
    const slash = r.indexOf("/");
    if (slash > 0) {
      const owner = r.slice(0, slash);
      if (GH_OWNER_SLUG.test(owner)) return owner;
    }
  }
  return null;
}

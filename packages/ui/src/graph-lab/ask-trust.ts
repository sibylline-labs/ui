/**
 * Pragma 2.0 security & trust lenses for the Graph Lab (`trust`, `secrets`/Custody, `objects`, and `triage`).
 */
import { buildPragmaFixPrompt } from "./agent-prompt.ts";
import type { AskContext, Row, Section, Tone } from "./ask.ts";
import { declarationsOf, pragmaGap } from "./seam-inspector.ts";
import { list, nameOf, ownedName, plural } from "./text.ts";
import {
  auditAnchorBlastRadius,
  blastRadiusNodeCount,
  evaluateTrustPosture,
  findDerivedParamIssues,
  findOrphanedMintedStates,
  isAlarmPosture,
  listTrustRoots,
  resolvePrincipalChip,
  type TrustPostureStatus,
} from "./trust.ts";

const POSTURE_ORDER: readonly TrustPostureStatus[] = [
  "alarm-self-forgeable",
  "alarm-unanchored",
  "alarm-unprobed",
  "alarm-unobserved",
  "open-justified",
  "anchored",
];

function postureTone(status: TrustPostureStatus): Tone {
  switch (status) {
    case "alarm-self-forgeable":
    case "alarm-unanchored":
      return "risk";
    case "alarm-unprobed":
    case "alarm-unobserved":
    case "open-justified":
      return "warn";
    case "anchored":
      return "ok";
  }
}

export function trustLens(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const calls = scene.reach.edges.filter((e) => e.type === "calls");
  if (calls.length === 0) return [{ rows: [], note: "No calls seams in view to evaluate trust posture." }];

  const evaluated = calls.map((e) => ({ edge: e, posture: evaluateTrustPosture(e, idx) }));
  const summaryRows: Row[] = [];
  for (const status of POSTURE_ORDER) {
    const matches = evaluated.filter((x) => x.posture.status === status);
    if (matches.length === 0) continue;
    summaryRows.push({
      id: `trust:status:${status}`,
      text: matches[0]!.posture.label,
      detail: list(matches.map((m) => `${nameOf(idx, m.edge.from)} → ${nameOf(idx, m.edge.to)}`), 3),
      tone: postureTone(status),
      figure: plural(matches.length, "seam"),
      nodes: [...new Set(matches.flatMap((m) => [m.edge.from, m.edge.to]))],
      edges: matches.map((m) => m.edge.id),
    });
  }

  const alarmRows: Row[] = evaluated
    .filter((x) => isAlarmPosture(x.posture.status))
    .toSorted((a, b) => POSTURE_ORDER.indexOf(a.posture.status) - POSTURE_ORDER.indexOf(b.posture.status))
    .map(({ edge, posture }) => ({
      id: `trust:edge:${edge.id}`,
      text: `${nameOf(idx, edge.from)} → ${nameOf(idx, edge.to)}`,
      detail: `${posture.label} · ${posture.summary}`,
      tone: postureTone(posture.status),
      figure: posture.label,
      nodes: [edge.from, edge.to, ...posture.leaves.map((l) => l.srn)],
      edges: [edge.id],
      selectEdge: edge.id,
      action: { label: "Copy pragma fix", text: buildPragmaFixPrompt(edge, idx, ctx.githubOwner ?? null).text },
    }));

  const anchoredAndOpen: Row[] = evaluated
    .filter((x) => !isAlarmPosture(x.posture.status))
    .map(({ edge, posture }) => ({
      id: `trust:ok:${edge.id}`,
      text: `${nameOf(idx, edge.from)} → ${nameOf(idx, edge.to)}`,
      detail: posture.status === "open-justified" ? `Open: ${posture.openReason}` : posture.formula,
      tone: postureTone(posture.status),
      figure: posture.label,
      nodes: [edge.from, edge.to, ...posture.leaves.map((l) => l.srn)],
      edges: [edge.id],
      selectEdge: edge.id,
    }));

  const roots = listTrustRoots(idx).slice(0, 10);
  const rootRows: Row[] = roots.map((r) => ({
    id: `trust:root:${r.srn}`,
    text: r.label,
    detail:
      r.alarm !== null
        ? `${r.alarm} · ${plural(r.blast.anchoredEdges.length, "anchored seam")} · ${plural(r.blast.services.length, "service")}`
        : r.kind === "secret"
          ? `${r.isEstateHeld ? `held by ${list(r.blast.custodians.map((c) => c.name), 2)}` : "external secret"} · ${plural(r.blast.services.length, "service")} in blast`
          : `probed (${r.probe}) · ${plural(r.blast.anchoredEdges.length, "seam")}`,
    tone: r.alarm === "self-forgeable" ? "risk" : r.alarm !== null ? "warn" : "ok",
    figure: plural(r.blast.anchoredEdges.length, "seam"),
    nodes: r.blast.allNodeIds,
    edges: r.blast.allEdgeIds,
    select: r.node ? r.srn : undefined,
  }));

  return [
    { heading: "Posture breakdown", rows: summaryRows },
    ...(alarmRows.length > 0 ? [{ heading: `Trust alarms · ${alarmRows.length}`, rows: alarmRows }] : []),
    {
      heading: `Trust roots · ${roots.length}`,
      rows: rootRows,
      note: roots.length === 0 ? "No secret or external resource anchors declared." : "Hover a root to light its full forward blast radius.",
      touchNote: roots.length === 0 ? undefined : "Select a root to view its full forward blast radius.",
    },
    ...(anchoredAndOpen.length > 0 ? [{ heading: `Anchored & open seams · ${anchoredAndOpen.length}`, rows: anchoredAndOpen.slice(0, 12) }] : []),
  ];
}

export function secretsLens(ctx: AskContext): Section[] {
  const { idx } = ctx;
  const secretNodes = idx.graph.nodes.filter((n) => n.kind === "secret");
  const rows: Row[] = secretNodes
    .map((s) => {
      const blast = auditAnchorBlastRadius(s.id, idx);
      const custodianNames = blast.custodians.map((c) => c.name);
      const reachedNames = [...blast.services.map((n) => n.name), ...blast.doors.map((d) => ownedName(d))];
      const selfForge = blast.selfForgeableEdges.length > 0;
      const shared = blast.custodians.length > 1;
      return {
        id: `secret:${s.id}`,
        text: s.name,
        detail: `${custodianNames.length > 0 ? `held by ${list(custodianNames, 3)}` : "no reads custodian"} · reaches ${list(reachedNames, 3) || "nothing downstream"}${selfForge ? " · self-forgeable branch" : ""}`,
        tone: selfForge ? "risk" : shared ? "warn" : "neutral",
        figure: selfForge ? "forges" : `${blastRadiusNodeCount(blast)} in blast`,
        nodes: blast.allNodeIds,
        edges: blast.allEdgeIds,
        select: s.id,
      } satisfies Row;
    })
    .toSorted((a, b) => ({ risk: 0, warn: 1, neutral: 2, ok: 3, muted: 4 })[a.tone] - ({ risk: 0, warn: 1, neutral: 2, ok: 3, muted: 4 })[b.tone] || a.text.localeCompare(b.text));

  const held = secretNodes.filter((s) => idx.estateHeldSecrets.has(s.id));
  const shared = secretNodes.filter((s) => (idx.secretCustodians.get(s.id)?.length ?? 0) > 1);
  return [
    {
      heading: `${plural(secretNodes.length, "secret")} (${held.length} estate-held via reads)`,
      rows: [
        {
          id: "custody:held",
          text: "Estate-held secrets",
          detail: shared.length > 0 ? `${plural(shared.length, "secret is", "secrets are")} shared across multiple custodians.` : "Each held secret has a single custodian.",
          tone: shared.length > 0 ? "warn" : "ok",
          figure: String(held.length),
          nodes: held.map((s) => s.id),
          edges: held.flatMap((s) => (idx.readsIn.get(s.id) ?? []).map((e) => e.id)),
        },
      ],
    },
    {
      heading: "Each secret & root-of-trust blast radius",
      rows,
      note: secretNodes.length === 0 ? "No srn:secret nodes in the graph." : "Hover a secret to highlight its reads custodians and forward calls blast radius.",
      touchNote: secretNodes.length === 0 ? undefined : "Select a secret to inspect its reads custodians and forward calls blast radius.",
    },
  ];
}

export function objectsLens(ctx: AskContext): Section[] {
  const { idx } = ctx;
  const objs = idx.graph.nodes.filter((n) => n.kind === "obj");
  const orphaned = findOrphanedMintedStates(idx);
  const derivedIssues = findDerivedParamIssues(idx);

  const objRows: Row[] = objs.map((n) => {
    const states = n.states ? Object.entries(n.states) : [];
    const chipSummary = states
      .map(([st, def]) => `${resolvePrincipalChip(idx, `${n.id}#${st}`).label}${def.independent ? " [ind]" : ""}`)
      .join(" → ");
    const touching = idx.graph.edges.filter(
      (e) => e.type === "calls" && [...(e.in ?? []), ...(e.out ?? [])].some((s) => s.startsWith(n.id)),
    );
    return {
      id: `obj:${n.id}`,
      text: n.alias ? `${n.alias} (${n.name})` : n.name,
      detail: chipSummary || `${n.owner} · no states map`,
      tone: states.some(([, def]) => def.independent) ? "warn" : "neutral",
      figure: states.length > 0 ? plural(states.length, "state") : undefined,
      nodes: [n.id, ...touching.flatMap((e) => [e.from, e.to])],
      edges: touching.map((e) => e.id),
      select: n.id,
    };
  });

  const orphanRows: Row[] = orphaned.map((o) => ({
    id: `orphan:${o.stateSrn}`,
    text: `${o.chip.label} (${o.stateSrn.split("#")[1] ?? o.stateSrn})`,
    detail: `Minted state has 0 downstream consumers (${plural(o.producers.length, "producer")})`,
    tone: "warn",
    nodes: [o.node.id, ...o.producers.flatMap((e) => [e.from, e.to])],
    edges: o.producers.map((e) => e.id),
    select: o.node.id,
  }));

  const derivedRows: Row[] = derivedIssues.map((iss, i) => ({
    id: `derived-issue:${i}:${iss.obj.id}`,
    text: `${iss.obj.name} · ${iss.kind}`,
    detail: iss.detail,
    tone: "warn",
    nodes: [iss.obj.id, ...(idx.nodes.has(iss.sourceSrn) ? [iss.sourceSrn] : [])],
    edges: [],
    select: iss.obj.id,
  }));

  return [
    { heading: `Objects & principal states · ${objs.length}`, rows: objRows, note: objs.length === 0 ? "No srn:obj nodes in the graph." : undefined },
    ...(orphanRows.length > 0 ? [{ heading: `Orphaned minted states · ${orphanRows.length}`, rows: orphanRows }] : []),
    ...(derivedRows.length > 0 ? [{ heading: `Derived parameter issues · ${derivedRows.length}`, rows: derivedRows }] : []),
  ];
}

export function triageLens(ctx: AskContext): Section[] {
  const { idx, scene } = ctx;
  const calls = scene.reach.edges.filter((e) => e.type === "calls");
  if (calls.length === 0) return [{ rows: [], note: "No calls seams in view to triage." }];

  const scored = calls
    .map((e) => {
      const posture = evaluateTrustPosture(e, idx);
      const missing = pragmaGap(e, idx);
      if (missing.length === 0) return null;
      const sites = Math.max(1, declarationsOf(e).length);
      const severityWeight =
        posture.status === "alarm-self-forgeable"
          ? 100
          : posture.status === "alarm-unanchored"
            ? 80
            : posture.status === "alarm-unprobed"
              ? 65
              : posture.status === "alarm-unobserved"
                ? 55
                : 20;
      return { edge: e, posture, sites, score: severityWeight + Math.min(sites, 8) * 2 };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .toSorted((a, b) => b.score - a.score || a.edge.id.localeCompare(b.edge.id));

  if (scored.length === 0) {
    const text =
      calls.length === 1
        ? "1 calls seam passes trust-anchor checks"
        : `All ${plural(calls.length, "calls seam")} pass trust-anchor checks`;
    return [{ heading: "Trust & seam posture", rows: [{ id: "triage:ok", text, tone: "ok", nodes: [], edges: [] }] }];
  }

  const top = scored.slice(0, 18);
  return [
    {
      heading: `${plural(scored.length, "seam")} needing attention${scored.length > top.length ? ` (top ${top.length})` : ""}`,
      rows: top.map(({ edge, posture, sites }) => {
        const siteLabel = sites > 1 ? `${sites} sites` : edge.site ? edge.site.path : "siteless";
        return {
          id: `triage:${edge.id}`,
          text: `${nameOf(idx, edge.from)} → ${nameOf(idx, edge.to)}`,
          detail: `${posture.label} · ${posture.summary} · ${siteLabel}`,
          tone: postureTone(posture.status),
          figure: posture.label,
          nodes: [edge.from, edge.to, ...posture.leaves.map((l) => l.srn)],
          edges: [edge.id],
          selectEdge: edge.id,
          action: { label: "Copy pragma fix", text: buildPragmaFixPrompt(edge, idx, ctx.githubOwner ?? null).text },
        } satisfies Row;
      }),
      note: "Ranked by trust-anchor risk (self-forgeable, unanchored, unprobed, unobserved). Click a seam to inspect its boolean formula.",
      touchNote: "Ranked by trust-anchor risk (self-forgeable, unanchored, unprobed, unobserved). Select a seam to inspect its boolean formula.",
    },
  ];
}

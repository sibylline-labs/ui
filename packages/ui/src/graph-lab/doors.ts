/**
 * Pragma 2.0 door questions (`surface` and `reach`).
 */
import type { AskContext, Row, Section } from "./ask.ts";
import type { DoorExposure, ImpactFloor, LabNode, LabOpenReason } from "./model.ts";
import type { GraphIndex } from "./scene.ts";
import { list, nameOf, ownedName, plural } from "./text.ts";
import {
  evaluateTrustPosture,
  isAlarmPosture,
  resolvePrincipalChip,
  walkForwardCalls,
  type TrustPostureResult,
} from "./trust.ts";

const EXPOSURE_ORDER: readonly DoorExposure[] = ["public", "webhook", "binding", "queue", "cron"];
const EXPOSURE_HEADING: Readonly<Record<DoorExposure, string>> = {
  public: "Public",
  webhook: "Webhook",
  binding: "Binding only",
  queue: "Queue consumer",
  cron: "Cron trigger",
};
const FLOORS: readonly ImpactFloor[] = ["U0", "U1", "U2", "U3"];

const isDoor = (idx: GraphIndex, id: string | null): id is string => id !== null && idx.nodes.get(id)?.kind === "door";
const isExternal = (n: LabNode) => n.exposure === "public" || n.exposure === "webhook";
const higher = (a: ImpactFloor, b: ImpactFloor): ImpactFloor => (FLOORS.indexOf(a) >= FLOORS.indexOf(b) ? a : b);

function doorsInView(ctx: AskContext): LabNode[] {
  const { idx, scene } = ctx;
  const seen = new Set<string>();
  for (const id of scene.reach.depth.keys()) {
    if (isDoor(idx, id)) seen.add(id);
  }
  if (seen.size === 0) {
    for (const n of idx.graph.nodes) if (n.kind === "door") seen.add(n.id);
  }
  return [...seen]
    .map((id) => idx.nodes.get(id))
    .filter((n): n is LabNode => n !== undefined)
    .toSorted((a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name));
}

function doorPrincipalSummary(idx: GraphIndex, n: LabNode, firstCall: { readonly in?: readonly string[] } | undefined): string {
  const srns = n.accepts && n.accepts.length > 0 ? n.accepts : (firstCall?.in ?? []);
  if (srns.length === 0) return n.open ? "Anonymous" : "no accepted object";
  return [...new Set(srns.map((s) => resolvePrincipalChip(idx, s).label))].join(", ");
}

export function formatDoorPostureSummary(posture: TrustPostureResult | null, open?: LabOpenReason | undefined): string {
  if (!posture) return open ? `Open: ${open.because}` : "no outbound calls seam";
  if (posture.status === "open-justified") return `Open: ${posture.openReason}`;
  if (posture.status === "alarm-unanchored" || posture.formula === "(none)" || posture.formula.trim() === "") {
    return posture.label;
  }
  return `${posture.label} (${posture.formula})`;
}

export function surface(ctx: AskContext): Section[] {
  const { idx } = ctx;
  const doors = doorsInView(ctx);
  if (doors.length === 0) return [{ rows: [], note: "No door in view. Widen the view or enable the door layer." }];

  const row = (n: LabNode): Row => {
    const calls = idx.callsOut.get(n.id) ?? [];
    const primary = calls[0];
    const posture = primary ? evaluateTrustPosture(primary, idx) : null;
    const principals = doorPrincipalSummary(idx, n, primary);
    const postureSummary = formatDoorPostureSummary(posture, n.open);
    const tone =
      posture && isAlarmPosture(posture.status)
        ? posture.status === "alarm-self-forgeable" || posture.status === "alarm-unanchored"
          ? "risk"
          : "warn"
        : posture?.status === "open-justified" || n.open !== undefined
          ? "warn"
          : "ok";
    return {
      id: `door:${n.id}`,
      text: ownedName(n),
      detail: `${principals} · ${postureSummary}${calls.length > 0 ? ` · into ${list(calls.map((e) => nameOf(idx, e.to)), 3)}` : ""}`,
      tone,
      figure: n.impactFloor ?? (isExternal(n) ? "U1" : undefined),
      nodes: [n.id, ...calls.map((e) => e.to)],
      edges: calls.map((e) => e.id),
      select: n.id,
    };
  };

  const sections: Section[] = EXPOSURE_ORDER.flatMap((exp) => {
    const ds = doors.filter((n) => n.exposure === exp);
    return ds.length === 0 ? [] : [{ heading: `${EXPOSURE_HEADING[exp]} · ${plural(ds.length, "door")}`, rows: ds.map(row) }];
  });
  const unstated = doors.filter((n) => n.exposure === undefined);
  if (unstated.length > 0) {
    sections.push({
      heading: `Exposure not stated · ${plural(unstated.length, "door")}`,
      rows: unstated.map(row),
      note: "Neither stated nor derived: treat as reachable from outside.",
    });
  }
  const openDoors = doors.filter((n) => isExternal(n) && n.open !== undefined);
  sections.push({
    rows: [],
    note:
      openDoors.length === 0
        ? "Every external door carries derived trust anchors."
        : `${plural(openDoors.length, "external door is", "external doors are")} explicitly open by design, each with its because reason.`,
  });
  return sections;
}

export function reachFocus(ctx: AskContext): string | null {
  const pick = [ctx.target, ctx.reachTarget ?? null, ctx.scene.root].find(
    (id) => id !== null && ctx.idx.nodes.has(id) && !isDoor(ctx.idx, id),
  );
  return pick ?? null;
}

export function doorReach(ctx: AskContext): Section[] {
  const { idx } = ctx;
  const doors = idx.graph.nodes.filter((n) => n.kind === "door");
  const walks = new Map(doors.map((d) => [d.id, walkForwardCalls(idx, d.id)]));
  const focus = reachFocus(ctx);
  if (focus === null) {
    const ranked = idx.graph.nodes
      .filter((n) => n.kind === "svc")
      .map((n) => ({ n, by: doors.filter((d) => isExternal(d) && walks.get(d.id)?.has(n.id)).length }))
      .filter((r) => r.by > 0)
      .toSorted((a, b) => b.by - a.by || a.n.name.localeCompare(b.n.name));
    return [
      {
        heading: ranked.length === 0 ? undefined : "Pick a service",
        rows: ranked.slice(0, 12).map(
          (r): Row => ({
            id: `reach-pick:${r.n.id}`,
            text: r.n.name,
            figure: String(r.by),
            tone: "neutral",
            nodes: [r.n.id],
            edges: [],
            select: r.n.id,
          }),
        ),
        note: ranked.length === 0 ? "No external door reaches a service via forward calls." : "Ranked by external doors reaching each service. Click a node to inspect.",
        touchNote: ranked.length === 0 ? undefined : "Ranked by external doors reaching each service. Select a node to inspect.",
      },
    ];
  }
  const reaching = doors.filter((d) => walks.get(d.id)?.has(focus));
  const pathOf = (doorId: string): { readonly nodes: readonly string[]; readonly edges: readonly string[] } => {
    const steps = walks.get(doorId);
    const nodes: string[] = [];
    const edges: string[] = [];
    for (let cur: string | undefined = focus; cur !== undefined; ) {
      nodes.unshift(cur);
      const nextStep: { readonly parentNode: string; readonly edgeId: string } | null = steps?.get(cur) ?? null;
      if (nextStep === null) break;
      edges.unshift(nextStep.edgeId);
      cur = nextStep.parentNode;
    }
    return { nodes, edges };
  };
  const row = (d: LabNode): Row => {
    const p = pathOf(d.id);
    const firstCall = (idx.callsOut.get(d.id) ?? [])[0];
    const principals = doorPrincipalSummary(idx, d, firstCall);
    return {
      id: `reach:${d.id}`,
      text: ownedName(d),
      detail: `${d.exposure ?? "unstated"} · ${principals} · ${p.nodes.map((n) => nameOf(idx, n)).join(" → ")}`,
      tone: isExternal(d) ? (d.open !== undefined ? "warn" : "neutral") : "muted",
      figure: isExternal(d) ? (d.impactFloor ?? "U1") : d.impactFloor,
      nodes: p.nodes,
      edges: p.edges,
      select: d.id,
    };
  };

  const outside = reaching.filter(isExternal);
  const floor = outside.reduce<ImpactFloor>((f, d) => higher(f, higher("U1", d.impactFloor ?? "U1")), "U0");
  const inside = reaching.filter((d) => !isExternal(d));
  return [
    {
      rows: [
        {
          id: "reach:floor",
          text: `Impact floor ${floor}`,
          detail:
            outside.length === 0
              ? `no external door reaches ${nameOf(idx, focus)}`
              : `${plural(outside.length, "external door reaches", "external doors reach")} ${nameOf(idx, focus)}; changes carry at least ${floor}`,
          tone: floor === "U0" ? "ok" : "warn",
          nodes: [focus, ...outside.map((d) => d.id)],
          edges: [],
        },
      ],
    },
    {
      heading: `External · ${plural(outside.length, "door")}`,
      rows: outside.map(row),
      note: outside.length === 0 ? undefined : "Hover a door to light its forward calls path.",
      touchNote: outside.length === 0 ? undefined : "Select a door to inspect it and light its forward calls path.",
    },
    ...(inside.length === 0 ? [] : [{ heading: `Internal · ${plural(inside.length, "door")}`, rows: inside.map(row) }]),
  ];
}

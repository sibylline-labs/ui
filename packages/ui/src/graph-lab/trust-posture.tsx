"use client";

/**
 * Pragma trust-posture renderers shared by `SeamInspectorView` and `Inspector`:
 * boolean `allOf`/`anyOf` `trust_anchors[]` AST cards, `open: { because }` badges,
 * and presentation-layer aliased principal chips.
 */
import { AlertTriangle, CheckCircle2, Database, Globe, LockKeyhole, ShieldAlert } from "lucide-react";
import { cn } from "../cn.ts";
import { Tooltip, TooltipArrow, TooltipContent, TooltipTrigger } from "../components/tooltip.tsx";
import { FRESHNESS_TONE, anchorFreshness, formatFreshnessChip } from "./anchor-freshness.ts";
import { explainMeta } from "./glossary.ts";
import type { LabOpenReason, LabTrustAnchorExpr, LabTrustAnchorLeaf } from "./model.ts";
import { BreakableText, GraphChip } from "./primitives.tsx";
import type { GraphIndex } from "./scene.ts";
import {
  isTrustAnchorLeaf,
  resolvePrincipalChip,
  shortAnchorLabel,
  type TrustPostureResult,
  type TrustPostureStatus,
} from "./trust.ts";

export type TrustPostureTone = "ok" | "warn" | "danger" | "scope" | "quiet";

export type TrustPostureDisplay = {
  readonly tone: TrustPostureTone;
  readonly label: string;
  readonly tooltip: string | undefined;
};

function chipToneFor(status: TrustPostureStatus): TrustPostureTone {
  switch (status) {
    case "anchored":
      return "ok";
    case "open-justified":
      return "scope";
    case "alarm-self-forgeable":
    case "alarm-unanchored":
      return "danger";
    case "alarm-unprobed":
    case "alarm-unobserved":
      return "warn";
  }
}

export function trustPostureDisplay(posture: TrustPostureResult): TrustPostureDisplay {
  return {
    tone: chipToneFor(posture.status),
    label: posture.label,
    tooltip: explainMeta("posture", posture.status),
  };
}

function formatGlossaryText(text: string) {
  return text.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      <code key={i} className="font-mono">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

export function TrustPostureBadge({ posture }: { readonly posture: TrustPostureResult }) {
  const Icon =
    posture.status === "anchored"
      ? CheckCircle2
      : posture.status === "open-justified"
        ? Globe
        : posture.status === "alarm-self-forgeable"
          ? ShieldAlert
          : AlertTriangle;
  const { tone, label, tooltip } = trustPostureDisplay(posture);
  const chip = (
    <GraphChip tone={tone}>
      <Icon className="size-3 shrink-0" aria-hidden="true" />
      <span className={tooltip ? "underline decoration-current/45 decoration-dotted underline-offset-2" : undefined}>{label}</span>
    </GraphChip>
  );
  return (
    <div data-slot="trust-posture-badge" className="flex flex-wrap items-center gap-2 text-micro">
      {tooltip ? (
        <Tooltip toggleable type="description">
          <TooltipTrigger className="inline-flex cursor-help items-center rounded-xs">{chip}</TooltipTrigger>
          <TooltipContent side="top" align="start">
            <TooltipArrow />
            <span>{formatGlossaryText(tooltip)}</span>
          </TooltipContent>
        </Tooltip>
      ) : (
        chip
      )}
    </div>
  );
}

export function OpenBecauseBadge({ open }: { readonly open: LabOpenReason }) {
  return (
    <div
      data-slot="open-because-badge"
      className="rounded-md border border-hairline-strong bg-sunken/50 px-2.5 py-2 text-micro"
    >
      <div className="flex items-center gap-1.5 font-medium text-ink">
        <Globe className="size-3.5 shrink-0 text-(--gl-door)" aria-hidden="true" />
        <span>Open by design</span>
        <GraphChip tone="scope">open.because</GraphChip>
      </div>
      <p className="mt-1 text-ink-2">{open.because}</p>
    </div>
  );
}

function AnchorLeafRow({
  leaf,
  idx,
  selfForgeable,
  onSelect,
}: {
  readonly leaf: LabTrustAnchorLeaf;
  readonly idx: GraphIndex;
  readonly selfForgeable: ReadonlySet<string>;
  readonly onSelect: (id: string) => void;
}) {
  const isSecret = leaf.srn.startsWith("srn:secret:");
  const node = idx.nodes.get(leaf.srn);
  const label = shortAnchorLabel(leaf.srn, idx);
  const forges = selfForgeable.has(leaf.srn);
  const held = isSecret && idx.estateHeldSecrets.has(leaf.srn);
  const probe = (leaf.probe?.trim() || node?.probe?.trim()) || undefined;
  const freshness = anchorFreshness(
    {
      observed: leaf.observed !== undefined ? leaf.observed : node?.observed,
      observedAt: leaf.observed_at ?? node?.observedAt,
      ttlSeconds: leaf.ttl_seconds ?? node?.ttlSeconds,
      stale: leaf.stale ?? node?.stale,
    },
    Date.parse(idx.graph.generatedAt),
  );
  const env = (leaf.env?.trim() || node?.env?.trim()) || undefined;
  const Icon = isSecret ? LockKeyhole : Database;

  const content = (
    <>
      <span className="flex min-w-0 max-w-full items-start gap-1.5 font-mono leading-5 break-words text-ink">
        <Icon
          className={cn("mt-1 size-3 shrink-0", forges ? "text-danger" : isSecret ? "text-(--gl-secret)" : "text-(--gl-res)")}
          aria-hidden="true"
        />
        <span className="min-w-0">
          <BreakableText>{label}</BreakableText>
        </span>
      </span>
      {forges ? (
        <GraphChip tone="danger" className="ml-auto">self-forges</GraphChip>
      ) : isSecret ? (
        <GraphChip tone={held ? "warn" : "ok"} className="ml-auto">{held ? "held" : "external"}</GraphChip>
      ) : probe ? (
        <GraphChip tone={FRESHNESS_TONE[freshness.state]} className="ml-auto">
          {formatFreshnessChip(freshness, freshness.state === "observed" ? env : undefined)}
        </GraphChip>
      ) : (
        <GraphChip tone="warn" className="ml-auto">unprobed</GraphChip>
      )}
    </>
  );

  const cls = cn(
    "flex w-full flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md border px-2 py-1 text-left text-micro transition-colors",
    forges ? "border-danger/40 bg-danger/5" : "border-hairline bg-panel",
    node && "cursor-pointer hover:border-accent/60 hover:bg-ink/4",
  );

  if (!node) {
    return (
      <div data-slot="anchor-leaf-row" className={cls} title={leaf.srn}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" data-slot="anchor-leaf-row" onClick={() => onSelect(node.id)} className={cls} title={leaf.srn}>
      {content}
    </button>
  );
}

/** Recursive boolean `allOf` / `anyOf` AST renderer for `trust_anchors`. */
export function TrustFormulaTree({
  expr,
  idx,
  selfForgeableSecrets = [],
  onSelect,
  depth = 0,
}: {
  readonly expr: LabTrustAnchorExpr;
  readonly idx: GraphIndex;
  readonly selfForgeableSecrets?: readonly string[];
  readonly onSelect: (id: string) => void;
  readonly depth?: number;
}) {
  const forgeSet = new Set(selfForgeableSecrets);
  if (isTrustAnchorLeaf(expr)) {
    return <AnchorLeafRow leaf={expr} idx={idx} selfForgeable={forgeSet} onSelect={onSelect} />;
  }
  const op = "allOf" in expr ? "allOf" : "anyOf";
  const children = "allOf" in expr ? expr.allOf : expr.anyOf;
  return (
    <div
      data-slot="trust-formula-group"
      data-op={op}
      className={cn(
        "space-y-1.5 rounded-md border border-hairline-strong bg-sunken/35",
        depth > 0 ? "border-dashed p-1.5" : "p-2",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-micro text-ink-3">
        <GraphChip tone={op === "allOf" ? "scope" : "kind"}>{op === "allOf" ? "ALL OF" : "ANY OF"}</GraphChip>
        <span>{op === "allOf" ? "every anchor required" : "any single branch satisfies"}</span>
      </div>
      <div className="space-y-1">
        {children.map((child, i) => (
          <TrustFormulaTree
            key={`${op}:${i}:${isTrustAnchorLeaf(child) ? child.srn : i}`}
            expr={child}
            idx={idx}
            selfForgeableSecrets={selfForgeableSecrets}
            onSelect={onSelect}
            depth={depth + 1}
          />
        ))}
      </div>
    </div>
  );
}

/** Renders presentation-layer aliased principal chips with raw SRN hover tooltip. */
export function PrincipalChips({
  srns,
  idx,
  onSelect,
}: {
  readonly srns: readonly string[];
  readonly idx: GraphIndex;
  readonly onSelect?: (id: string) => void;
}) {
  if (srns.length === 0) return <span className="text-micro text-ink-3">None</span>;
  return (
    <div data-slot="principal-chips" className="flex flex-wrap gap-1.5">
      {srns.map((srn) => {
        const chip = resolvePrincipalChip(idx, srn);
        const badge = (
          <>
            <span>{chip.label}</span>
            {chip.independent && (
              <span className="ml-1 font-mono text-micro uppercase text-warn" title="Independent object state">
                ind
              </span>
            )}
          </>
        );
        if (chip.nodeId && onSelect) {
          const targetId = chip.nodeId;
          return (
            <button
              key={srn}
              type="button"
              onClick={() => onSelect(targetId)}
              title={`${chip.srn}${chip.stateKind ? ` (${chip.stateKind})` : ""}`}
              className="inline-flex cursor-pointer items-center rounded-xs border border-hairline-strong bg-panel px-2.5 py-0.5 text-micro font-medium text-ink transition-colors hover:border-accent/60 hover:text-accent"
            >
              {badge}
            </button>
          );
        }
        return (
          <span key={srn} title={chip.srn}>
            <GraphChip tone={chip.aliased ? "kind" : "scope"}>{badge}</GraphChip>
          </span>
        );
      })}
    </div>
  );
}

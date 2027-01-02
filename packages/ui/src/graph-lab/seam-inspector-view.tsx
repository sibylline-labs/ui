"use client";

/**
 * Pragma Composite Seam Inspector for the Graph Lab.
 *
 * Answers for any clicked seam:
 *  1. Header, endpoints & immediate actions (Focus, Walk, Copy Agent Prompt, Copy Pragma Fix)
 *  2. Trust posture & boolean `trust_anchors[]` formula (`allOf` / `anyOf`) or `open: { because }`
 *  3. Wire envelope (`srn:wire:...` + refusals), `in[]` / `out[]` aliased principal chips, `guards[]`
 *  4. Every recorded declaration site with clickable GitHub permalink (`resolveSiteHref`)
 *  5. Secret & config custody (`reads`) on caller and callee (`seamCustodyReads`)
 */
import { ArrowRight, Check, ChevronDown, Crosshair, Focus, Sparkles, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "../cn.ts";
import { Button } from "../components/button.tsx";
import { buildPragmaFixPrompt, buildSeamAgentPrompt } from "./agent-prompt.ts";
import { DeclarationsList, Fact, Heading, MetaValue } from "./inspector-meta.tsx";
import type { LabEdge, LabNode, LabOpenReason } from "./model.ts";
import { KIND_ICON, KIND_TEXT, TYPE_TEXT } from "./palette.ts";
import { CopyId, GraphChip, useClipboardCopy } from "./primitives.tsx";
import { asLabel, type GraphIndex, KIND_WORD, TYPE_WORD } from "./scene.ts";
import { declarationsOf, ownerOf, pragmaGap, resolveGuards, resolveWireEnvelope } from "./seam-inspector.ts";
import { plural } from "./text.ts";
import {
  evaluateTrustPosture,
  resolveEffectiveOpen,
  seamCustodyReads,
  type SeamCustodyReadRow,
  type TrustPostureResult,
} from "./trust.ts";
import { OpenBecauseBadge, PrincipalChips, TrustFormulaTree, TrustPostureBadge } from "./trust-posture.tsx";

export function formatCustodyReadsHeader(totalCount: number, secretCount: number): string {
  return secretCount > 0
    ? `Reads custody & config · ${totalCount} (${plural(secretCount, "secret")})`
    : `Reads custody & config · ${totalCount}`;
}

/** Suppresses the plain-text summary when `OpenBecauseBadge` already renders the same `open.because` copy. */
export function shouldShowPostureSummary(posture: TrustPostureResult, effectiveOpen: LabOpenReason | undefined): boolean {
  return !(posture.status === "open-justified" && effectiveOpen !== undefined);
}

export type SeamInspectorViewProps = {
  readonly idx: GraphIndex;
  readonly seam: LabEdge;
  readonly githubOwner: string | null;
  readonly onSelect: (id: string) => void;
  readonly onFocusNodes: (ids: readonly string[]) => void;
  readonly onRoot: (id: string, dir?: "out" | "in" | "both") => void;
};

function EndpointChip({ node, fallback, onClick }: { readonly node: LabNode | undefined; readonly fallback: string; readonly onClick: () => void }) {
  const Icon = node ? KIND_ICON[node.kind] : null;
  const colorClass = node ? KIND_TEXT[node.kind] : "text-ink-3";
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md border border-hairline-strong bg-sunken/50 px-2 py-1 text-left text-ui font-medium text-ink transition-colors duration-150 hover:border-accent/60 hover:text-accent"
    >
      {Icon && <Icon className={cn("size-3.5 shrink-0", colorClass)} aria-hidden="true" />}
      <span className="truncate">{node?.name ?? fallback}</span>
    </button>
  );
}

function CustodyReadsSection({ rows, onSelect }: { readonly rows: readonly SeamCustodyReadRow[]; readonly onSelect: (id: string) => void }) {
  const [expanded, setExpanded] = useState(rows.length <= 6);
  if (rows.length === 0) return null;
  const secretCount = rows.filter((r) => r.node.kind === "secret").length;

  return (
    <section className="mt-5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((o) => !o)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 py-1 text-left font-mono text-micro font-medium text-ink-3 transition-colors hover:text-ink"
      >
        <span className="tabular-nums">{formatCustodyReadsHeader(rows.length, secretCount)}</span>
        <ChevronDown className={cn("size-3.5 transition-transform duration-150", expanded && "rotate-180")} aria-hidden="true" />
      </button>
      {expanded && (
        <ul className="mt-1 space-y-0.5">
          {rows.map((row) => {
            const Icon = KIND_ICON[row.node.kind];
            const ns = ownerOf(row.node.id, row.node.name);
            return (
              <li key={row.node.id}>
                <button
                  type="button"
                  onClick={() => onSelect(row.node.id)}
                  className="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-micro transition-colors hover:bg-ink/4"
                >
                  <Icon className={cn("size-3 shrink-0", KIND_TEXT[row.node.kind])} aria-hidden="true" />
                  <span className="min-w-0 truncate font-mono text-ink-2">{row.node.name}</span>
                  {ns && <span className="shrink-0 truncate text-ink-3">· {ns}</span>}
                  <span className="ml-auto shrink-0 rounded-xs border border-hairline bg-sunken px-1 font-mono text-ink-3">{row.side}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PayloadWireGuardsSection({
  seam,
  idx,
  onSelect,
}: {
  readonly seam: LabEdge;
  readonly idx: GraphIndex;
  readonly onSelect: (id: string) => void;
}) {
  const envelope = useMemo(() => resolveWireEnvelope(seam, idx), [idx, seam]);
  const guards = useMemo(() => resolveGuards(seam.guards, idx), [idx, seam.guards]);
  if (seam.type !== "calls") return null;
  return (
    <section>
      <Heading>Payload, wire & guards</Heading>
      <div className="space-y-2.5 text-micro">
        <div>
          <div className="mb-1 font-mono text-ink-3">In (accepted objects / principals)</div>
          <PrincipalChips srns={seam.in ?? []} idx={idx} onSelect={onSelect} />
        </div>
        <div>
          <div className="mb-1 font-mono text-ink-3">Out (returned / minted objects)</div>
          <PrincipalChips srns={seam.out ?? []} idx={idx} onSelect={onSelect} />
        </div>
        {envelope.state !== "undeclared" && (
          <div className="space-y-1">
            <div className="font-mono text-ink-3">Wire envelope</div>
            {envelope.state === "resolved" ? (
              <button
                type="button"
                onClick={() => onSelect(envelope.srn)}
                className="flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-panel px-2 py-1 text-left transition-colors hover:border-accent/60"
              >
                <KIND_ICON.wire className={cn("size-3 shrink-0", KIND_TEXT.wire)} aria-hidden="true" />
                <span className="truncate font-mono text-ink">{envelope.name}</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <GraphChip tone="warn">Unbacked</GraphChip>
                <span className="truncate font-mono text-ink-3">{envelope.srn}</span>
              </div>
            )}
            {envelope.state === "resolved" && envelope.refusals.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {envelope.refusals.map((r) => (
                  <GraphChip key={r.code} tone={r.retryable ? "warn" : "quiet"}>
                    {r.code}
                    {r.retryable ? " · retry" : ""}
                  </GraphChip>
                ))}
              </div>
            )}
          </div>
        )}
        {guards.length > 0 && (
          <div className="space-y-1">
            <div className="font-mono text-ink-3">Guards · {guards.length}</div>
            <ul className="space-y-1">
              {guards.map((g) => (
                <li key={g.srn}>
                  {g.node ? (
                    <button
                      type="button"
                      onClick={() => onSelect(g.srn)}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-panel px-2 py-1 text-left transition-colors hover:border-accent/60"
                    >
                      <KIND_ICON.flag className={cn("size-3 shrink-0", KIND_TEXT[g.node.kind])} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-medium text-ink">{g.name}</span>
                      <GraphChip tone="kind">{asLabel(KIND_WORD[g.node.kind])}</GraphChip>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 rounded-md border border-hairline bg-sunken/40 px-2 py-1">
                      <span className="truncate font-mono text-ink-2">{g.name}</span>
                      <GraphChip tone="warn">Dangling</GraphChip>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

export function SeamInspectorView({ idx, seam, githubOwner, onSelect, onFocusNodes, onRoot }: SeamInspectorViewProps) {
  const promptCopy = useClipboardCopy(1600);
  const fixCopy = useClipboardCopy(1600);

  const fromNode = idx.nodes.get(seam.from);
  const toNode = idx.nodes.get(seam.to);
  const decls = useMemo(() => declarationsOf(seam), [seam]);
  const posture = useMemo(() => (seam.type === "calls" ? evaluateTrustPosture(seam, idx) : null), [idx, seam]);
  const custody = useMemo(() => seamCustodyReads(seam, idx), [idx, seam]);
  const missing = useMemo(() => pragmaGap(seam, idx), [idx, seam]);
  const agentPrompt = useMemo(() => buildSeamAgentPrompt({ edge: seam, idx, githubOwner }), [githubOwner, idx, seam]);
  const pragmaFixPrompt = useMemo(() => (missing.length > 0 ? buildPragmaFixPrompt(seam, idx, githubOwner) : null), [githubOwner, idx, missing.length, seam]);

  const effectiveOpen = resolveEffectiveOpen(seam, fromNode);

  return (
    <div className="px-4 pt-3 pb-6">
      <div className="flex items-center gap-1.5 text-micro text-ink-3">
        <span className={cn("font-medium", TYPE_TEXT[seam.type])}>{asLabel(TYPE_WORD[seam.type])}</span>
        <span>seam</span>
        {seam.via && <span className="font-mono">· {seam.via}</span>}
        {seam.drift && <span className="text-danger">· drift ({seam.drift})</span>}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <EndpointChip node={fromNode} fallback={seam.from} onClick={() => onSelect(seam.from)} />
        <ArrowRight className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
        <EndpointChip node={toNode} fallback={seam.to} onClick={() => onSelect(seam.to)} />
      </div>

      <div className="mt-1.5">
        <CopyId value={seam.id} label="seam id" />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => onFocusNodes([seam.from, seam.to])}>
          <Focus /> Focus seam
        </Button>
        <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => onRoot(seam.from, "out")}>
          <Crosshair /> Walk from {fromNode?.name ?? seam.from}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-7 min-h-0 px-2.5 text-micro"
          title={`~${agentPrompt.tokens} tokens · ${agentPrompt.lines} lines`}
          onClick={() => promptCopy.copy(agentPrompt.text)}
        >
          {promptCopy.copied ? <Check className="text-ok" /> : <Sparkles />}
          {promptCopy.copied ? "Copied prompt" : "Copy agent prompt"}
        </Button>
        {pragmaFixPrompt && (
          <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => fixCopy.copy(pragmaFixPrompt.text)}>
            {fixCopy.copied ? <Check className="text-ok" /> : <Wrench />}
            {fixCopy.copied ? "Copied fix" : "Copy pragma fix"}
          </Button>
        )}
      </div>

      {posture && (
        <section>
          <Heading>Trust posture & anchors</Heading>
          <div className="space-y-2">
            <TrustPostureBadge posture={posture} />
            {shouldShowPostureSummary(posture, effectiveOpen) && <p className="text-micro text-ink-2">{posture.summary}</p>}
            {effectiveOpen && <OpenBecauseBadge open={effectiveOpen} />}
            {seam.trustAnchors && (
              <TrustFormulaTree
                expr={seam.trustAnchors}
                idx={idx}
                selfForgeableSecrets={posture.selfForgeableSecrets}
                onSelect={onSelect}
              />
            )}
          </div>
        </section>
      )}

      <PayloadWireGuardsSection seam={seam} idx={idx} onSelect={onSelect} />

      <section>
        <Heading>Declarations & call sites · {decls.length}</Heading>
        <DeclarationsList sites={decls} githubOwner={githubOwner} />
      </section>

      <section>
        <Heading>Seam metadata</Heading>
        <dl className="divide-y divide-hairline/60">
          <Fact term="Via" quiet={!seam.via}>
            <MetaValue category="via" value={seam.via} />
          </Fact>
          {seam.pin && <Fact term="Pin">{seam.pin}</Fact>}
          <Fact term="Provenance">
            <MetaValue category="provenance" value={seam.provenance} />
          </Fact>
        </dl>
      </section>

      <CustodyReadsSection rows={custody} onSelect={onSelect} />
    </div>
  );
}

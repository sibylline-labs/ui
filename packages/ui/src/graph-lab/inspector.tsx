"use client";

/**
 * Graph Lab Inspector: node facts (doors with `open.because` & principal chips,
 * objects with state machines, wires with refusals, secrets/resources with root-of-trust
 * blast radius), agent handoff prompts, searchable seams, and host-extensible slots.
 */
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, Focus, GitFork, Route as RouteIcon, Search, X } from "lucide-react";
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "../cn.ts";
import { Button, buttonVariants } from "../components/button.tsx";
import { FRESHNESS_TONE, anchorFreshness, formatFreshnessChip } from "./anchor-freshness.ts";
import { DeclarationsList, Fact, Heading, MetaValue } from "./inspector-meta.tsx";
import {
  EMPTY_VERTICAL_SCROLL_STATE,
  measureVerticalScrollContainer,
  sameVerticalScrollState,
} from "./menu-scroll.ts";
import { type LabEdge, type LabNode, resolveSiteHref } from "./model.ts";
import { NodeAgentPromptCard } from "./node-prompt-card.tsx";
import { KIND_ICON, KIND_TEXT, SECRET_ICON, TYPE_BG, TYPE_TEXT } from "./palette.ts";
import { BreakableText, CopyId, GraphChip } from "./primitives.tsx";
import { asLabel, type GraphIndex, KIND_WORD, type Scene, type SceneNode, TYPE_WORD } from "./scene.ts";
import { declarationsOf } from "./seam-inspector.ts";
import { SeamInspectorView } from "./seam-inspector-view.tsx";
import { plural } from "./text.ts";
import {
  type AnchorBlastRadius,
  auditAnchorBlastRadius,
  blastRadiusNodeCount,
  isTrustRootNode,
} from "./trust.ts";
import { OpenBecauseBadge, PrincipalChips } from "./trust-posture.tsx";
import { useSyncedScrollState } from "./use-synced-scroll-state.ts";

export type AnchorBlastPresentation = {
  readonly heading: "Root-of-trust blast radius" | "Resource blast radius";
  readonly isTrustRoot: boolean;
  readonly directHeading: "Custodians (reads)" | "Readers (reads)";
  readonly directNodes: readonly LabNode[];
};

export function describeAnchorBlast(
  node: Pick<LabNode, "kind" | "probe" | "observed">,
  blast: Pick<AnchorBlastRadius, "anchoredEdges" | "custodians" | "readers">,
): AnchorBlastPresentation | null {
  if (node.kind !== "secret" && node.kind !== "res") return null;
  const isTrustRoot = isTrustRootNode(node, blast);
  return {
    heading: isTrustRoot ? "Root-of-trust blast radius" : "Resource blast radius",
    isTrustRoot,
    directHeading: node.kind === "secret" ? "Custodians (reads)" : "Readers (reads)",
    directNodes: node.kind === "secret" ? blast.custodians : blast.readers,
  };
}

export function formatForwardReachSummary(serviceCount: number, doorCount: number): string {
  return `Forward reach · ${plural(serviceCount, "service")} · ${plural(doorCount, "door")}`;
}

export function formatFrameBlastRadiusLabel(impactedCount: number): string {
  return `Frame blast radius (${impactedCount})`;
}

export function formatFrameBlastRadiusTitle(kind: "secret" | "res", impactedCount: number): string {
  const anchorWord = kind === "secret" ? "secret" : "resource";
  return `Frame this ${anchorWord} and its ${plural(impactedCount, "impacted node")} on the canvas`;
}

export type NodeInspectorSlotContext = {
  readonly node: LabNode;
  readonly idx: GraphIndex;
  readonly githubOwner: string | null;
};

export type InspectorProps = {
  readonly idx: GraphIndex;
  readonly scene: Scene;
  readonly node: string | null;
  readonly edge: string | null;
  readonly githubOwner: string | null;
  readonly onClose: () => void;
  readonly onSelect: (id: string) => void;
  readonly onSelectEdge: (id: string) => void;
  readonly onHoverEdge: (id: string | null) => void;
  readonly onFocusNodes: (ids: readonly string[]) => void;
  readonly onRoot: (id: string, dir?: "out" | "in" | "both") => void;
  readonly onTrace: (id: string) => void;
  readonly onUnfold: (id: string) => void;
  readonly onFold: (id: string) => void;
  readonly foldOfMember: string | null;
  readonly renderNodeHeaderActions?: ((node: LabNode) => ReactNode) | undefined;
  readonly renderNodeAgentPrompt?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
  readonly renderNodeSections?: ((ctx: NodeInspectorSlotContext) => ReactNode) | undefined;
};

export function Inspector(props: InspectorProps) {
  const { idx, scene } = props;
  const asideRef = useRef<HTMLElement | null>(null);
  const { scrollState, measure, measureOnScroll, reset } = useSyncedScrollState(
    EMPTY_VERTICAL_SCROLL_STATE,
    measureVerticalScrollContainer,
    sameVerticalScrollState,
  );
  const sceneNode = props.node === null ? undefined : scene.nodes.get(props.node);
  const edge = props.edge === null ? undefined : idx.edges.get(props.edge);
  const targetKey = edge
    ? `edge:${edge.id}`
    : sceneNode?.fold
      ? `fold:${sceneNode.id}`
      : props.node
        ? `node:${props.node}`
        : null;

  const bindAside = useCallback(
    (node: HTMLElement | null) => {
      if (node === null) return;
      asideRef.current = node;
      measure(node);
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure(node));
      observer?.observe(node);
      return () => {
        observer?.disconnect();
        if (asideRef.current === node) asideRef.current = null;
        reset();
      };
    },
    [measure, reset],
  );

  useLayoutEffect(() => {
    if (targetKey === null) return;
    const el = asideRef.current;
    if (el === null) return;
    el.scrollTop = 0;
    measure(el);
    const body = el.children[1];
    if (typeof ResizeObserver === "undefined" || !(body instanceof HTMLElement)) return;
    const observer = new ResizeObserver(() => measure(el));
    observer.observe(body);
    return () => observer.disconnect();
  }, [targetKey, measure]);

  if (!sceneNode && !edge && !props.node) return null;
  return (
    <aside
      ref={bindAside}
      aria-label="Inspector"
      onScroll={(event) => measureOnScroll(event.currentTarget)}
      onFocus={(event) => measure(event.currentTarget)}
      className="flex min-h-0 w-full flex-col overflow-y-auto scroll-pt-12 scroll-pb-14 bg-panel max-lg:absolute max-lg:inset-0 max-lg:z-20 lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:z-20 lg:w-88 lg:rounded-lg lg:border lg:border-hairline-strong lg:shadow-panel 2xl:static 2xl:shrink-0 2xl:rounded-none 2xl:border-0 2xl:border-l 2xl:border-hairline 2xl:bg-ground 2xl:shadow-none"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline bg-inherit px-4 py-2">
        <span className="font-mono text-micro text-ink-3">{edge ? "Seam" : sceneNode?.fold ? "Folded fan" : "Node"}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 min-h-0"
          aria-label="Close the inspector (Esc)"
          onClick={() => {
            props.onHoverEdge(null);
            props.onClose();
          }}
        >
          <X />
        </Button>
      </div>
      {edge ? (
        <SeamInspectorView
          key={edge.id}
          idx={idx}
          seam={edge}
          githubOwner={props.githubOwner}
          onSelect={props.onSelect}
          onFocusNodes={props.onFocusNodes}
          onRoot={props.onRoot}
        />
      ) : sceneNode?.fold ? (
        <FoldView key={sceneNode.id} {...props} fold={sceneNode} />
      ) : props.node ? (
        <NodeView key={props.node} {...props} id={props.node} />
      ) : null}
      {scrollState.canScrollDown && (
        <div
          data-slot="inspector-scroll-cue"
          className="pointer-events-none sticky bottom-0 z-10 h-0 shrink-0 overflow-visible"
        >
          <div className="absolute inset-x-0 bottom-0 flex flex-col">
            <div
              aria-hidden="true"
              data-slot="inspector-fade-bottom"
              className="h-6 bg-linear-to-t from-panel via-panel/80 to-transparent 2xl:from-ground 2xl:via-ground/80"
            />
            <div
              data-slot="inspector-scroll-hint"
              className="flex items-center gap-1.5 border-t border-hairline bg-sunken px-4 py-1.5 font-mono text-micro text-ink-3"
            >
              <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
              <span>Scroll for more</span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

const UNSTATED = "not stated";

function StackedFact({
  term,
  srOnlyTerm = false,
  children,
}: {
  readonly term: string;
  readonly srOnlyTerm?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="py-2">
      <dt className={srOnlyTerm ? "sr-only" : "mb-1 text-micro text-ink-3"}>{term}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}

function DoorFacts({ n, idx, onSelect }: { readonly n: LabNode; readonly idx: GraphIndex; readonly onSelect: (id: string) => void }) {
  const envelopeId = n.envelope;
  return (
    <>
      <Fact term="Exposure" quiet={!n.exposure}>
        <MetaValue category="exposure" value={n.exposure} />
      </Fact>
      <Fact term="Impact floor" quiet={!n.impactFloor}>
        {n.impactFloor ? <GraphChip tone="scope">{n.impactFloor}</GraphChip> : UNSTATED}
      </Fact>
      {n.via && (
        <Fact term="Via">
          <MetaValue category="via" value={n.via} />
        </Fact>
      )}
      {envelopeId && (
        <Fact term="Wire envelope">
          <button type="button" onClick={() => onSelect(envelopeId)} className="cursor-pointer font-mono text-micro text-accent underline underline-offset-2">
            <BreakableText>{idx.nodes.get(envelopeId)?.name ?? envelopeId}</BreakableText>
          </button>
        </Fact>
      )}
      {n.accepts && n.accepts.length > 0 && (
        <StackedFact term="Accepted principals">
          <PrincipalChips srns={n.accepts} idx={idx} onSelect={onSelect} />
        </StackedFact>
      )}
      {n.open && (
        <StackedFact term="Trust posture" srOnlyTerm>
          <OpenBecauseBadge open={n.open} />
        </StackedFact>
      )}
    </>
  );
}

function ObjectFacts({ n, idx, onSelect }: { readonly n: LabNode; readonly idx: GraphIndex; readonly onSelect: (id: string) => void }) {
  const states = n.states ? Object.entries(n.states) : [];
  return (
    <>
      {n.alias && <Fact term="Alias">{n.alias}</Fact>}
      {n.version && <Fact term="Version">{n.version}</Fact>}
      {states.length > 0 && (
        <StackedFact term={`States · ${states.length}`}>
          <div className="flex flex-wrap gap-1.5">
            {states.map(([name, def]) => (
              <GraphChip key={name} tone={def.independent ? "warn" : def.kind === "minted" ? "ok" : "scope"}>
                {name} · {def.kind}
                {def.independent ? " · ind" : ""}
                {def.terminal ? " · terminal" : ""}
              </GraphChip>
            ))}
          </div>
        </StackedFact>
      )}
      {n.derivedFrom && n.derivedFrom.length > 0 && (
        <StackedFact term="Derived from">
          <div className="flex flex-wrap gap-1">
            {n.derivedFrom.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => onSelect(src)}
                className="cursor-pointer rounded-sm border border-hairline bg-panel px-2 py-0.5 font-mono text-micro text-ink-2 hover:border-accent/60 hover:text-accent"
              >
                {idx.nodes.get(src)?.name ?? src}
              </button>
            ))}
          </div>
        </StackedFact>
      )}
    </>
  );
}

function WireFacts({ n }: { readonly n: LabNode }) {
  return (
    <>
      {n.version && <Fact term="Version">{n.version}</Fact>}
      {n.refusals && n.refusals.length > 0 && (
        <StackedFact term={`Refusals · ${n.refusals.length}`}>
          <div className="flex flex-wrap gap-1">
            {n.refusals.map((r) => (
              <GraphChip key={r.code} tone={r.retryable ? "warn" : "quiet"}>
                {r.code}
                {r.retryable ? " · retryable" : ""}
              </GraphChip>
            ))}
          </div>
        </StackedFact>
      )}
    </>
  );
}

function AnchorBlastSection({
  n,
  idx,
  onSelect,
  onFocusNodes,
}: {
  readonly n: LabNode;
  readonly idx: GraphIndex;
  readonly onSelect: (id: string) => void;
  readonly onFocusNodes: (ids: readonly string[]) => void;
}) {
  const blast = useMemo(() => auditAnchorBlastRadius(n.id, idx), [idx, n.id]);
  const presentation = describeAnchorBlast(n, blast);
  if (!presentation || (n.kind !== "secret" && n.kind !== "res")) return null;
  const trimmedProbe = n.probe?.trim() || undefined;
  const showFreshnessChip = n.kind === "res" && (trimmedProbe !== undefined || n.observed !== undefined);
  const showUnprobedAnchorChip =
    n.kind === "res" && !showFreshnessChip && blast.anchoredEdges.length > 0;
  const hasStatusChips =
    n.kind === "secret" ||
    showFreshnessChip ||
    showUnprobedAnchorChip ||
    Boolean(n.env) ||
    blast.selfForgeableEdges.length > 0;
  const hasForwardReach = blast.services.length > 0 || blast.doors.length > 0;
  if (!hasStatusChips && presentation.directNodes.length === 0 && !hasForwardReach) return null;
  const blastCount = blastRadiusNodeCount(blast);
  const freshness = anchorFreshness(n, Date.parse(idx.graph.generatedAt));
  return (
    <section>
      <Heading>{presentation.heading}</Heading>
      <div className="space-y-2 text-micro">
        {hasStatusChips && (
          <div className="flex flex-wrap items-center gap-1.5">
            {n.kind === "secret" && (
              <GraphChip tone={blast.isEstateHeld ? "warn" : "ok"}>{blast.isEstateHeld ? "Estate-held (reads)" : "External secret"}</GraphChip>
            )}
            {showFreshnessChip && (
              <GraphChip tone={FRESHNESS_TONE[freshness.state]}>
                {formatFreshnessChip(freshness, trimmedProbe)}
              </GraphChip>
            )}
            {showUnprobedAnchorChip && <GraphChip tone="warn">Unprobed anchor</GraphChip>}
            {n.env && <GraphChip tone="scope">{n.env}</GraphChip>}
            {blast.selfForgeableEdges.length > 0 && <GraphChip tone="danger">{blast.selfForgeableEdges.length} self-forgeable</GraphChip>}
          </div>
        )}
        {presentation.directNodes.length > 0 && (
          <div>
            <div className="mb-1 font-mono text-ink-3">{presentation.directHeading}</div>
            <div className="flex flex-wrap gap-1">
              {presentation.directNodes.map((direct) => (
                <button
                  key={direct.id}
                  type="button"
                  onClick={() => onSelect(direct.id)}
                  className="cursor-pointer rounded-sm border border-hairline-strong bg-panel px-2 py-0.5 font-mono text-ink hover:border-accent/60 hover:text-accent"
                >
                  {direct.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasForwardReach && (
          <div>
            <div className="mb-1 font-mono text-ink-3">{formatForwardReachSummary(blast.services.length, blast.doors.length)}</div>
            <div className="flex flex-wrap gap-1">
              {[...blast.services, ...blast.doors].map((target) => (
                <button
                  key={target.id}
                  type="button"
                  onClick={() => onSelect(target.id)}
                  className="cursor-pointer rounded-sm border border-hairline bg-panel px-2 py-0.5 text-ink-2 hover:border-accent/60 hover:text-accent"
                >
                  {target.name}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-2 h-7 min-h-0 px-2.5 text-micro"
              title={formatFrameBlastRadiusTitle(n.kind, blastCount)}
              onClick={() => onFocusNodes(blast.allNodeIds)}
            >
              <Focus className="size-3" /> {formatFrameBlastRadiusLabel(blastCount)}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function NodeFacts({ n, idx, onSelect }: { readonly n: LabNode; readonly idx: GraphIndex; readonly onSelect: (id: string) => void }) {
  return (
    <dl className="divide-y divide-hairline/60">
      <Fact term="Owner">{n.owner}</Fact>
      <Fact term="Authority" quiet={!n.authority}>
        <MetaValue category="authority" value={n.authority} />
      </Fact>
      {n.kind === "door" && <DoorFacts n={n} idx={idx} onSelect={onSelect} />}
      {n.kind === "obj" && <ObjectFacts n={n} idx={idx} onSelect={onSelect} />}
      {n.kind === "wire" && <WireFacts n={n} />}
      {(n.kind === "res" || n.kind === "secret") && n.probe && <Fact term="Probe">{n.probe}</Fact>}
      <Fact term="Provenance">
        <MetaValue category="provenance" value={n.provenance} />
      </Fact>
      {n.repos.length > 1 && <Fact term="Repos">{n.repos.join(", ")}</Fact>}
      <Fact term="Observed in" quiet={n.envs.length === 0}>
        {n.envs.length === 0 ? "no environment yet" : n.envs.join(", ")}
      </Fact>
    </dl>
  );
}

function ReachChain({ idx, scene, id, onSelect }: { readonly idx: GraphIndex; readonly scene: Scene; readonly id: string; readonly onSelect: (id: string) => void }) {
  const depth = scene.reach.depth.get(id);
  const side = scene.reach.side.get(id);
  if (depth === undefined || scene.root === null || id === scene.root) return null;
  const chain: string[] = [];
  let cur: string | undefined = id;
  while (cur !== undefined) {
    chain.unshift(cur);
    cur = scene.reach.parent.get(cur)?.node;
  }
  return (
    <>
      <Heading>How it's reached</Heading>
      <ol className="relative ml-1.5 border-l border-hairline-strong pl-4">
        {chain.map((c, i) => {
          const via = scene.reach.parent.get(c);
          const e = via ? idx.edges.get(via.edge) : undefined;
          return (
            <li key={c} className="relative pb-2">
              <span aria-hidden="true" className={cn("absolute top-1.5 -left-5 size-2 rounded-sm border border-ground", e ? TYPE_BG[e.type] : "bg-accent")} />
              {e && i > 0 && (
                <div className="text-micro text-ink-3">{side === -1 ? `${asLabel(TYPE_WORD[e.type])} ←` : `${asLabel(TYPE_WORD[e.type])}${e.via ? ` · ${e.via}` : ""}`}</div>
              )}
              <button type="button" className={cn("cursor-pointer text-left text-ui break-words hover:text-accent", c === id ? "font-semibold text-ink" : "text-ink-2")} onClick={() => onSelect(c)}>
                <BreakableText>{idx.nodes.get(c)?.name ?? c}</BreakableText>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="text-micro text-ink-3">
        Hop {depth}, {side === -1 ? "calls or reads the root" : "reached from the root"}
      </p>
    </>
  );
}

function NodeActionRow(props: {
  readonly node: LabNode;
  readonly showTrace: boolean;
  readonly primaryHref: string | null;
  readonly onRoot: InspectorProps["onRoot"];
  readonly onFocusNodes: (ids: readonly string[]) => void;
  readonly onTrace: (id: string) => void;
  readonly extra?: ReactNode;
}) {
  return (
    <div className="mt-4 flex flex-wrap gap-1.5">
      <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => props.onRoot(props.node.id, "out")}>
        <GitFork /> Walk from here
      </Button>
      <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => props.onRoot(props.node.id, "in")}>
        <ArrowLeft /> Who calls it
      </Button>
      <Button type="button" variant="ghost" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => props.onFocusNodes([props.node.id])} title="Center on canvas">
        <Focus /> Focus
      </Button>
      {props.showTrace && (
        <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => props.onTrace(props.node.id)}>
          <RouteIcon /> Trace
        </Button>
      )}
      {props.primaryHref && (
        <a
          href={props.primaryHref}
          target="_blank"
          rel="noreferrer"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "h-7 min-h-0 px-2.5 text-micro")}
        >
          <span className="sr-only">Open in </span>GitHub <ArrowUpRight />
        </a>
      )}
      {props.extra}
    </div>
  );
}

function NodeView(props: InspectorProps & { readonly id: string }) {
  const { idx, scene, id, foldOfMember } = props;
  const n = idx.nodes.get(id);

  const decls = useMemo(() => (n ? declarationsOf(n) : []), [n]);
  const primaryHref = useMemo(
    () => decls.map((d) => resolveSiteHref(d, props.githubOwner)).find((href): href is string => href !== null) ?? null,
    [decls, props.githubOwner],
  );

  if (!n) return null;
  const Icon = KIND_ICON[n.kind];
  const iconColor = KIND_TEXT[n.kind];
  const out = idx.out.get(id) ?? [];
  const inn = idx.in.get(id) ?? [];
  const inView = (e: LabEdge) => scene.memberOf.has(e.id);
  const slotCtx: NodeInspectorSlotContext = { node: n, idx, githubOwner: props.githubOwner };

  return (
    <div className="px-4 pt-3 pb-6">
      <div className="flex items-center gap-2 text-micro text-ink-3">
        <Icon className={cn("size-3.5", iconColor)} aria-hidden="true" />
        {asLabel(KIND_WORD[n.kind])}
        {n.drift && <span className="text-danger">· drift ({n.driftCases})</span>}
      </div>
      <h2 className="mt-1 font-display text-h3 font-medium text-balance break-words text-ink">
        <BreakableText>{n.name}</BreakableText>
      </h2>
      <CopyId value={n.id} label="srn" />
      {n.description && <p className="mt-2 text-ui text-ink-2">{n.description}</p>}

      <NodeActionRow
        node={n}
        showTrace={scene.root !== null && scene.root !== id}
        primaryHref={primaryHref}
        onRoot={props.onRoot}
        onFocusNodes={props.onFocusNodes}
        onTrace={props.onTrace}
        extra={props.renderNodeHeaderActions?.(n)}
      />

      {foldOfMember !== null && (
        <button type="button" className="mt-2 cursor-pointer text-micro text-accent underline underline-offset-2 hover:text-accent-strong" onClick={() => props.onFold(foldOfMember)}>
          Fold its siblings back up
        </button>
      )}

      <AnchorBlastSection n={n} idx={idx} onSelect={props.onSelect} onFocusNodes={props.onFocusNodes} />
      {props.renderNodeAgentPrompt ? (
        props.renderNodeAgentPrompt(slotCtx)
      ) : (
        <NodeAgentPromptCard node={n} idx={idx} githubOwner={props.githubOwner} />
      )}
      {props.renderNodeSections?.(slotCtx)}
      <ReachChain idx={idx} scene={scene} id={id} onSelect={props.onSelect} />

      <Heading>Declarations & code sites · {decls.length}</Heading>
      <DeclarationsList sites={decls} githubOwner={props.githubOwner} />

      <Heading>What the graph states</Heading>
      <NodeFacts n={n} idx={idx} onSelect={props.onSelect} />

      <SeamList title={`Out · ${out.length}`} seams={out} other={edgeTo} dir="out" {...props} inView={inView} />
      <SeamList title={`In · ${inn.length}`} seams={inn} other={edgeFrom} dir="in" {...props} inView={inView} />
    </div>
  );
}

const edgeTo = (e: LabEdge) => e.to;
const edgeFrom = (e: LabEdge) => e.from;

function SeamList(
  props: InspectorProps & {
    readonly title: string;
    readonly seams: readonly LabEdge[];
    readonly other: (e: LabEdge) => string;
    readonly dir: "out" | "in";
    readonly inView: (e: LabEdge) => boolean;
  },
) {
  const { idx, seams, other } = props;
  const [filter, setFilter] = useState("");
  const sorted = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = seams.filter((e) => {
      if (q === "") return true;
      const otherName = (idx.nodes.get(other(e))?.name ?? other(e)).toLowerCase();
      return otherName.includes(q) || e.type.includes(q) || (e.via?.toLowerCase().includes(q) ?? false);
    });
    return list.toSorted((a, b) => a.type.localeCompare(b.type) || other(a).localeCompare(other(b)));
  }, [filter, idx, other, seams]);

  if (props.seams.length === 0) return null;
  const Arrow = props.dir === "out" ? ArrowRight : ArrowLeft;
  return (
    <>
      <Heading>{props.title}</Heading>
      {props.seams.length > 8 && (
        <div className="mb-1.5 flex h-7 items-center gap-1.5 rounded-md border border-hairline bg-panel px-2 focus-within:border-accent">
          <Search className="size-3 shrink-0 text-ink-3" aria-hidden="true" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${props.seams.length} seams…`}
            aria-label={`Filter ${props.title}`}
            className="min-w-0 flex-1 bg-transparent text-micro text-ink outline-none placeholder:text-ink-3"
          />
        </div>
      )}
      <ul className="space-y-0.5" onMouseLeave={() => props.onHoverEdge(null)}>
        {sorted.map((e) => {
          const o = props.other(e);
          const n = props.idx.nodes.get(o);
          const drawn = props.inView(e);
          return (
            <li key={e.id}>
              <button
                type="button"
                className={cn("flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-micro transition-colors hover:bg-ink/4", !drawn && "opacity-60")}
                onMouseEnter={() => props.onHoverEdge(e.id)}
                onMouseLeave={() => props.onHoverEdge(null)}
                onClick={() => {
                  props.onHoverEdge(null);
                  if (drawn) props.onSelectEdge(e.id);
                  else props.onSelect(o);
                }}
                title={drawn ? "Inspect this seam" : "Not drawn in this view"}
              >
                <Arrow className={cn("size-3 shrink-0", TYPE_TEXT[e.type])} aria-hidden="true" />
                <span className="w-12 shrink-0 text-ink-3">{asLabel(TYPE_WORD[e.type])}</span>
                <span className="min-w-0 truncate text-ink-2">{n?.name ?? o}</span>
                {n?.kind === "secret" && <SECRET_ICON className="size-3 shrink-0 text-(--gl-secret)" aria-label="secret" />}
                {e.via && <span className="ml-auto shrink-0 font-mono text-ink-3">{e.via}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function FoldView(props: InspectorProps & { readonly fold: SceneNode }) {
  const { idx, fold } = props;
  return (
    <div className="px-4 pt-3 pb-6">
      <h2 className="font-display text-h3 font-medium text-balance break-words text-ink">
        <BreakableText>{fold.name}</BreakableText>
      </h2>
      <p className="mt-1 text-ui text-ink-2">
        Leaves of one node, drawn as one so the canvas stays legible{fold.secrets > 0 ? `; ${fold.secrets} of them secret` : ""}.
      </p>
      <div className="mt-3">
        <Button type="button" variant="secondary" size="sm" className="h-7 min-h-0 px-2.5 text-micro" onClick={() => props.onUnfold(fold.id)}>
          Unfold onto the canvas
        </Button>
      </div>
      <Heading>Members · {fold.members.length}</Heading>
      <ul className="space-y-0.5">
        {fold.members.map((m) => {
          const n = idx.nodes.get(m);
          return (
            <li key={m}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left text-micro text-ink-2 transition-colors hover:bg-ink/4 hover:text-ink"
                onClick={() => props.onSelect(m)}
              >
                {n?.kind === "secret" ? <SECRET_ICON className="size-3 text-(--gl-secret)" aria-label="secret" /> : <span className="size-3" />}
                <span className="min-w-0 truncate font-mono">{n?.name ?? m}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

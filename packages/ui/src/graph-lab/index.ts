/**
 * `@sibylline-labs/ui/graph-lab` — HiDPI Canvas 2D architecture graph explorer.
 *
 * Renders Pragma 2.0 graphs (or custom `LabGraph` payloads) with bands, rings, and web layouts,
 * question-driven analytical lenses, trust-posture & blast-radius inspection, and YAML agent
 * handoff prompts.
 */
export {
  buildNodeAgentPrompt,
  buildPragmaFixPrompt,
  buildSeamAgentPrompt,
  type NodeRecordSummary,
  type PromptResult,
} from "./agent-prompt.ts";
export { anchorFreshness, FRESHNESS_TONE, type AnchorFreshness } from "./anchor-freshness.ts";
export {
  answer,
  askText,
  DOOR_QUESTIONS,
  flagsIn,
  OBJECT_QUESTIONS,
  QUESTION_IDS,
  whatIf,
  type QuestionId,
  type Row,
  type Section,
  type Tone,
  type WhatIf,
} from "./ask.ts";
export { AskPanel, type AskPanelProps } from "./ask-panel.tsx";
export { fitViewForBounds, frameBoxesView, type View } from "./camera.ts";
export { GraphCanvas, type CanvasProps, type FocusRequest, type Highlight } from "./canvas.tsx";
export { Inspector, type InspectorProps, type NodeInspectorSlotContext } from "./inspector.tsx";
export { DeclarationsList, Fact, Heading, MetaValue } from "./inspector-meta.tsx";
export { GraphLab, type GraphLabCommandContext, type GraphLabProps, type LabSearch } from "./lab.tsx";
export { layoutScene, pillSize, type Box, type Guide, type Layout, type LayoutKind, type Point, type Route } from "./layout.ts";
export {
  resolveSiteHref,
  type EdgeType,
  type LabDrift,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type LabObjectStateDef,
  type LabOpenReason,
  type LabTrustAnchorExpr,
  type LabTrustAnchorLeaf,
  type LabWireRefusal,
  type NodeKind,
  type Site,
} from "./model.ts";
export { NodeAgentPromptCard } from "./node-prompt-card.tsx";
export {
  labGraphFromPragma,
  type PragmaDeclarationJson,
  type PragmaEdgeJson,
  type PragmaGraphJson,
  type PragmaNodeJson,
  type PragmaTransitionJson,
} from "./pragma-adapter.ts";
export { CopyId, GraphChip, RelativeTimestamp, useClipboardCopy } from "./primitives.tsx";
export {
  asLabel,
  EDGE_TYPES,
  indexGraph,
  KIND_WORD,
  NODE_KINDS,
  project,
  sceneOf,
  TYPE_WORD,
  walk,
  type Direction,
  type GraphIndex,
  type Reach,
  type Scene,
  type SceneEdge,
  type SceneNode,
} from "./scene.ts";
export {
  declarationsOf,
  inferGithubOwner,
  ownerOf,
  parseSrn,
  pragmaGap,
  resolveGuards,
  resolveWireEnvelope,
  type GuardRef,
  type ParsedSrn,
  type PragmaMissingField,
  type WireEnvelopeResolution,
} from "./seam-inspector.ts";
export { SeamInspectorView, type SeamInspectorViewProps } from "./seam-inspector-view.tsx";
export { activeSource, estateName, estateStats, scopeToSource, type EstateStat } from "./source-scope.ts";
export {
  auditAnchorBlastRadius,
  evaluateTrustPosture,
  isTrustAnchorLeaf,
  resolvePrincipalChip,
  seamCustodyReads,
  shortAnchorLabel,
  type AnchorBlastRadius,
  type PrincipalChip,
  type SeamCustodyReadRow,
  type TrustPostureResult,
  type TrustPostureStatus,
} from "./trust.ts";
export { OpenBecauseBadge, PrincipalChips, TrustFormulaTree, TrustPostureBadge } from "./trust-posture.tsx";
export { useGraphLab } from "./use-graph-lab.ts";
export {
  computeWithheldKinds,
  defaultKindsForView,
  isLargeEstate,
  resolveKindsParam,
  SEAM_MAP_THRESHOLD,
  serializeKindsParam,
  type WithheldKindItem,
} from "./view-mode.ts";

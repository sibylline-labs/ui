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
export {
  anchorFreshness,
  formatAge,
  formatFreshnessChip,
  FRESHNESS_TONE,
  type AnchorFreshness,
  type AnchorFreshnessInput,
  type AnchorFreshnessState,
} from "./anchor-freshness.ts";
export {
  answer,
  askText,
  DOOR_QUESTIONS,
  flagsIn,
  OBJECT_QUESTIONS,
  QUESTION_IDS,
  reachable,
  whatIf,
  type QuestionId,
  type Row,
  type Section,
  type Tone,
  type WhatIf,
} from "./ask.ts";
export { AskPanel, type AskPanelProps } from "./ask-panel.tsx";
export {
  CONTEXT_TRAY_BOTTOM_INSET,
  FOCUS_BANNER_TOP_INSET,
  LAYER_CUE_TOP_INSET,
  STACKED_TOP_HUD_INSET,
  TOP_HUD_SIDE_BY_SIDE_MIN_W,
  fitFullBounds,
  fitViewForBounds,
  floatingContextTrayInset,
  floatingFocusBannerInset,
  frameBandStepView,
  frameBoxesView,
  inspectorCloseRefitView,
  isLayerCueStacked,
  radialHeadingHitsTopInset,
  shiftRadialViewClearOfTopInset,
  visibleBandWindow,
  type BandWindow,
  type InspectorCloseRefitInput,
  type View,
} from "./camera.ts";
export { GraphCanvas, type CanvasProps, type FocusRequest, type Highlight } from "./canvas.tsx";
export { dashArrayOf, resolveCanvasPalette, type CanvasPalette } from "./canvas-theme.ts";
export { explainMeta, GLOSSARY } from "./glossary.ts";
export { Inspector, type InspectorProps, type NodeInspectorSlotContext } from "./inspector.tsx";
export { DeclarationsList, Fact, Heading, MetaValue } from "./inspector-meta.tsx";
export { isTypingTarget } from "./keys.ts";
export { GraphLab, type GraphLabCommandContext, type GraphLabProps, type LabSearch } from "./lab.tsx";
export {
  BAND_PAD_X,
  CARD_HALO_OUTSET,
  columnBandRect,
  columnHeadingBox,
  layoutScene,
  pillSize,
  ringHeadingBox,
  type BandRect,
  type Box,
  type ColumnGuide,
  type Guide,
  type Layout,
  type LayoutKind,
  type Point,
  type RingGuide,
  type Route,
} from "./layout.ts";
export {
  isSafeGithubHref,
  resolveSiteHref,
  siteHref,
  type DoorExposure,
  type DriftMark,
  type EdgeType,
  type Env,
  type ImpactFloor,
  type LabAnchorObservation,
  type LabDrift,
  type LabEdge,
  type LabGraph,
  type LabNode,
  type LabObjectStateDef,
  type LabOpenReason,
  type LabTransition,
  type LabTrustAnchorExpr,
  type LabTrustAnchorLeaf,
  type LabWireRefusal,
  type NodeKind,
  type Provenance,
  type Site,
} from "./model.ts";
export { NodeAgentPromptCard } from "./node-prompt-card.tsx";
export { dashOf, widthOf } from "./palette.ts";
export {
  labGraphFromPragma,
  type PragmaDeclarationJson,
  type PragmaEdgeJson,
  type PragmaGraphJson,
  type PragmaNodeJson,
  type PragmaTransitionJson,
} from "./pragma-adapter.ts";
export { BreakableText, CopyId, GraphChip, RelativeTimestamp, useClipboardCopy } from "./primitives.tsx";
export { planRadialLabels, type PlannedRadialLabel, type RadialLabelInput } from "./renderer.ts";
export { prepareScene, type PreparedEdge, type PreparedScene } from "./renderer-scene.ts";
export {
  asLabel,
  EDGE_TYPES,
  indexGraph,
  KIND_PLURAL,
  KIND_WORD,
  NODE_KINDS,
  project,
  sceneOf,
  TYPE_WORD,
  walk,
  type Direction,
  type GraphIndex,
  type Query,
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
export { activeSource, boundaryNodeCount, estateName, estateStats, scopeToSource, type EstateStat } from "./source-scope.ts";
export { buildSpatialIndex, type SpatialIndex, type ViewportRect } from "./spatial.ts";
export {
  auditAnchorBlastRadius,
  blastRadiusNodeCount,
  evaluateTrustPosture,
  findDerivedParamIssues,
  findOrphanedMintedStates,
  formatTrustFormula,
  isTrustAnchorLeaf,
  isTrustRootNode,
  listTrustRoots,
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

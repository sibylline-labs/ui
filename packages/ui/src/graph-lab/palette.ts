/**
 * How the graph lab encodes Pragma 2.0 node kinds (8) and edge types (2).
 * Hues are tokens on `.graph-lab` (graph-lab.css) so Canvas 2D and HTML share one source.
 */
import { Box, Database, Diamond, DoorOpen, Flag, LockKeyhole, Mail, Server, SlidersHorizontal, type LucideIcon } from "lucide-react";

import type { EdgeType, NodeKind } from "./model.ts";

export const TYPE_COLOR: Readonly<Record<EdgeType, string>> = {
  calls: "var(--gl-calls)",
  reads: "var(--gl-reads)",
};

export const KIND_COLOR: Readonly<Record<NodeKind, string>> = {
  svc: "var(--gl-svc)",
  door: "var(--gl-door)",
  res: "var(--gl-res)",
  obj: "var(--gl-obj)",
  wire: "var(--gl-wire)",
  secret: "var(--gl-secret)",
  flag: "var(--gl-flag)",
  config: "var(--gl-config)",
};

export const TYPE_TEXT: Readonly<Record<EdgeType, string>> = {
  calls: "text-(--gl-calls)",
  reads: "text-(--gl-reads)",
};

export const TYPE_BG: Readonly<Record<EdgeType, string>> = {
  calls: "bg-(--gl-calls)",
  reads: "bg-(--gl-reads)",
};

export const KIND_TEXT: Readonly<Record<NodeKind, string>> = {
  svc: "text-(--gl-svc)",
  door: "text-(--gl-door)",
  res: "text-(--gl-res)",
  obj: "text-(--gl-obj)",
  wire: "text-(--gl-wire)",
  secret: "text-(--gl-secret)",
  flag: "text-(--gl-flag)",
  config: "text-(--gl-config)",
};

export const KIND_ICON: Readonly<Record<NodeKind, LucideIcon>> = {
  svc: Server,
  door: DoorOpen,
  res: Database,
  obj: Diamond,
  wire: Mail,
  secret: LockKeyhole,
  flag: Flag,
  config: SlidersHorizontal,
};

export const SECRET_ICON = LockKeyhole;
export const FOLD_ICON = Box;

export function dashOf(type: EdgeType, via: string | undefined, provenance: string | undefined): string | undefined {
  if (via === "https") return "7 4";
  if (via === "queue" || via === "queue:push" || via === "queue:pull") return "1.5 4";
  if (via === "ws" || via === "cron") return "4 3";
  if (type === "reads") return "3 3";
  if (provenance !== undefined && provenance === "derived") return "2 4";
  return undefined;
}

export function widthOf(type: EdgeType): number {
  return type === "calls" ? 1.8 : 1.2;
}

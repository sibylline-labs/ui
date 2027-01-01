"use client";

/**
 * Estate switcher bar for multi-source graphs: switches between All estates and any individual
 * source using `@sibylline-labs/ui`'s `SegmentedControl` (up to 4 options) or `Select`, with
 * per-estate node/service counts, last-push timestamps, and boundary counts.
 */
import { useMemo } from "react";

import { cn } from "../cn.ts";
import { SegmentedControl } from "../components/segmented-control.tsx";
import { Select } from "../components/select.tsx";
import type { LabGraph } from "./model.ts";
import { type EstateStat, estateStats } from "./source-scope.ts";
import { RelativeTimestamp } from "./primitives.tsx";
import { plural } from "./text.ts";

const ALL = "__all__";
const SEGMENT_LIMIT = 4;

const figures = (s: EstateStat): string => `${plural(s.nodes, "node")} · ${plural(s.services, "service")}`;

export type EstateSwitcherProps = {
  readonly graph: LabGraph;
  readonly source: string | null;
  /** Nodes drawn from outside the selected estate. */
  readonly boundary: number;
  readonly onSource: (source: string | null) => void;
};

export function EstateSwitcher({ graph, source, boundary, onSource }: EstateSwitcherProps) {
  const stats = useMemo(() => estateStats(graph), [graph]);
  if (stats.length < 2) return null;

  const options = [{ value: ALL, label: "All" }, ...stats.map((s) => ({ value: s.source, label: s.name }))];
  const value = source ?? ALL;
  const pick = (next: string) => onSource(next === ALL ? null : next);

  return (
    <div className="flex flex-col gap-1.5 border-b border-hairline bg-ground px-4 py-2 lg:flex-row lg:items-center lg:gap-4 lg:px-5">
      {options.length <= SEGMENT_LIMIT ? (
        <SegmentedControl aria-label="Estate" size="sm" className="lg:w-auto lg:shrink-0" value={value} options={options} onValueChange={pick} />
      ) : (
        <Select aria-label="Estate" className="h-9 lg:w-48" value={value} options={options} onValueChange={pick} />
      )}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono text-micro text-ink-3 tabular-nums">
        {stats
          .filter((s) => source === null || s.source === source)
          .map((s) => (
            <li key={s.source} className={cn(source !== null && "text-ink-2")}>
              <span className="font-medium text-ink">{s.name}</span> {figures(s)} ·{" "}
              {s.appliedAt === null ? (
                "push in progress"
              ) : (
                <>
                  pushed <RelativeTimestamp iso={s.appliedAt} />
                </>
              )}
            </li>
          ))}
        {boundary > 0 && <li>+{plural(boundary, "boundary node")}</li>}
      </ul>
    </div>
  );
}

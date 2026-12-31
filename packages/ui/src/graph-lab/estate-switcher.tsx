"use client";

/**
 * Estate switcher bar for multi-source graphs: switches between All estates and any individual
 * source using `@sibylline-labs/ui`'s `SegmentedControl` (desktop) and `Select` (mobile).
 */
import { useMemo } from "react";

import { SegmentedControl } from "../components/segmented-control.tsx";
import { Select } from "../components/select.tsx";
import type { LabGraph } from "./model.ts";
import { estateStats } from "./source-scope.ts";
import { RelativeTimestamp } from "./primitives.tsx";

const ALL = "__all__";

export type EstateSwitcherProps = {
  readonly graph: LabGraph;
  readonly source: string | null;
  readonly boundary: number;
  readonly onSource: (source: string | null) => void;
};

export function EstateSwitcher({ graph, source, boundary, onSource }: EstateSwitcherProps) {
  const stats = useMemo(() => estateStats(graph), [graph]);
  if (stats.length < 2) return null;

  const options = [
    { value: ALL, label: `All (${stats.length})` },
    ...stats.map((s) => ({ value: s.source, label: `${s.name} · ${s.services || s.nodes}` })),
  ];
  const value = source ?? ALL;
  const active = stats.find((s) => s.source === source) ?? null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-hairline bg-sunken/40 px-4 py-1.5 lg:px-5">
      <span className="font-mono text-micro text-ink-3">Estate</span>
      <div className="hidden md:block">
        <SegmentedControl
          aria-label="Estate"
          size="sm"
          className="w-auto"
          value={value}
          options={options}
          onValueChange={(next) => onSource(next === ALL ? null : next)}
        />
      </div>
      <div className="min-w-44 flex-1 md:hidden">
        <Select
          aria-label="Estate"
          className="h-8 text-micro"
          value={value}
          options={options}
          onValueChange={(next) => onSource(next === ALL ? null : next)}
        />
      </div>
      {active && (
        <span className="ml-auto font-mono text-micro text-ink-3 tabular-nums">
          {active.nodes} nodes
          {boundary > 0 ? ` · ${boundary} boundary` : ""}
          {active.appliedAt ? (
            <>
              {" "}
              · <RelativeTimestamp iso={active.appliedAt} />
            </>
          ) : null}
        </span>
      )}
    </div>
  );
}

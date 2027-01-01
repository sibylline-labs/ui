import type { CSSProperties, ReactNode } from "react";
import { cn } from "../cn.ts";

export interface Metric {
  readonly label: string;
  readonly value: string;
  readonly note?: ReactNode;
  readonly tone?: "ink" | "accent" | "ok" | "warn" | "danger";
}

export interface MetricStripProps {
  readonly metrics: readonly Metric[];
  /** On a phone, a row to each metric with its value at the end, in place of two columns. */
  readonly stack?: boolean;
  readonly className?: string;
}

const TONES = { ink: "text-ink", accent: "text-accent", ok: "text-ok", warn: "text-warn", danger: "text-danger" } as const;
const CHAR_EM = 0.65;

/**
 * Figures side by side. The metrics share one label, value and note row through subgrid, so the figures stand on one line
 * however many lines a label wraps to. Column width grows with the longest figure so long values stack before overflowing,
 * and step down together if a single column is still narrower than the figure.
 */
export const MetricStrip = ({ metrics, stack = false, className }: MetricStripProps) => {
  const longest = metrics.reduce((max, { value }) => Math.max(max, [...value].length), 0);
  const span = Number((Math.max(1, longest) * CHAR_EM).toFixed(2));
  const compact = stack && span <= 9;

  return (
    <dl
      style={{ "--metric-span": span } as CSSProperties}
      className={cn(
        "@container grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(9rem,calc(var(--text-figure)*var(--metric-span)))),1fr))] gap-x-5 gap-y-6",
        stack && "max-sm:grid-cols-1 max-sm:gap-y-0",
        className,
      )}
    >
      {metrics.map(({ label, value, note, tone = "ink" }) => (
        <div
          key={label}
          className={cn(
            "row-span-3 grid min-w-0 grid-rows-subgrid gap-y-1 border-t border-rule pt-3",
            stack && "max-sm:row-span-1 max-sm:grid-rows-none max-sm:py-3",
            compact && "max-sm:grid-cols-[1fr_auto] max-sm:items-baseline max-sm:gap-x-4",
          )}
        >
          <dt className="self-end type-ui text-ink-2">{label}</dt>
          <dd
            data-metric=""
            className={cn(
              "min-w-0 self-baseline whitespace-nowrap type-figure tabular-nums [font-size:clamp(var(--text-money),calc(100cqi/var(--metric-span)),var(--text-figure))]",
              TONES[tone],
            )}
          >
            {value}
          </dd>
          {note !== undefined && <dd className={cn("type-note text-ink-3", compact && "max-sm:col-span-2")}>{note}</dd>}
        </div>
      ))}
    </dl>
  );
};

"use client";

import { SegmentedControlItem, SegmentedControl as UiSegmentedControl } from "@ui-sdk/react/segmented-control";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";
import type { Option } from "../control.ts";

const frame = cva("relative grid w-full min-w-0 gap-1 rounded-sm border border-control-line bg-sunken p-1", {
  variants: {
    /** One row of equal columns at every width, or for long labels a list on a phone. A column is never narrower than its longest word. */
    stack: { false: "auto-cols-fr grid-flow-col", true: "md:auto-cols-fr md:grid-flow-col" },
  },
  defaultVariants: { stack: false },
});

const segment = cva(
  "relative flex cursor-pointer items-center justify-center rounded-xs px-1.5 text-center font-sans text-ui font-semibold text-ink-2 transition-colors duration-(--time-press) ease-out hover:text-ink focus-visible:z-10 data-checked:bg-segment data-checked:text-segment-ink data-checked:hover:text-segment-ink data-disabled:cursor-not-allowed data-disabled:text-ink-3 data-disabled:hover:text-ink-3 sm:px-3",
  { variants: { size: { sm: "min-h-8 py-1", md: "min-h-9 py-1.5" } }, defaultVariants: { size: "md" } },
);

export type SegmentedControlProps<Value extends string> = Omit<
  Styled<ComponentProps<typeof UiSegmentedControl<Value>>>,
  "children" | "onValueChange" | "orientation"
> &
  VariantProps<typeof frame> &
  VariantProps<typeof segment> & {
    readonly options: readonly Option<Value>[];
    readonly onValueChange?: (value: Value) => void;
  };

/** Picks one of a few options. Name it with `aria-label` or a `Field`. To switch panels, use `Tabs`. */
export const SegmentedControl = <Value extends string>({
  options,
  onValueChange,
  stack,
  size,
  className,
  ...props
}: SegmentedControlProps<Value>) => (
  <UiSegmentedControl<Value>
    {...props}
    onValueChange={(value) => value !== null && onValueChange?.(value)}
    className={cn(frame({ stack }), className)}
  >
    {options.map(({ value, label, disabled = false }) => (
      <SegmentedControlItem key={value} value={value} disabled={disabled} className={segment({ size })}>
        {label}
      </SegmentedControlItem>
    ))}
  </UiSegmentedControl>
);

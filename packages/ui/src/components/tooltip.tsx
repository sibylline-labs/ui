"use client";

import type { PartProps } from "@ui-sdk/react/primitive";
import {
  createTooltipController,
  Tooltip as UiTooltip,
  TooltipArrow as UiTooltipArrow,
  TooltipContent as UiTooltipContent,
  type TooltipContentProps as UiTooltipContentProps,
  type TooltipContentState,
  type TooltipController,
  type TooltipOpenChangeReason,
  type TooltipProps,
  TooltipShortcut as UiTooltipShortcut,
  TooltipTrigger,
  type TooltipTriggerProps,
} from "@ui-sdk/react/tooltip";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";

export { createTooltipController, TooltipTrigger };
export type { TooltipController, TooltipOpenChangeReason, TooltipProps, TooltipTriggerProps };

/** A short label or hint on hover and keyboard focus. Groups with nearby tooltips without a provider. */
export function Tooltip({ delay = 300, ...props }: TooltipProps) {
  return <UiTooltip delay={delay} {...props} />;
}

export type TooltipContentProps<Payload = unknown> = Styled<PartProps<"div", TooltipContentState<Payload>> & UiTooltipContentProps>;

/** The floating hint itself, shown on the night register for crisp contrast across every skin. */
export function TooltipContent<Payload = unknown>({
  side = "top",
  sideOffset = 8,
  collisionPadding = 12,
  className,
  ...props
}: TooltipContentProps<Payload>) {
  return (
    <UiTooltipContent
      side={side}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cn(
        "reg-night z-50 m-0 inline-flex w-fit max-w-[min(18rem,calc(100vw-1.5rem))] items-center gap-2 overflow-visible rounded-sm border border-control-line bg-ground px-2.5 py-1.5 font-sans text-micro font-medium text-ink shadow-lift origin-(--transform-origin)",
        "transition-[opacity,scale] duration-(--time-press) ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-instant:transition-none",
        className,
      )}
    />
  );
}

export type TooltipArrowProps = Styled<ComponentProps<typeof UiTooltipArrow>>;

/** Points at the trigger from whichever side the tooltip landed on. */
export const TooltipArrow = ({ className, ...props }: TooltipArrowProps) => (
  <UiTooltipArrow
    {...props}
    className={cn(
      "pointer-events-none size-2 rotate-45 border border-control-line bg-ground",
      "data-[side=top]:-bottom-1 data-[side=top]:border-t-0 data-[side=top]:border-l-0",
      "data-[side=bottom]:-top-1 data-[side=bottom]:border-r-0 data-[side=bottom]:border-b-0",
      "data-[side=left]:-right-1 data-[side=left]:border-b-0 data-[side=left]:border-l-0",
      "data-[side=right]:-left-1 data-[side=right]:border-t-0 data-[side=right]:border-r-0",
      className,
    )}
  />
);

export type TooltipShortcutProps = Styled<ComponentProps<typeof UiTooltipShortcut>>;

/** Shows the trigger's keyboard shortcut inside `TooltipContent`, hidden from screen readers. */
export const TooltipShortcut = ({ className, ...props }: TooltipShortcutProps) => (
  <UiTooltipShortcut
    {...props}
    className={cn("rounded-xs border border-hairline-strong px-1 font-mono text-note text-ink-2 pointer-coarse:hidden", className)}
  />
);

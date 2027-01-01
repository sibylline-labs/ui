"use client";

import {
  createPopoverController,
  Popover as UiPopover,
  PopoverArrow as UiPopoverArrow,
  PopoverClose,
  PopoverContent as UiPopoverContent,
  type PopoverContentProps as UiPopoverContentProps,
  type PopoverContentState,
  type PopoverController,
  type PopoverDismissReason,
  type PopoverFinalFocus,
  type PopoverInitialFocus,
  type PopoverOpenChangeReason,
  type PopoverProps,
  PopoverShortcut as UiPopoverShortcut,
  PopoverTitle as UiPopoverTitle,
  PopoverTrigger,
  type PopoverTriggerProps,
  PopoverDescription as UiPopoverDescription,
} from "@ui-sdk/react/popover";
import type { PartProps } from "@ui-sdk/react/primitive";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";

export { createPopoverController, PopoverClose, PopoverTrigger };
export type {
  PopoverController,
  PopoverDismissReason,
  PopoverFinalFocus,
  PopoverInitialFocus,
  PopoverOpenChangeReason,
  PopoverProps,
  PopoverTriggerProps,
};

/** Rich interactive content in a floating panel anchored to its trigger or a custom target. Non-modal by default. */
export function Popover(props: PopoverProps) {
  return <UiPopover {...props} />;
}

export type PopoverContentProps<Payload = unknown> = Styled<PartProps<"div", PopoverContentState<Payload>> & UiPopoverContentProps>;

/** The floating panel itself, positioned in the top layer against its trigger or `anchor`. */
export function PopoverContent<Payload = unknown>({
  sideOffset = 8,
  collisionPadding = 12,
  className,
  ...props
}: PopoverContentProps<Payload>) {
  return (
    <UiPopoverContent
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      {...props}
      className={cn(
        "z-50 m-0 grid max-h-[min(28rem,var(--available-height))] w-72 max-w-[calc(100vw-1.5rem)] content-start gap-3 overflow-y-auto overscroll-contain rounded-md border border-control-line bg-raised p-4 font-sans text-row text-ink shadow-lift outline-none origin-(--transform-origin)",
        "has-data-[slot=popover-arrow]:overflow-visible",
        "transition-[opacity,scale] duration-(--time-press) ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
        "data-[presentation=sheet]:max-h-[min(85dvh,var(--available-height,100dvh),calc(100dvh-env(keyboard-inset-height,0px)))] data-[presentation=sheet]:w-full data-[presentation=sheet]:max-w-none data-[presentation=sheet]:rounded-t-sheet data-[presentation=sheet]:border-x-0 data-[presentation=sheet]:border-b-0 data-[presentation=sheet]:p-5 data-[presentation=sheet]:transition-none",
        className,
      )}
    />
  );
}

export type PopoverHeaderProps = Styled<ComponentProps<"div">>;

/** Groups a popover's title and description. */
export const PopoverHeader = ({ className, ...props }: PopoverHeaderProps) => (
  <div data-slot="popover-header" {...props} className={cn("grid gap-1", className)} />
);

export type PopoverTitleProps = Styled<ComponentProps<typeof UiPopoverTitle>>;

/** Names the popover for sighted readers and assistive technologies. */
export const PopoverTitle = ({ className, ...props }: PopoverTitleProps) => (
  <UiPopoverTitle {...props} className={cn("type-ui font-semibold text-ink", className)} />
);

export type PopoverDescriptionProps = Styled<ComponentProps<typeof UiPopoverDescription>>;

/** Adds supporting context beneath `PopoverTitle`. */
export const PopoverDescription = ({ className, ...props }: PopoverDescriptionProps) => (
  <UiPopoverDescription {...props} className={cn("type-ui font-normal text-ink-2", className)} />
);

export type PopoverArrowProps = Styled<ComponentProps<typeof UiPopoverArrow>>;

/** Points at the trigger from whichever side the popover landed on. */
export const PopoverArrow = ({ className, ...props }: PopoverArrowProps) => (
  <UiPopoverArrow
    {...props}
    className={cn(
      "pointer-events-none size-2 rotate-45 border border-control-line bg-raised",
      "data-[side=top]:-bottom-1 data-[side=top]:border-t-0 data-[side=top]:border-l-0",
      "data-[side=bottom]:-top-1 data-[side=bottom]:border-r-0 data-[side=bottom]:border-b-0",
      "data-[side=left]:-right-1 data-[side=left]:border-b-0 data-[side=left]:border-l-0",
      "data-[side=right]:-left-1 data-[side=right]:border-t-0 data-[side=right]:border-r-0",
      className,
    )}
  />
);

export type PopoverShortcutProps = Styled<ComponentProps<typeof UiPopoverShortcut>>;

/** Shows the trigger's keyboard shortcut, formatted for the platform. */
export const PopoverShortcut = ({ className, ...props }: PopoverShortcutProps) => (
  <UiPopoverShortcut
    {...props}
    className={cn("rounded-xs border border-hairline-strong px-1.5 font-mono text-note text-ink-2 pointer-coarse:hidden", className)}
  />
);

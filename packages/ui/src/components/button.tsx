"use client";

import { Button as UiButton } from "@ui-sdk/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";

/** The look alone, for a link that is drawn as a button. */
export const buttonVariants = cva(
  [
    "relative inline-flex max-w-full cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-sm border",
    "type-control text-center no-underline select-none [&_svg]:size-[1.125em] [&_svg]:shrink-0",
    "transition-[background-color,border-color,color,translate] duration-(--time-press) ease-out not-data-pending:active:translate-y-px",
    "not-data-pending:data-disabled:pointer-events-none not-data-pending:data-disabled:shadow-none",
    // Pending, from `pending` or a handler that returned a promise. The label keeps its strength and its place, and a rule runs under it.
    "data-pending:cursor-wait data-pending:after:absolute data-pending:after:inset-x-3 data-pending:after:bottom-1 data-pending:after:h-0.5 data-pending:after:bg-current motion-safe:data-pending:after:animate-pulse",
  ],
  {
    variants: {
      variant: {
        /** The action that matters. One to a view. */
        primary:
          "border-transparent bg-action text-action-ink shadow-action not-data-pending:hover:bg-action-hover not-data-pending:hover:text-action-ink-hover not-data-pending:data-disabled:bg-action-off not-data-pending:data-disabled:text-ink-3",
        secondary:
          "border-action-line bg-action-2 text-ink shadow-action-2 not-data-pending:hover:border-ink not-data-pending:hover:bg-ink not-data-pending:hover:text-ground not-data-pending:data-disabled:border-hairline not-data-pending:data-disabled:bg-transparent not-data-pending:data-disabled:text-ink-3",
        ghost:
          "border-transparent text-ink-2 not-data-pending:hover:bg-sunken not-data-pending:hover:text-ink not-data-pending:data-disabled:text-ink-3",
        danger:
          "border-danger text-danger not-data-pending:hover:border-notice not-data-pending:hover:bg-notice not-data-pending:hover:text-notice-ink not-data-pending:data-disabled:border-hairline not-data-pending:data-disabled:text-ink-3",
      },
      size: {
        sm: "min-h-9 px-3 py-1.5 text-ui font-semibold",
        md: "min-h-11 px-5 py-2",
        lg: "min-h-13 px-7 py-3",
        /** Square, for a mark alone. Give it an `aria-label`. */
        icon: "size-11 shrink-0 p-0",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export type ButtonProps = Styled<ComponentProps<typeof UiButton>> &
  VariantProps<typeof buttonVariants> & {
    /**
     * Marks the button busy when something outside its `onClick` owns the work, such as a form submission.
     * Keeps focus, sets `aria-busy` and `data-pending`, and refuses presses or submits until cleared.
     */
    readonly pending?: boolean | undefined;
  };

/** Pending while `pending` is true or while a promise `onClick` returned runs; keeps focus and takes no second press or submit. */
export const Button = ({ variant, size, pending = false, disabled, focusableWhenDisabled, className, ...props }: ButtonProps) => (
  <UiButton
    {...props}
    disabled={Boolean(disabled) || pending}
    focusableWhenDisabled={Boolean(focusableWhenDisabled) || pending}
    {...(pending ? { "aria-busy": true, "data-pending": "" } : {})}
    className={cn(buttonVariants({ variant, size }), className)}
  />
);

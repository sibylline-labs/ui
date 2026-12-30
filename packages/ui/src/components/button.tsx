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
    "transition-[background-color,border-color,color,translate] duration-(--time-press) ease-out active:translate-y-px",
    "data-disabled:pointer-events-none data-disabled:shadow-none",
    // A press whose handler returned a promise. The label keeps its strength and its place, and a rule runs under it.
    "data-pending:cursor-wait data-pending:after:absolute data-pending:after:inset-x-3 data-pending:after:bottom-1 data-pending:after:h-0.5 data-pending:after:bg-current motion-safe:data-pending:after:animate-pulse",
  ],
  {
    variants: {
      variant: {
        /** The action that matters. One to a view. */
        primary:
          "border-transparent bg-action text-action-ink shadow-action hover:bg-action-hover hover:text-action-ink-hover data-disabled:bg-action-off data-disabled:text-ink-3",
        secondary:
          "border-action-line bg-action-2 text-ink shadow-action-2 hover:border-ink hover:bg-ink hover:text-ground data-disabled:border-hairline data-disabled:bg-transparent data-disabled:text-ink-3",
        ghost: "border-transparent text-ink-2 hover:bg-sunken hover:text-ink data-disabled:text-ink-3",
        danger:
          "border-danger text-danger hover:border-notice hover:bg-notice hover:text-notice-ink data-disabled:border-hairline data-disabled:text-ink-3",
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

export type ButtonProps = Styled<ComponentProps<typeof UiButton>> & VariantProps<typeof buttonVariants>;

/** When `onClick` returns a promise the button is pending until it settles, and takes no second press. */
export const Button = ({ variant, size, className, ...props }: ButtonProps) => (
  <UiButton {...props} className={cn(buttonVariants({ variant, size }), className)} />
);

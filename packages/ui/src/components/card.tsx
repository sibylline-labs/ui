import { type PartProps, renderElement } from "@ui-sdk/react/primitive";
import { cva, type VariantProps } from "class-variance-authority";
import { cn, type Styled } from "../cn.ts";
import type { RegisterName } from "../tokens/skin.ts";

const card = cva("min-w-0 rounded-lg border border-hairline-strong p-5 sm:p-6", {
  variants: { tone: { panel: "bg-panel", sunken: "bg-sunken", raised: "bg-raised shadow-panel" } },
  defaultVariants: { tone: "panel" },
});

export interface CardProps extends Styled<PartProps<"div">>, VariantProps<typeof card> {
  /** Puts the card and everything in it on another register, such as `night` for a board. */
  readonly on?: RegisterName;
}

/** A sheet lying on the page. `render={<article />}` changes its element. */
export const Card = ({ on, tone, className, render, ...props }: CardProps) =>
  renderElement(
    "div",
    { ...props, className: cn(on ? [card({ tone: null }), `reg-${on}`] : card({ tone }), className) },
    render,
  );

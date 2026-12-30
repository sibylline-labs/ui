"use client";

import { CheckboxIndicator, Checkbox as UiCheckbox } from "@ui-sdk/react/checkbox";
import { FieldDescription, FieldLabel, Field as UiField } from "@ui-sdk/react/field";
import { Check, Minus } from "lucide-react";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";
import { DESCRIPTION } from "../control.ts";

export interface CheckboxProps extends Omit<Styled<ComponentProps<typeof UiCheckbox>>, "children"> {
  readonly label: string;
  readonly description?: string;
}

/** Something to agree to or include. For a setting that takes effect at once, use `Switch`. */
export const Checkbox = ({ label, description, className, ...props }: CheckboxProps) => (
  <UiField className={cn("flex items-start gap-3 py-2", className)}>
    <UiCheckbox
      {...props}
      className="group/check grid size-7 shrink-0 cursor-pointer place-items-center rounded-xs border-(length:--control-width) border-control-line bg-panel text-segment-ink transition-colors duration-(--time-press) hover:border-ink aria-invalid:border-danger data-checked:border-segment data-checked:bg-segment data-checked:hover:border-segment data-disabled:cursor-not-allowed data-disabled:border-hairline-strong data-disabled:hover:border-hairline-strong data-indeterminate:border-segment data-indeterminate:bg-segment data-indeterminate:hover:border-segment"
    >
      <CheckboxIndicator>
        <Check aria-hidden="true" className="size-4.5 stroke-3 group-data-indeterminate/check:hidden" />
        <Minus aria-hidden="true" className="hidden size-4.5 stroke-3 group-data-indeterminate/check:block" />
      </CheckboxIndicator>
    </UiCheckbox>
    <div className="grid gap-0.5 pt-0.5">
      <FieldLabel className="cursor-pointer font-sans text-row text-ink data-disabled:cursor-not-allowed data-disabled:text-ink-3">{label}</FieldLabel>
      {description !== undefined && <FieldDescription className={DESCRIPTION}>{description}</FieldDescription>}
    </div>
  </UiField>
);

"use client";

import { FieldDescription, FieldLabel, Field as UiField } from "@ui-sdk/react/field";
import { SwitchThumb, Switch as UiSwitch } from "@ui-sdk/react/switch";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";
import { DESCRIPTION, LABEL } from "../control.ts";

export interface SwitchProps extends Omit<Styled<ComponentProps<typeof UiSwitch>>, "children"> {
  readonly label: string;
  readonly description?: string;
}

/** A setting that takes effect at once. Square, as a rocker on a panel is. */
export const Switch = ({ label, description, className, ...props }: SwitchProps) => (
  <UiField className={cn("flex min-h-11 items-center justify-between gap-4 py-2", className)}>
    <div className="grid gap-0.5">
      <FieldLabel className={cn(LABEL, "cursor-pointer data-disabled:cursor-not-allowed data-disabled:text-ink-3")}>{label}</FieldLabel>
      {description !== undefined && <FieldDescription className={DESCRIPTION}>{description}</FieldDescription>}
    </div>
    <UiSwitch
      {...props}
      className="group/switch relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-sm border border-control-line bg-sunken p-[3px] transition-colors duration-(--time-press) hover:border-ink data-checked:border-segment data-checked:bg-segment data-checked:hover:border-segment data-disabled:cursor-not-allowed data-disabled:border-hairline-strong data-disabled:hover:border-hairline-strong"
    >
      <SwitchThumb className="block size-5 rounded-xs bg-ink-2 transition-[translate,background-color] duration-(--time-press) ease-out group-data-checked/switch:translate-x-5 group-data-checked/switch:bg-segment-ink group-data-disabled/switch:bg-ink-3" />
    </UiSwitch>
  </UiField>
);

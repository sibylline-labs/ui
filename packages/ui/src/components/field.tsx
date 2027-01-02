"use client";

import { FieldDescription, FieldError, FieldLabel, Field as UiField } from "@ui-sdk/react/field";
import { type ComponentProps, createContext, type ReactNode } from "react";
import { cn, type Styled } from "../cn.ts";
import { DESCRIPTION, ERROR, LABEL } from "../control.ts";

export interface FieldProps extends Omit<Styled<ComponentProps<typeof UiField>>, "children" | "invalid"> {
  readonly label: string;
  /** What to know before filling it in, so it is read before the control. */
  readonly description?: string;
  /** What is wrong, from your own check or your server. The browser's own message shows without it. */
  readonly error?: string | undefined;
  /** One control: `Input`, `Textarea`, `Select`, `Combobox`, `SegmentedControl` or `RadioGroup`. */
  readonly children: ReactNode;
}

/** The label of the `Field` around a control, for a control that has to say it again, as the picker of a `Combobox` does. */
export const FieldTitle = createContext<string | undefined>(undefined);

/** Names a control, describes it, and says what is wrong with it. Set fields side by side in a `FieldRow`. */
export const Field = ({ label, description, error, className, children, ...props }: FieldProps) => (
  <UiField {...props} {...(error ? { invalid: true } : {})} className={cn("grid min-w-0 grid-cols-1 content-start", className)}>
    <FieldLabel className={cn(LABEL, "row-start-1")}>{label}</FieldLabel>
    {description !== undefined && <FieldDescription className={cn(DESCRIPTION, "row-start-2 my-1")}>{description}</FieldDescription>}
    {/* Row 2's bottom margin and row 3's top margin clear the outward focus ring while keeping FieldRow subgrid tracks level. */}
    <div className="row-start-3 mt-2 flex min-w-0 flex-col gap-1.5">
      <FieldTitle.Provider value={label}>{children}</FieldTitle.Provider>
    </div>
    <FieldError className={cn(ERROR, "row-start-4 mt-2")}>{(state) => error || state.message}</FieldError>
  </UiField>
);

/**
 * Fields side by side on shared lines: every label on one, every description on the next, then every control, then
 * every error. Name the columns, as in `sm:grid-cols-2`. Each child is a `Field` or a `FieldAction`.
 */
export const FieldRow = ({ className, ...props }: Styled<ComponentProps<"div">>) => (
  <div {...props} className={cn("-mb-5 grid gap-x-4 *:row-span-4 *:grid *:grid-rows-subgrid *:pb-5", className)} />
);

/** What stands beside the controls of a `FieldRow` and has no label of its own: a button, or a box to tick. */
export const FieldAction = ({ className, ...props }: Styled<ComponentProps<"div">>) => (
  <div className="min-w-0 grid-cols-1">
    <div {...props} className={cn("row-start-3 mt-2 flex min-w-0 items-center gap-2", className)} />
  </div>
);

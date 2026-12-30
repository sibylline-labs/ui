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
  /** One control: `Input`, `Textarea`, `Select`, `Combobox` or `SegmentedControl`. */
  readonly children: ReactNode;
}

/** The label of the `Field` around a control, for a control that has to say it again, as the picker of a `Combobox` does. */
export const FieldTitle = createContext<string | undefined>(undefined);

/** Names a control, describes it, and says what is wrong with it. Fields side by side keep their controls level. */
export const Field = ({ label, description, error, className, children, ...props }: FieldProps) => (
  <UiField {...props} {...(error ? { invalid: true } : {})} className={cn("flex min-w-0 flex-col justify-end gap-1.5", className)}>
    <FieldLabel className={LABEL}>{label}</FieldLabel>
    {description !== undefined && <FieldDescription className={DESCRIPTION}>{description}</FieldDescription>}
    <FieldTitle.Provider value={label}>{children}</FieldTitle.Provider>
    <FieldError className={ERROR}>{(state) => error || state.message}</FieldError>
  </UiField>
);

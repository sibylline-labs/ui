"use client";

import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import type { ComponentProps } from "react";
import { cn, type Styled } from "../cn.ts";
import { CONTROL } from "../control.ts";

export type TextareaProps = Styled<ComponentProps<typeof UiTextarea>>;

/** Several lines of text. Put it in a `Field`, or give it an `aria-label`. */
export const Textarea = ({ className, ...props }: TextareaProps) => (
  <UiTextarea {...props} className={cn(CONTROL, "block min-h-28 resize-y py-2.5", className)} />
);

"use client";

import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  type SelectProps as UiSelectProps,
  SelectTrigger,
  SelectValue,
  Select as UiSelect,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../cn.ts";
import { CONTROL, OPTION, OPTION_HINT, type Option, POPUP } from "../control.ts";

export interface SelectProps<Value extends string>
  extends Pick<UiSelectProps, "name" | "form" | "required" | "disabled" | "placeholder" | "autoComplete"> {
  readonly options: readonly Option<Value>[];
  readonly value?: Value | null;
  readonly defaultValue?: Value | null;
  readonly onValueChange?: (value: Value) => void;
  /** Its name, where no `Field` gives it one. */
  readonly "aria-label"?: string;
  readonly className?: string;
}

/** One of a list that fits on a screen. For a list to search, use `Combobox`. */
export function Select<Value extends string>({
  options,
  onValueChange,
  "aria-label": label,
  className,
  placeholder = "Choose one",
  ...props
}: SelectProps<Value>) {
  const change = (next: string | null): void => {
    const option = options.find(({ value }) => value === next);
    if (option) onValueChange?.(option.value);
  };
  return (
    <UiSelect
      {...props}
      placeholder={placeholder}
      items={options.map(({ value, label: text, disabled = false }) => ({ value, label: text, disabled }))}
      onValueChange={change}
    >
      <SelectTrigger
        {...(label === undefined ? {} : { "aria-label": label })}
        className={cn(CONTROL, "flex h-11 cursor-pointer items-center justify-between gap-2 text-left data-placeholder:text-ink-3", className)}
      >
        <span className="truncate">
          <SelectValue />
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
      </SelectTrigger>
      <SelectContent sideOffset={4} className={POPUP}>
        {options.map(({ value, label: text, hint, disabled = false }) => (
          <SelectItem key={value} value={value} label={text} disabled={disabled} className={OPTION}>
            <span>{text}</span>
            <span className="flex shrink-0 items-center gap-2">
              {hint !== undefined && <span className={OPTION_HINT}>{hint}</span>}
              <SelectItemIndicator>
                <Check aria-hidden="true" className="size-4" />
              </SelectItemIndicator>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  );
}

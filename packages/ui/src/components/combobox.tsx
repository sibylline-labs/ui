"use client";

import {
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  type ComboboxProps as UiComboboxProps,
  ComboboxTrigger,
  Combobox as UiCombobox,
} from "@ui-sdk/react/combobox";
import { Check, ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "../cn.ts";
import { CONTROL, OPTION, OPTION_HINT, POPUP } from "../control.ts";
import { matchOptions, optionText, type SearchOption } from "../match.ts";

export interface ComboboxProps<Value extends string> extends Pick<UiComboboxProps, "name" | "form" | "required" | "disabled"> {
  readonly options: readonly SearchOption<Value>[];
  readonly value?: Value | null;
  readonly defaultValue?: Value | null;
  readonly onValueChange?: (value: Value) => void;
  /** Its name, where no `Field` gives it one. */
  readonly "aria-label"?: string;
  readonly placeholder?: string;
  readonly emptyLabel?: string;
  readonly toggleLabel?: string;
  /** The most options drawn at once, so that a list of thousands opens at once. */
  readonly limit?: number;
  readonly moreLabel?: (shown: number, found: number) => string;
  readonly className?: string;
}

/**
 * One of a list too long to read: type a name or a code, or open it and look. On a small touch screen the list is a sheet
 * with the field at its head, clear of the keyboard.
 */
export function Combobox<Value extends string>({
  options,
  onValueChange,
  "aria-label": label,
  placeholder,
  emptyLabel = "Nothing matches",
  toggleLabel = "Show options",
  limit = 50,
  moreLabel = (shown, found) => `The first ${shown} of ${found}. Type to narrow them.`,
  className,
  ...props
}: ComboboxProps<Value>) {
  const [query, setQuery] = useState("");
  const byValue = useMemo(() => new Map<string, SearchOption<Value>>(options.map((option) => [option.value, option])), [options]);
  const found = useMemo(() => matchOptions(options, query), [options, query]);
  const shown = found.slice(0, limit);
  return (
    <UiCombobox
      {...props}
      presentation="auto"
      filter={false}
      autoHighlight
      onQueryChange={setQuery}
      itemToLabel={(value: string) => {
        const option = byValue.get(value);
        return option ? optionText(option) : value;
      }}
      onValueChange={(value: string | null) => {
        const option = value === null ? undefined : byValue.get(value);
        if (option) onValueChange?.(option.value);
      }}
    >
      <div className={cn("relative min-w-0", className)}>
        <ComboboxInput
          {...(label === undefined ? {} : { "aria-label": label })}
          {...(placeholder === undefined ? {} : { placeholder })}
          spellCheck={false}
          autoCapitalize="off"
          onFocus={(event) => event.currentTarget.select()}
          className={cn(CONTROL, "h-11 truncate pr-11")}
        />
        <ComboboxTrigger
          aria-label={toggleLabel}
          className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-sm text-ink-2 hover:text-ink data-disabled:cursor-not-allowed data-disabled:text-ink-3"
        >
          <ChevronsUpDown aria-hidden="true" className="size-4" />
        </ComboboxTrigger>
      </div>
      <ComboboxContent sideOffset={4} className={cn(POPUP, "flex flex-col overflow-hidden")}>
        <ComboboxEmpty className="px-3 text-row text-ink-2 not-empty:py-3">{emptyLabel}</ComboboxEmpty>
        {/* The list scrolls and not the sheet around it, so the field stays at its head. */}
        <ComboboxList className="min-h-0 overflow-y-auto overscroll-contain in-data-[presentation=sheet]:mt-2">
          {shown.map((option) => (
            <ComboboxItem
              key={option.value}
              value={option.value}
              label={optionText(option)}
              disabled={option.disabled ?? false}
              className={OPTION}
            >
              <span>{option.label}</span>
              <span className="flex shrink-0 items-center gap-2">
                {option.hint !== undefined && <span className={OPTION_HINT}>{option.hint}</span>}
                <ComboboxItemIndicator>
                  <Check aria-hidden="true" className="size-4" />
                </ComboboxItemIndicator>
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
        {found.length > shown.length && (
          <p className="border-t border-hairline px-3 py-2 text-micro text-ink-2">{moreLabel(shown.length, found.length)}</p>
        )}
      </ComboboxContent>
    </UiCombobox>
  );
}

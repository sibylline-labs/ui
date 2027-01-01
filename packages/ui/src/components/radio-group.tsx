"use client";

import {
  createRadioGroupController,
  type RadioGroupChangeOptions,
  type RadioGroupController,
  type RadioGroupValueChangeReason,
  RadioIndicator,
  Radio as UiRadio,
  RadioGroup as UiRadioGroup,
} from "@ui-sdk/react/radio";
import { type ComponentProps, type ReactNode, useId } from "react";
import { cn, type Styled } from "../cn.ts";
import type { Option } from "../control.ts";

export { createRadioGroupController };
export type { RadioGroupChangeOptions, RadioGroupController, RadioGroupValueChangeReason };

export interface RadioOption<Value extends string = string> extends Option<Value> {
  /** Supporting line below the label, for choices that need more than a name. */
  readonly description?: string | undefined;
}

export interface RadioGroupItemProps extends Omit<Styled<ComponentProps<typeof UiRadio>>, "children"> {
  /** Primary label. Leave out when composing custom row `children`. */
  readonly label?: string | undefined;
  /** Supporting line below `label`. */
  readonly description?: string | undefined;
  /** A price, code or detail aligned at the end of the row. */
  readonly hint?: string | undefined;
  /** Custom row content when a choice needs layout beyond `label`, `description` and `hint`. */
  readonly children?: ReactNode;
}

/** One full-row choice inside a `RadioGroup`. The whole row takes the press. */
export function RadioGroupItem({ label, description, hint, className, children, ...props }: RadioGroupItemProps) {
  const id = useId();
  const structured = label !== undefined;
  const labelId = structured ? `${id}-label` : undefined;
  const descId = structured && description !== undefined ? `${id}-desc` : undefined;
  const hintId = structured && hint !== undefined ? `${id}-hint` : undefined;
  const labelledBy = props["aria-labelledby"] ?? (props["aria-label"] === undefined ? labelId : undefined);
  const describedBy = [props["aria-describedby"], descId, hintId].filter(Boolean).join(" ") || undefined;

  return (
    <UiRadio
      {...props}
      {...(labelledBy !== undefined ? { "aria-labelledby": labelledBy } : {})}
      {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
      className={cn(
        "group/radio relative flex min-h-11 w-full cursor-pointer items-start gap-3 rounded-xs px-2 py-3 text-left font-sans text-row text-ink transition-colors duration-(--time-press) ease-out hover:bg-sunken focus-visible:z-10 data-disabled:cursor-not-allowed data-disabled:hover:bg-transparent",
        className,
      )}
    >
      <span aria-hidden="true" className="grid h-lh w-5 shrink-0 place-items-center">
        <span className="grid size-5 place-items-center rounded-[50%] border-(length:--control-width) border-control-line bg-panel transition-colors duration-(--time-press) ease-out group-hover/radio:border-ink group-data-checked/radio:border-segment group-aria-invalid/radiogroup:border-danger group-data-invalid/radiogroup:border-danger group-data-disabled/radio:border-hairline-strong group-data-disabled/radio:group-hover/radio:border-hairline-strong">
          <RadioIndicator className="block size-2.5 rounded-[50%] bg-segment transition-[opacity,scale] duration-(--time-press) ease-out data-ending-style:scale-50 data-ending-style:opacity-0 data-starting-style:scale-50 data-starting-style:opacity-0 group-data-disabled/radio:bg-ink-3" />
        </span>
      </span>
      {structured ? (
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex items-baseline justify-between gap-3">
            <span id={labelId} className="min-w-0 font-medium text-ink group-data-disabled/radio:text-ink-3">
              {label}
            </span>
            {hint !== undefined && (
              <span id={hintId} className="shrink-0 font-mono text-note whitespace-nowrap text-ink-3">
                {hint}
              </span>
            )}
          </span>
          {description !== undefined && (
            <span id={descId} className="font-sans text-ui font-normal text-ink-2 group-data-disabled/radio:text-ink-3">
              {description}
            </span>
          )}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-baseline gap-3 text-ink group-data-disabled/radio:text-ink-3">{children}</span>
      )}
    </UiRadio>
  );
}

export type RadioGroupProps<Value extends string = string> = Omit<Styled<ComponentProps<typeof UiRadioGroup<Value>>>, "onValueChange"> & {
  /** Choices as data. Leave out to compose `RadioGroupItem` children directly. */
  readonly options?: readonly RadioOption<Value>[] | undefined;
  readonly onValueChange?: ((value: Value) => void) | undefined;
};

/**
 * Picks one of a list of long-row choices. Name it with `aria-label` or a `Field`.
 * For a few short labels in one line, use `SegmentedControl`.
 */
export function RadioGroup<Value extends string = string>({ options, onValueChange, className, children, ...props }: RadioGroupProps<Value>) {
  return (
    <UiRadioGroup<Value>
      {...props}
      onValueChange={(value) => {
        if (value !== null) onValueChange?.(value);
      }}
      className={cn(
        "group/radiogroup relative grid min-w-0 divide-y divide-hairline border-y border-hairline aria-invalid:border-danger data-invalid:border-danger",
        className,
      )}
    >
      {options
        ? options.map(({ value, label, description, hint, disabled = false }) => (
            <RadioGroupItem key={value} value={value} label={label} description={description} hint={hint} disabled={disabled} />
          ))
        : children}
    </UiRadioGroup>
  );
}

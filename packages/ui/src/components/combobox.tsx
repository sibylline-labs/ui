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
  ComboboxValue,
  createComboboxController,
  Combobox as UiCombobox,
} from "@ui-sdk/react/combobox";
import { useFieldControl } from "@ui-sdk/react/field";
import { Check, ChevronsUpDown, CircleX, X } from "lucide-react";
import { useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "../cn.ts";
import { CONTROL, OPTION, OPTION_HINT, POPUP } from "../control.ts";
import { matchOptions, optionText, type SearchOption } from "../match.ts";
import { Button } from "./button.tsx";
import { FieldTitle } from "./field.tsx";

/** A small touch screen, where a keyboard takes half the page and a list under the field has no room. */
const SMALL_TOUCH = "(max-width: 640px) and (pointer: coarse)";

const watchSmallTouch = (changed: () => void) => {
  const query = matchMedia(SMALL_TOUCH);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
const useSmallTouch = (): boolean =>
  useSyncExternalStore(
    watchSmallTouch,
    () => matchMedia(SMALL_TOUCH).matches,
    () => false,
  );

/** The corner of what can be seen, which iOS pans down the page when its keyboard opens. The picker hangs from it. */
const SEEN_CORNER = { getBoundingClientRect: () => new DOMRect(0, window.visualViewport?.offsetTop ?? 0, 0, 0) };

/**
 * All of the screen above the keyboard. `--available-height` follows the visual viewport, so it holds where the keyboard
 * covers the page and where it resizes it. The inset is for a page that asked for the keyboard to lie over it.
 */
const PICKER =
  "z-50 m-0 h-[min(100dvh,var(--available-height,100dvh),calc(100dvh-env(keyboard-inset-height,0px)))] w-screen max-w-none overflow-hidden border-0 bg-raised p-0 font-sans text-ink";

export interface ComboboxProps<Value extends string> extends Pick<UiComboboxProps, "name" | "form" | "required" | "disabled"> {
  readonly options: readonly SearchOption<Value>[];
  readonly value?: Value | null;
  readonly defaultValue?: Value | null;
  readonly onValueChange?: (value: Value) => void;
  /** Its name, where no `Field` gives it one. */
  readonly "aria-label"?: string;
  readonly placeholder?: string;
  /** The heading of the full-screen picker on a phone. Without it, the `aria-label`, or the label of the `Field` around it. */
  readonly title?: string;
  readonly closeLabel?: string;
  readonly clearLabel?: string;
  readonly emptyLabel?: string;
  readonly toggleLabel?: string;
  /** The most options drawn at once, so that a list of thousands opens at once. */
  readonly limit?: number;
  readonly moreLabel?: (shown: number, found: number) => string;
  readonly className?: string;
}

/**
 * One of a list too long to read: type a name or a code, or open it and look. On a small touch screen the field opens a
 * picker that fills the screen above the keyboard, and stays where it is on the page.
 */
export function Combobox<Value extends string>({
  options,
  onValueChange,
  "aria-label": label,
  placeholder,
  title,
  closeLabel = "Close",
  clearLabel = "Clear",
  emptyLabel = "Nothing matches",
  toggleLabel = "Show options",
  limit = 50,
  moreLabel = (shown, found) => `The first ${shown} of ${found}. Type to narrow them.`,
  className,
  ...props
}: ComboboxProps<Value>) {
  const [query, setQuery] = useState("");
  const [controller] = useState(() => createComboboxController<string>());
  const smallTouch = useSmallTouch();
  // Fixed while it is open, so that turning the phone does not take the picker away.
  const [opened, setOpened] = useState<"picker" | "list" | null>(null);
  const picker = opened === null ? smallTouch : opened === "picker";
  const field = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const fieldTitle = useContext(FieldTitle);
  const joined = useFieldControl();
  const heading = title ?? label ?? fieldTitle ?? placeholder ?? toggleLabel;

  // In the same task as the tap, because iOS opens the keyboard for nothing later.
  useLayoutEffect(() => {
    if (opened === "picker") search.current?.focus({ preventScroll: true });
  }, [opened]);

  const byValue = useMemo(() => new Map<string, SearchOption<Value>>(options.map((option) => [option.value, option])), [options]);
  const found = useMemo(() => matchOptions(options, query), [options, query]);
  const shown = found.slice(0, limit);

  const results = (
    <>
      <ComboboxEmpty className="px-3 text-row text-ink-2 not-empty:py-3">{emptyLabel}</ComboboxEmpty>
      {/* The list scrolls and not what is around it, so the search stays at its head. */}
      <ComboboxList className={cn("min-h-0 overflow-y-auto overscroll-contain", picker && "flex-1 p-1")}>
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
        <p className={cn("border-t border-hairline px-3 py-2 text-micro text-ink-2", picker && "px-4")}>{moreLabel(shown.length, found.length)}</p>
      )}
    </>
  );

  return (
    <UiCombobox
      {...props}
      controller={controller}
      presentation="popover"
      modal={picker}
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
      onOpenChange={(open, details) => {
        // Putting the keyboard away takes the focus from the search, and must leave the picker open to scroll.
        if (!open && picker && details.reason === "focus-out") details.cancel();
        else if (open) setOpened(smallTouch ? "picker" : "list");
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        setOpened(null);
        // Back to the field, unless the page has already moved the focus somewhere of its own.
        const { activeElement: at } = document;
        if (picker && (at === null || at === document.body || panel.current?.contains(at))) field.current?.focus({ preventScroll: true });
      }}
    >
      {picker ? (
        <ComboboxTrigger
          ref={field}
          aria-haspopup="dialog"
          // A field that began with the input would not find the button that takes its place.
          render={(button) => <button {...(joined ? joined.props(button) : button)} />}
          className={cn(CONTROL, "flex h-11 cursor-pointer items-center justify-between gap-2 text-left", className)}
        >
          {label !== undefined && <span className="sr-only">{label}</span>}
          <span className="truncate">
            <ComboboxValue>{(state) => state.label || <span className="text-ink-3">{placeholder}</span>}</ComboboxValue>
          </span>
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
        </ComboboxTrigger>
      ) : (
        <div className={cn("relative h-11 min-w-0", className)}>
          <ComboboxInput
            {...(label === undefined ? {} : { "aria-label": label })}
            {...(placeholder === undefined ? {} : { placeholder })}
            spellCheck={false}
            autoComplete="off"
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
      )}
      {picker ? (
        <ComboboxContent anchor={SEEN_CORNER} sideOffset={0} collisionPadding={0} className={PICKER}>
          <div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={heading}
            className="flex h-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
          >
            <div className="flex shrink-0 items-center justify-between gap-4 pt-1 pr-1 pl-4">
              <h2 className="type-h3 truncate">{heading}</h2>
              <Button variant="ghost" size="icon" aria-label={closeLabel} onClick={() => controller.close()}>
                <X aria-hidden="true" />
              </Button>
            </div>
            <div className="shrink-0 border-b border-hairline-strong px-4 pt-1 pb-3">
              <div className="relative h-11">
                <ComboboxInput
                  ref={search}
                  aria-label={heading}
                  // Never empty, because Clear hides while the placeholder shows.
                  placeholder={placeholder ?? " "}
                  // A search has no saved password, card or address for a browser to offer. The part sets `type` itself, so it is set here.
                  render={(input) => <input {...input} type="search" />}
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onFocus={(event) => event.currentTarget.select()}
                  className={cn(CONTROL, "peer h-11 appearance-none truncate pr-11 [&::-webkit-search-cancel-button]:hidden")}
                />
                {/* The value stays until another is chosen. This empties the text alone. */}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={clearLabel}
                  className="absolute inset-y-0 right-0 peer-placeholder-shown:hidden"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    controller.setQuery("");
                    search.current?.focus({ preventScroll: true });
                  }}
                >
                  <CircleX aria-hidden="true" />
                </Button>
              </div>
            </div>
            {results}
          </div>
        </ComboboxContent>
      ) : (
        <ComboboxContent sideOffset={4} className={cn(POPUP, "flex flex-col overflow-hidden")}>
          {results}
        </ComboboxContent>
      )}
    </UiCombobox>
  );
}

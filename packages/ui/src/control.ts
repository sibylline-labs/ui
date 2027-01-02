/** The one look of a field, shared by `Input`, `Textarea`, `Select` and `Combobox`. */

/** 17px text on a phone, because iOS zooms the page into a field that is smaller than 16px. */
export const CONTROL =
  "w-full min-w-0 rounded-sm border-(length:--control-width) border-control-line bg-panel px-3 font-sans text-body text-ink transition-colors duration-(--time-press) ease-out placeholder:text-ink-3 placeholder:opacity-100 hover:border-ink aria-invalid:border-danger aria-invalid:hover:border-danger aria-invalid:caret-danger aria-invalid:focus:inset-ring-1 aria-invalid:focus:inset-ring-danger aria-invalid:focus-visible:outline-danger data-invalid:border-danger data-invalid:hover:border-danger data-invalid:caret-danger data-invalid:focus:inset-ring-1 data-invalid:focus:inset-ring-danger data-invalid:focus-visible:outline-danger data-disabled:cursor-not-allowed data-disabled:border-hairline-strong data-disabled:hover:border-hairline-strong data-disabled:bg-sunken data-disabled:text-ink-3 sm:text-row";

/** The list a field opens. Shown as a sheet it places itself, and is never taller than the room above the keyboard. */
export const POPUP =
  "z-50 m-0 overflow-y-auto overscroll-contain border border-control-line bg-raised p-1 font-sans text-ink shadow-lift data-[presentation=popover]:max-h-[min(22rem,var(--available-height))] data-[presentation=popover]:w-(--anchor-width) data-[presentation=popover]:rounded-md data-[presentation=popover]:transition-opacity data-[presentation=popover]:duration-(--time-press) data-[presentation=popover]:data-starting-style:opacity-0 data-[presentation=popover]:data-ending-style:opacity-0 data-[presentation=sheet]:max-h-[min(85dvh,var(--available-height,100dvh),calc(100dvh-env(keyboard-inset-height,0px)))] data-[presentation=sheet]:w-full data-[presentation=sheet]:rounded-t-sheet data-[presentation=sheet]:p-4";

export const OPTION =
  "group/option flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xs px-3 py-2 text-body text-ink data-disabled:cursor-not-allowed data-disabled:text-ink-3 data-highlighted:bg-segment data-highlighted:text-segment-ink sm:text-row";

/** What stands beside an option's label. */
export const OPTION_HINT = "font-mono text-note text-ink-3 group-data-highlighted/option:text-segment-ink";

export const LABEL = "font-sans text-ui font-semibold text-ink";
export const DESCRIPTION = "font-sans text-ui font-normal text-ink-2";
export const ERROR = "font-sans text-ui font-semibold text-danger";

export interface Option<Value extends string = string> {
  readonly value: Value;
  readonly label: string;
  /** A code or a detail, set beside the label. */
  readonly hint?: string;
  readonly disabled?: boolean;
}

/** A menu of actions or ticks, as wide as its longest line. */
export const MENU_POPUP =
  "z-50 m-0 grid max-h-[min(22rem,var(--available-height))] min-w-44 content-start overflow-y-auto overscroll-contain rounded-md border border-control-line bg-raised p-1 font-sans text-ink shadow-lift outline-none";

export const MENU_ITEM =
  "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xs px-2.5 text-ui text-ink outline-none select-none data-disabled:cursor-not-allowed data-disabled:text-ink-3 data-highlighted:bg-segment data-highlighted:text-segment-ink pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0";

"use client";

import { matchRanges, matchSegments } from "@ui-sdk/core/text-match";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandItemText,
  CommandList,
  CommandShortcut,
} from "@ui-sdk/react/command";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useShortcut, useShortcutHint } from "@ui-sdk/react/shortcuts";
import { ArrowLeft, ChevronRight, CornerDownLeft, Link, Pin, PinOff, RotateCcw, Search, Terminal, X } from "lucide-react";
import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "../cn.ts";
import {
  type CommandHandler,
  type GroupKind,
  type PaletteEntry,
  type PaletteSnapshot,
  pageEntries,
  pageTrail,
  palette,
  rankCommands,
} from "../command-store.ts";
import { OPTION, OPTION_HINT } from "../control.ts";
import { useSmallTouch } from "../small-touch.ts";
import { Badge } from "./badge.tsx";
import { Button, buttonVariants } from "./button.tsx";
import { toast } from "./toaster.tsx";

export { palette, useCommandContext, useCommands } from "../command-store.ts";
export type {
  CommandContext,
  CommandFocus,
  CommandHandler,
  CommandRun,
  Palette,
  PaletteCommand,
  PaletteItems,
  PaletteSnapshot,
  PaletteSubAction,
} from "../command-store.ts";

const LABELS = {
  title: "Command palette",
  placeholder: "Search for a command",
  close: "Close",
  back: "Back",
  empty: "No command matches",
  loading: "Loading",
  loadFailed: "This list did not load.",
  retry: "Try again",
  failed: "Failed. Try again",
  pending: "Working",
  focused: (title: string): string => `Focused: ${title}`,
  pinned: "Pinned",
  scope: "On this page",
  recent: "Recent",
  results: "Results",
  more: (shown: number, found: number): string => `The first ${shown} of ${found}. Type to narrow them.`,
  run: "Run",
  open: "Open",
  secondary: "Run the other way",
  actions: "Actions",
  searchActions: "Search actions",
  pin: "Pin",
  unpin: "Unpin",
  isPinned: "Pinned",
  isUnpinned: "Unpinned",
  copyCommand: "Copy command",
  copyLink: "Copy link",
  copied: "Copied",
  copyRefused: "Not copied. Select it here instead",
  reset: "Reset ranking for this command",
  resetAll: "Reset all command rankings",
  wasReset: "Ranking reset",
} as const satisfies Record<string, string | ((...given: never[]) => string)>;

export type CommandPaletteLabels = { readonly [Name in keyof typeof LABELS]: (typeof LABELS)[Name] extends string ? string : (typeof LABELS)[Name] };

export interface CommandPaletteProps {
  /** Where this browser keeps pins and ranking. Give each account its own. */
  readonly storageKey?: string;
  /** The most commands drawn at once, so that thousands of them open at once. */
  readonly limit?: number;
  /** Its words, for another language or a better name. */
  readonly labels?: Partial<CommandPaletteLabels>;
}

const usePalette = (): PaletteSnapshot => useSyncExternalStore(palette.subscribe, palette.getSnapshot, palette.getServerSnapshot);

const watchSeen = (changed: () => void) => {
  const { visualViewport: seen } = window;
  seen?.addEventListener("resize", changed);
  seen?.addEventListener("scroll", changed);
  return () => {
    seen?.removeEventListener("resize", changed);
    seen?.removeEventListener("scroll", changed);
  };
};
/** The top and height of what can be seen, which a phone's keyboard shortens and iOS also pans down the page. */
const useSeen = (): string =>
  useSyncExternalStore(
    watchSeen,
    () => `${window.visualViewport?.offsetTop ?? 0}px ${window.visualViewport?.height ?? innerHeight}px`,
    () => "0px 100dvh",
  );

const KEYS = "rounded-xs border border-hairline-strong px-1.5 font-mono text-note text-ink-2";
const PANEL = "z-50 m-0 flex flex-col overflow-hidden border-hairline-strong bg-raised p-0 font-sans text-ink shadow-lift";
/** In the middle of a page, at one height whatever it finds, so nothing jumps as you type. */
const WINDOW =
  "fixed inset-x-0 top-[min(14dvh,8rem)] mx-auto h-[min(30rem,72dvh)] w-[min(42rem,calc(100vw-2rem))] max-w-none rounded-sheet border transition-[opacity,translate] duration-(--time-press) ease-out data-ending-style:-translate-y-1 data-ending-style:opacity-0 data-starting-style:-translate-y-1 data-starting-style:opacity-0";
const SCREEN = "fixed inset-x-0 h-(--seen) max-h-[calc(100dvh-env(keyboard-inset-height,0px))] w-screen max-w-none border-0";
/** Always in focus while its list is open, so the caret says so and a ring would only box the text. */
const SEARCH =
  "min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-body text-ink shadow-none! outline-none placeholder:text-ink-3 placeholder:opacity-100";
const HEADING = "px-3 pt-3 pb-1 text-micro font-semibold text-ink-2";

/** A command's name, with what was typed marked in it. The part marks only for its own filters, and the ranking here is ours. */
function marked(text: string, query: string): ReactNode {
  let offset = 0;
  return matchSegments(text, matchRanges(text, query, "fuzzy")).map(({ text: piece, match }) => {
    const start = offset;
    offset += piece.length;
    return match ? (
      <mark key={`${start}:${piece}`} className="bg-transparent text-inherit underline decoration-2 underline-offset-4">
        {piece}
      </mark>
    ) : (
      piece
    );
  });
}

interface Action {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly shortcut?: string | undefined;
  /** Shown and not bound, because the search field answers it. */
  readonly keys?: string;
  readonly disabled?: boolean;
  readonly run: () => void | Promise<void>;
}

/** Keeps a shortcut of the highlighted command live while the Action Panel is shut. */
function ActionShortcut({ keys, run, layer }: { readonly keys: string; readonly run: Action["run"]; readonly layer: RefObject<Element | null> }) {
  useShortcut(keys, () => void run(), { layer });
  return null;
}

/** How a command that takes its time is getting on. */
const Outcome = ({ how, labels }: { readonly how: PaletteSnapshot["runs"][string] | undefined; readonly labels: CommandPaletteLabels }) =>
  how === "working" ? (
    <span className={cn(OPTION_HINT, "shrink-0")}>{labels.pending}…</span>
  ) : how === "failed" ? (
    <span className="shrink-0 text-note font-semibold text-danger group-data-highlighted/option:text-segment-ink">{labels.failed}</span>
  ) : null;

interface ActionPanelProps {
  readonly heading: string;
  readonly how: PaletteSnapshot["runs"][string] | undefined;
  readonly actions: readonly Action[];
  readonly labels: CommandPaletteLabels;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly search: RefObject<HTMLInputElement | null>;
}

/** Everything that can be done with the highlighted command. */
function ActionPanel({ heading, how, actions, labels, open, onOpenChange, search }: ActionPanelProps) {
  const hint = useShortcutHint("mod+k");
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        disabled={actions.length === 0}
        aria-keyshortcuts={hint.ariaKeyshortcuts}
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-sm:min-h-11")}
      >
        {labels.actions}
        <kbd aria-hidden="true" className={cn(KEYS, "pointer-coarse:hidden")}>
          {hint.text}
        </kbd>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        finalFocus={() => search.current}
        className={cn(PANEL, "max-h-[min(26rem,var(--available-height))] w-[min(22rem,calc(100vw-1rem))] rounded-md border")}
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-2">
          <PopoverTitle className="truncate text-ui font-semibold text-ink-2">{heading}</PopoverTitle>
          <Outcome how={how} labels={labels} />
        </div>
        <Command className="flex min-h-0 flex-1 flex-col">
          <CommandList className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
            {actions.map(({ id, label, icon, shortcut, keys, disabled = false, run }) => (
              <CommandItem key={id} value={id} label={label} disabled={disabled} {...(shortcut === undefined ? {} : { shortcut })} onSelect={run} className={OPTION}>
                <span className="flex min-w-0 items-center gap-3">
                  <CommandItemIcon className="grid size-4 shrink-0 place-items-center [&_svg]:size-4">{icon}</CommandItemIcon>
                  <CommandItemText>{label}</CommandItemText>
                </span>
                {(shortcut ?? keys) !== undefined && <CommandShortcut shortcut={shortcut ?? keys ?? ""} className={cn(OPTION_HINT, "shrink-0 pointer-coarse:hidden")} />}
              </CommandItem>
            ))}
          </CommandList>
          <CommandEmpty className="px-4 text-row text-ink-2 not-empty:py-3">{labels.empty}</CommandEmpty>
          <div className="flex items-center border-t border-hairline-strong px-4">
            <CommandInput aria-label={labels.searchActions} placeholder={labels.searchActions} className={cn(SEARCH, "h-11 sm:text-row")} />
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

interface BodyProps {
  readonly limit: number;
  readonly labels: CommandPaletteLabels;
  readonly phone: boolean;
  readonly search: RefObject<HTMLInputElement | null>;
  readonly layer: RefObject<HTMLDivElement | null>;
}

async function copyCommandText(text: string, labels: CommandPaletteLabels): Promise<void> {
  palette.close();
  try {
    await navigator.clipboard.writeText(text);
    toast.success(labels.copied, { description: text });
  } catch {
    toast.error(labels.copyRefused, { description: text });
  }
}

interface EntryActionsInput {
  readonly entry: PaletteEntry;
  readonly pinned: boolean;
  readonly hasUsage: boolean;
  readonly hasAnyUsage: boolean;
  readonly labels: CommandPaletteLabels;
  readonly onMain: () => void;
  readonly onRun: (handler: CommandHandler | undefined) => void | Promise<void>;
  readonly onRerank: (change: () => void, words: string) => () => void;
}

function buildEntryActions({ entry: { key, command }, pinned, hasUsage, hasAnyUsage, labels, onMain, onRun, onRerank }: EntryActionsInput): readonly Action[] {
  const { copyText = command.cliCommand, href } = command;
  return [
    { id: "run", label: command.items === undefined ? labels.run : labels.open, icon: <CornerDownLeft />, keys: "enter", run: onMain },
    ...(command.onSecondarySelect === undefined
      ? []
      : [{ id: "secondary", label: command.secondaryLabel ?? labels.secondary, icon: <CornerDownLeft />, keys: "shift+enter", run: () => onRun(command.onSecondarySelect) }]),
    ...(command.actions ?? []).map(({ id, label, icon, shortcut, onSelect }) => ({
      id: `own/${id}`,
      label,
      icon: icon ?? <ChevronRight />,
      shortcut,
      run: () => onRun(onSelect),
    })),
    { id: "pin", label: pinned ? labels.unpin : labels.pin, icon: pinned ? <PinOff /> : <Pin />, shortcut: "mod+shift+p", run: onRerank(() => palette.togglePin(key), pinned ? labels.isUnpinned : labels.isPinned) },
    ...(copyText === undefined ? [] : [{ id: "copy", label: labels.copyCommand, icon: <Terminal />, shortcut: "mod+shift+c", run: () => copyCommandText(copyText, labels) }]),
    ...(href === undefined ? [] : [{ id: "link", label: labels.copyLink, icon: <Link />, run: () => copyCommandText(new URL(href, location.href).href, labels) }]),
    { id: "reset", label: labels.reset, icon: <RotateCcw />, disabled: !hasUsage, run: onRerank(() => palette.resetRanking(key), labels.wasReset) },
    { id: "reset-all", label: labels.resetAll, icon: <RotateCcw />, disabled: !hasAnyUsage, run: onRerank(palette.resetAllRankings, labels.wasReset) },
  ];
}

interface FootProps {
  readonly focusTitle: string | undefined;
  readonly scope: string | undefined;
  readonly at: PaletteEntry | undefined;
  readonly enterText: string;
  readonly how: PaletteSnapshot["runs"][string] | undefined;
  readonly actions: readonly Action[];
  readonly labels: CommandPaletteLabels;
  readonly panel: boolean;
  readonly onPanelChange: (open: boolean) => void;
  readonly search: RefObject<HTMLInputElement | null>;
  readonly phone: boolean;
}

const PaletteFoot = ({ focusTitle, scope, at, enterText, how, actions, labels, panel, onPanelChange, search, phone }: FootProps) => (
  <div className={cn("flex min-h-12 shrink-0 items-center gap-3 border-t border-hairline-strong pr-2 pl-4", phone && "pb-[env(safe-area-inset-bottom)]")}>
    <div className="mr-auto flex min-w-0">
      {(focusTitle ?? scope) !== undefined && (
        <Badge>
          <span className="truncate">{focusTitle ?? scope}</span>
        </Badge>
      )}
    </div>
    {at !== undefined && (
      <p className="flex shrink-0 items-center gap-2 text-ui text-ink-2 pointer-coarse:hidden">
        {at.command.items === undefined ? labels.run : labels.open}
        <kbd className={KEYS}>{enterText}</kbd>
      </p>
    )}
    <ActionPanel heading={at?.command.label ?? ""} how={how} actions={actions} labels={labels} open={panel} onOpenChange={onPanelChange} search={search} />
  </div>
);

interface SearchHeadProps {
  readonly hasPage: boolean;
  readonly ariaLabel: string;
  readonly labels: CommandPaletteLabels;
  readonly phone: boolean;
  readonly search: RefObject<HTMLInputElement | null>;
  readonly onBack: { readonly onPointerDown: (event: { preventDefault: () => void }) => void; readonly onClick: () => void };
}

const PaletteSearchHead = ({ hasPage, ariaLabel, labels, phone, search, onBack }: SearchHeadProps) => (
  <div className={cn("flex shrink-0 items-center gap-2 border-b border-hairline-strong pr-2", phone && "pt-[env(safe-area-inset-top)]")}>
    {!hasPage ? (
      <Search aria-hidden="true" className="ml-4 size-4 shrink-0 text-ink-3" />
    ) : (
      <Button variant="ghost" size="icon" aria-label={labels.back} className="ml-1" {...onBack}>
        <ArrowLeft aria-hidden="true" />
      </Button>
    )}
    <CommandInput ref={search} aria-label={ariaLabel} placeholder={labels.placeholder} enterKeyHint="go" className={cn(SEARCH, "h-14")} />
    <DialogClose aria-label={labels.close} className={cn(buttonVariants({ variant: "ghost", size: "icon" }), !phone && "sr-only focus:not-sr-only")}>
      <X aria-hidden="true" />
    </DialogClose>
  </div>
);

function PaletteBody({ limit, labels, phone, search, layer }: BodyProps) {
  const snapshot = usePalette();
  const { query, pages, scope, focus, pinnedIds, usage, runs } = snapshot;
  const [panel, setPanel] = useState(false);
  const [said, setSaid] = useState("");
  const enter = useShortcutHint("enter");
  const trail = pageTrail(snapshot);
  const page = pages.at(-1);

  // In the same task as the tap, because iOS opens the keyboard for nothing later.
  useLayoutEffect(() => search.current?.focus({ preventScroll: true }), [search]);

  const ranked = useMemo(() => rankCommands({ ...snapshot, entries: pageEntries(snapshot) }), [snapshot]);
  let room = limit;
  const groups = ranked.flatMap((group) => {
    const entries = group.entries.slice(0, room);
    room -= entries.length;
    return entries.length === 0 ? [] : [{ ...group, entries }];
  });
  const found = ranked.reduce((sum, { entries }) => sum + entries.length, 0);
  const shown = groups.flatMap(({ entries }) => entries);

  // The best match, until an arrow or the pointer chooses another. That choice lasts as long as what was typed.
  const view = `${pages.map(({ id }) => id).join("/")}\n${query}`;
  const [moved, setMoved] = useState<{ readonly view: string; readonly key: string | null }>();
  const at =
    (moved?.view === view ? shown.find(({ key }) => key === moved.key) : undefined) ?? shown.find(({ command }) => command.disabled !== true);

  const howOf = (key: string | undefined) => (key !== undefined && Object.hasOwn(runs, key) ? runs[key] : undefined);
  const run = ({ key, command }: PaletteEntry, handler: CommandHandler | undefined): void | Promise<void> => {
    if (handler === undefined && command.items !== undefined) {
      palette.record(key);
      return palette.push(command.id);
    }
    const work = () => {
      if (handler !== undefined) return handler({ command, query, scope, focus });
      if (command.href !== undefined) location.assign(command.href);
    };
    if (command.keepOpen === true) setPanel(false);
    return palette.run(key, work, command.keepOpen)?.then((end) => {
      if (!end.failed) return;
      // Nobody else has caught it, so whatever watches the page for errors should hear of it.
      reportError(end.error);
      if (end.seen) setSaid(`${command.label}: ${labels.failed}`);
      else toast.error(labels.failed, { description: command.label });
    });
  };
  /** For a button that goes away when it is pressed, which would take the focus and a phone's keyboard with it. */
  const andSearch = (act: () => void) => ({
    onPointerDown: (event: { preventDefault: () => void }) => event.preventDefault(),
    onClick: () => {
      search.current?.focus({ preventScroll: true });
      act();
    },
  });

  const actions =
    at === undefined
      ? []
      : buildEntryActions({
          entry: at,
          pinned: pinnedIds.includes(at.key),
          hasUsage: Object.hasOwn(usage, at.key),
          hasAnyUsage: Object.keys(usage).length > 0,
          labels,
          onMain: () => {
            setPanel(false);
            palette.list.run(at.key);
          },
          onRun: (handler) => run(at, handler),
          onRerank: (change, words) => () => {
            setMoved({ view, key: at.key });
            setPanel(false);
            change();
            setSaid(words);
          },
        });
  useShortcut("mod+k", () => setPanel((open) => !open && actions.length > 0), { layer, description: labels.actions });

  const heading: Readonly<Record<Exclude<GroupKind, "group">, string>> = {
    focused: labels.focused(focus?.title ?? ""),
    pinned: labels.pinned,
    scope: labels.scope,
    recent: labels.recent,
    results: labels.results,
  };

  return (
    <>
      <Command
        controller={palette.list}
        filter={false}
        status={page?.status === "loading" ? "loading" : "idle"}
        pendingAnnouncement={labels.pending}
        value={at?.key ?? null}
        query={query}
        pages={pages.map(({ id }) => id)}
        onValueChange={(key, { reason }) => {
          if (reason === "list-navigation" || reason === "item-hover") setMoved({ view, key });
        }}
        onQueryChange={palette.setQuery}
        onPagesChange={(next, details) => {
          // The store keeps the pages and what was typed on each, so the part only asks.
          details.cancel();
          if (next.length < pages.length) palette.pop();
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <PaletteSearchHead hasPage={page !== undefined} ariaLabel={trail.at(-1) ?? labels.title} labels={labels} phone={phone} search={search} onBack={andSearch(palette.pop)} />
        {trail.length > 0 && (
          <p className="truncate border-b border-hairline px-4 py-1.5 text-micro text-ink-2">{[labels.title, ...trail].join(" › ")}</p>
        )}
        <CommandEmpty className="px-4 text-row text-ink-2 not-empty:py-4">
          {({ empty }) => (page?.status === "loading" ? `${labels.loading}…` : page?.status === "failed" ? labels.loadFailed : empty ? labels.empty : null)}
        </CommandEmpty>
        {page?.status === "failed" && (
          <Button size="sm" className="mx-4 self-start" {...andSearch(palette.retry)}>
            {labels.retry}
          </Button>
        )}
        <CommandList className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
          {groups.map(({ kind, label, entries }) => (
            <CommandGroup key={`${kind} ${label ?? ""}`}>
              {(kind !== "group" || label !== undefined) && <CommandGroupLabel className={HEADING}>{kind === "group" ? label : heading[kind]}</CommandGroupLabel>}
              {entries.map((entry) => (
                <Row key={entry.key} entry={entry} query={query} pinned={pinnedIds.includes(entry.key)} how={howOf(entry.key)} labels={labels} onSelect={(other) => run(entry, (other && entry.command.onSecondarySelect) || (entry.command.items === undefined ? entry.command.onSelect : undefined))} />
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
      {found > shown.length && <p className="border-t border-hairline px-4 py-2 text-micro text-ink-2">{labels.more(shown.length, found)}</p>}
      <PaletteFoot focusTitle={focus?.title} scope={scope} at={at} enterText={enter.text} how={howOf(at?.key)} actions={actions} labels={labels} panel={panel} onPanelChange={setPanel} search={search} phone={phone} />
      {!panel &&
        actions.map(({ id, shortcut, run: act }) => (shortcut === undefined ? null : <ActionShortcut key={id} keys={shortcut} run={act} layer={layer} />))}
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

interface RowProps {
  readonly entry: PaletteEntry;
  readonly query: string;
  readonly pinned: boolean;
  readonly how: PaletteSnapshot["runs"][string] | undefined;
  readonly labels: CommandPaletteLabels;
  readonly onSelect: (other: boolean) => void | Promise<void>;
}

const Row = ({ entry: { key, command }, query, pinned, how, labels, onSelect }: RowProps) => (
  <CommandItem
    value={key}
    label={command.label}
    disabled={command.disabled ?? false}
    {...(command.shortcut === undefined ? {} : { shortcut: command.shortcut })}
    onSelect={(event) => onSelect("shiftKey" in event && event.shiftKey === true)}
    className={OPTION}
  >
    <span className="flex min-w-0 items-center gap-3">
      {command.icon !== undefined && (
        <CommandItemIcon className="grid size-4 shrink-0 place-items-center text-ink-2 group-data-highlighted/option:text-segment-ink [&_svg]:size-4">
          {command.icon}
        </CommandItemIcon>
      )}
      <span className="grid min-w-0 sm:flex sm:items-baseline sm:gap-2">
        <CommandItemText className="sm:shrink-0">{() => marked(command.label, query)}</CommandItemText>
        {command.subtitle !== undefined && (
          <span className="truncate text-ui font-normal text-ink-2 group-data-highlighted/option:text-segment-ink">{command.subtitle}</span>
        )}
      </span>
    </span>
    <span className="flex shrink-0 items-center gap-2">
      <Outcome how={how} labels={labels} />
      {command.shortcut !== undefined && <CommandShortcut className={cn(OPTION_HINT, "pointer-coarse:hidden")} />}
      {pinned && <Pin aria-label={labels.isPinned} className="size-3.5" />}
      {command.items !== undefined && <ChevronRight aria-hidden="true" className="size-4" />}
    </span>
  </CommandItem>
);

/**
 * Every command in the app, over the page. ⌘K or Ctrl+K opens it, and inside it opens the Action Panel. Put one near the root,
 * beside `<Toaster />`, which is where it says that something was copied. `useCommands` gives it commands from anywhere.
 */
export function CommandPalette({ storageKey, limit = 100, labels: given }: CommandPaletteProps) {
  const { open } = usePalette();
  const phone = useSmallTouch();
  const [top, height] = useSeen().split(" ");
  const layer = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const labels: CommandPaletteLabels = { ...LABELS, ...given };
  useLayoutEffect(() => palette.setStorageKey(storageKey), [storageKey]);
  // From whatever holds the focus, so that a dialog or a sheet already open does not keep the palette from opening over it.
  useShortcut("mod+k", () => palette.open(), { description: labels.title, layer: () => document.activeElement ?? document.body, when: () => !palette.getSnapshot().open });
  return (
    <Dialog
      controller={palette.dialog}
      open={open}
      onOpenChange={(next, details) => {
        if (next) return palette.open();
        // From the search field Escape goes back by itself. This is for the rest of the palette, and for Android's back.
        const { query, pages } = palette.getSnapshot();
        if ((details.reason !== "escape-key" && details.reason !== "back") || (query === "" && pages.length === 0)) return palette.close();
        details.cancel();
        if (query === "") palette.pop();
        else palette.setQuery("");
      }}
    >
      <DialogBackdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--time-press) data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent
        ref={layer}
        initialFocus={() => search.current}
        {...(phone ? { style: { top, "--seen": height } as CSSProperties } : {})}
        className={cn(PANEL, phone ? SCREEN : WINDOW)}
      >
        <DialogTitle className="sr-only">{labels.title}</DialogTitle>
        <PaletteBody limit={limit} labels={labels} phone={phone} search={search} layer={layer} />
      </DialogContent>
    </Dialog>
  );
}

export interface CommandPaletteTriggerProps {
  readonly label?: string;
  /** The mark alone, for a bar with no room. */
  readonly compact?: boolean;
  readonly className?: string;
}

/** Opens the palette with a tap, and tells a keyboard how. Put it anywhere, as many times as you need. */
export function CommandPaletteTrigger({ label = "Search", compact = false, className }: CommandPaletteTriggerProps) {
  const { text, ariaKeyshortcuts } = useShortcutHint("mod+k");
  return (
    <DialogTrigger
      controller={palette.dialog}
      aria-keyshortcuts={ariaKeyshortcuts}
      {...(compact ? { "aria-label": label } : {})}
      className={cn(buttonVariants({ size: compact ? "icon" : "md" }), className)}
    >
      <Search aria-hidden="true" />
      {!compact && label}
      {!compact && (
        <kbd aria-hidden="true" className="font-mono text-note font-normal opacity-80 pointer-coarse:hidden">
          {text}
        </kbd>
      )}
    </DialogTrigger>
  );
}

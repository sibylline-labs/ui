"use client";

import { fuzzyScore } from "@ui-sdk/core/text-match";
import { createCommandController } from "@ui-sdk/react/command";
import { createDialogController } from "@ui-sdk/react/dialog";
import { type ReactNode, useEffect, useId } from "react";

/** The one thing the user is looking at: an open record, a selected row. Plain text, so it can be copied and sent. */
export interface CommandFocus {
  /** What sort of thing it is, such as `booking`. */
  readonly kind: string;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly url?: string;
  readonly summary?: string;
  readonly cliCommand?: string;
  /** Whatever else your own commands need to know about it. */
  readonly data?: Readonly<Record<string, string>>;
}

export interface CommandContext {
  /** The page, as the `scope` of its commands names it. */
  readonly scope?: string | undefined;
  readonly focus?: CommandFocus | undefined;
}

/** What a command is told when it runs. */
export interface CommandRun extends CommandContext {
  readonly command: PaletteCommand;
  /** What was typed to find it. */
  readonly query: string;
}

/** When it returns a promise the command is pending until that settles. The palette then closes, or says that it failed. */
export type CommandHandler = (run: CommandRun) => void | Promise<void>;

/** A second thing to do with a command, in its Action Panel. */
export interface PaletteSubAction {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  /** Runs it while the palette is open and its command is highlighted, such as `mod+shift+e`. */
  readonly shortcut?: string;
  readonly onSelect: CommandHandler;
}

export type PaletteItems = readonly PaletteCommand[] | (() => readonly PaletteCommand[] | Promise<readonly PaletteCommand[]>);

export interface PaletteCommand {
  /** Names it among its neighbours. Pins and ranking are kept by it, so it has to stay the same. */
  readonly id: string;
  readonly label: string;
  readonly subtitle?: string;
  /** Other words that find it. They are not shown. */
  readonly keywords?: readonly string[];
  readonly group?: string;
  readonly icon?: ReactNode;
  /** Shown beside it, and runs it while the palette is open. */
  readonly shortcut?: string;
  /** The pages it belongs to. On one of them it comes before the rest. */
  readonly scope?: string | readonly string[];
  /** It acts on whatever is in focus, so it comes first while something is. */
  readonly focusMatch?: boolean;
  /** What "Copy command" copies. Without it, `cliCommand`. */
  readonly copyText?: string;
  readonly cliCommand?: string;
  /** Where it goes. Followed when there is no `onSelect`, and offered as "Copy link". */
  readonly href?: string;
  /** A page of its own, which opens in place of `onSelect`. A function is called each time the page opens. */
  readonly items?: PaletteItems;
  readonly actions?: readonly PaletteSubAction[];
  readonly disabled?: boolean;
  /** Leaves the palette open once it has run, for a setting to try. */
  readonly keepOpen?: boolean;
  readonly onSelect?: CommandHandler;
  /** Runs in its place on Shift+Enter. */
  readonly onSecondarySelect?: CommandHandler;
  readonly secondaryLabel?: string;
}

/** A command, and the path of ids that leads to it. */
export interface PaletteEntry {
  readonly key: string;
  readonly command: PaletteCommand;
}

export interface Usage {
  /** Uses, each worth half as much every 72 hours, as of `lastUsedAt`. */
  readonly count: number;
  readonly lastUsedAt: number;
}

export interface Ranking {
  readonly pinnedIds: readonly string[];
  readonly usage: Readonly<Record<string, Usage>>;
}

export type GroupKind = "focused" | "pinned" | "scope" | "recent" | "group" | "results";

export interface RankedGroup {
  readonly kind: GroupKind;
  /** The name a `group` was given. */
  readonly label?: string;
  readonly entries: readonly PaletteEntry[];
}

const HOUR = 3_600_000;
const HALF_LIFE = 72;
const REMEMBERED = 250;
const RECENT = 5;
/** What each adds to a match, as a share of it. A command that does not match is still not found. */
const BOOST = { focus: 0.25, pin: 0.2, scope: 0.1, usage: 0.35 } as const;
const NOTHING: Ranking = { pinnedIds: [], usage: {} };

/** Its own entry and nothing inherited, because a command may be called `constructor`. */
const usageOf = (usage: Ranking["usage"], key: string): Usage | undefined => (Object.hasOwn(usage, key) ? usage[key] : undefined);

const weight = (use: Usage | undefined, now: number): number =>
  use === undefined ? 0 : use.count * 0.5 ** (Math.max(0, now - use.lastUsedAt) / HOUR / HALF_LIFE);

/** From 0 for a command never used towards 0.35, which it nears and does not reach. */
export function frecency(use: Usage | undefined, now: number): number {
  const uses = weight(use, now);
  return (BOOST.usage * uses) / (uses + 2);
}

/** Letters scattered over a sentence or a heading mean nothing, so there only a run of them counts. */
const run = (score: number): number => (score >= 0.6 ? score : 0);

/** How well a command answers what was typed, from 0 for not at all to 1. */
export function matchScore({ label, keywords = [], subtitle = "", group = "" }: PaletteCommand, query: string): number {
  return Math.max(
    fuzzyScore(label, query),
    ...keywords.map((word) => 0.95 * fuzzyScore(word, query)),
    0.8 * run(fuzzyScore(subtitle, query)),
    0.7 * run(fuzzyScore(group, query)),
  );
}

export interface RankInput extends CommandContext, Ranking {
  readonly entries: readonly PaletteEntry[];
  readonly query: string;
  readonly now: number;
}

/**
 * What the palette shows, in order. With nothing typed: what acts on the focus, the pins, this page's, the last few used, then
 * the rest as they were registered. Each command shows once, in the first of these that has it. Once something is typed, one
 * list, best first.
 */
export function rankCommands({ entries, query, scope, focus, pinnedIds, usage, now }: RankInput): readonly RankedGroup[] {
  const onFocus = ({ command }: PaletteEntry) => focus !== undefined && command.focusMatch === true;
  const onPage = ({ command }: PaletteEntry) => scope !== undefined && [command.scope ?? []].flat().includes(scope);
  const typed = query.trim();
  if (typed !== "") {
    const found = entries
      .map((entry) => {
        const boost =
          (onFocus(entry) ? BOOST.focus : 0) +
          (onPage(entry) ? BOOST.scope : 0) +
          (pinnedIds.includes(entry.key) ? BOOST.pin : 0) +
          frecency(usageOf(usage, entry.key), now);
        return { entry, score: matchScore(entry.command, typed) * (1 + boost) };
      })
      .filter(({ score }) => score > 0)
      .toSorted((a, b) => b.score - a.score);
    return found.length === 0 ? [] : [{ kind: "results", entries: found.map(({ entry }) => entry) }];
  }

  const left = new Set(entries);
  const take = (kind: GroupKind, chosen: readonly PaletteEntry[], label?: string): RankedGroup[] => {
    for (const entry of chosen) left.delete(entry);
    return chosen.length === 0 ? [] : [{ kind, entries: chosen, ...(label === undefined ? {} : { label }) }];
  };
  const groups = [
    ...take("focused", entries.filter(onFocus)),
    ...take("pinned", pinnedIds.flatMap((id) => [...left].filter(({ key }) => key === id))),
    ...take("scope", [...left].filter(onPage)),
    ...take(
      "recent",
      [...left]
        .filter(({ key }) => usageOf(usage, key) !== undefined)
        .toSorted((a, b) => weight(usageOf(usage, b.key), now) - weight(usageOf(usage, a.key), now))
        .slice(0, RECENT),
    ),
  ];
  const names = new Set([...left].map(({ command }) => command.group));
  return [...groups, ...[...names].flatMap((name) => take("group", [...left].filter(({ command }) => command.group === name), name))];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** What was saved, without whatever in it cannot be read. */
function readRanking(text: string | null): Ranking {
  let saved: unknown;
  try {
    saved = JSON.parse(text ?? "null");
  } catch {
    return NOTHING;
  }
  if (!isRecord(saved)) return NOTHING;
  const pinnedIds = Array.isArray(saved["pinnedIds"]) ? saved["pinnedIds"].filter((id) => typeof id === "string") : [];
  const usage = Object.entries(isRecord(saved["usage"]) ? saved["usage"] : {}).flatMap(([id, use]) =>
    isRecord(use) && isCount(use["count"]) && isCount(use["lastUsedAt"]) ? [[id, { count: use["count"], lastUsedAt: use["lastUsedAt"] }] as const] : [],
  );
  return { pinnedIds: [...new Set(pinnedIds)], usage: Object.fromEntries(usage) };
}

export interface PalettePage {
  /** The id of the command that opened it. */
  readonly id: string;
  /** What was typed on the page before, which going back puts back. */
  readonly before: string;
  readonly status: "ready" | "loading" | "failed";
  /** What its function gave. A page made from a list reads the list, so it stays current. */
  readonly loaded?: readonly PaletteCommand[];
}

export interface PaletteSnapshot extends CommandContext, Ranking {
  readonly open: boolean;
  readonly query: string;
  readonly pages: readonly PalettePage[];
  /** Every registered command. Where two share an id the later one stands. */
  readonly commands: readonly PaletteCommand[];
  /** When the ranking was last read, which is what its ages are measured from. */
  readonly now: number;
}

const CLOSED: PaletteSnapshot = { open: false, query: "", pages: [], commands: [], now: 0, ...NOTHING };

/** The commands of the page on top, or of the first `depth` pages. */
function commandsAt({ commands, pages }: PaletteSnapshot, depth = pages.length): readonly PaletteCommand[] {
  let level = commands;
  for (const { id, loaded } of pages.slice(0, depth)) {
    const items = loaded ?? level.find((command) => command.id === id)?.items;
    level = typeof items === "function" ? [] : (items ?? []);
  }
  return level;
}

/** The commands of the page on top, each under its path. */
export function pageEntries(snapshot: PaletteSnapshot): readonly PaletteEntry[] {
  const path = snapshot.pages.map(({ id }) => `${id}/`).join("");
  return commandsAt(snapshot).map((command) => ({ key: path + command.id, command }));
}

/** The labels of the open pages, first to last. */
export const pageTrail = (snapshot: PaletteSnapshot): readonly string[] =>
  snapshot.pages.map(({ id }, depth) => commandsAt(snapshot, depth).find((command) => command.id === id)?.label ?? id);

export interface PaletteOptions {
  /** Where pins and ranking are kept. It may throw, as a browser's does when storage is blocked. */
  readonly storage?: () => Pick<Storage, "getItem" | "setItem">;
  readonly storageKey?: string;
  readonly now?: () => number;
}

/** A palette's state and everything that changes it. Apps use the one `palette`. This makes another, for a test. */
export function createPalette({ storage = () => localStorage, storageKey = "sibylline-ui:palette", now = Date.now }: PaletteOptions = {}) {
  let state = CLOSED;
  let key = storageKey;
  /** Set once storage has refused, so that what it still holds does not undo what was done since. */
  let refused = false;
  const sources = new Map<string, readonly PaletteCommand[]>();
  const contexts = new Map<string, CommandContext>();
  const listeners = new Set<() => void>();

  const set = (change: Partial<PaletteSnapshot>): void => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  // Read before every use, because another tab may have written since.
  const ranking = (): Ranking => {
    if (refused) return state;
    try {
      return readRanking(storage().getItem(key));
    } catch {
      refused = true;
      return state;
    }
  };
  const rank = (change: (from: Ranking) => Partial<Ranking>): void => {
    const from = ranking();
    const { pinnedIds, usage } = { ...from, ...change(from) };
    try {
      if (!refused) storage().setItem(key, JSON.stringify({ pinnedIds, usage }));
    } catch {
      refused = true;
    }
    set({ pinnedIds, usage, now: now() });
  };

  const pin = (id: string): void => rank(({ pinnedIds }) => ({ pinnedIds: pinnedIds.includes(id) ? pinnedIds : [...pinnedIds, id] }));
  const unpin = (id: string): void => rank(({ pinnedIds }) => ({ pinnedIds: pinnedIds.filter((one) => one !== id) }));

  /** Puts an answer on the very page that asked for it, which may have gone, or been opened again since. */
  const answer = (asked: PalettePage, change: Partial<PalettePage>): void =>
    set({ pages: state.pages.map((page) => (page === asked ? { ...page, ...change } : page)) });

  const push = (id: string): void => {
    const items = commandsAt(state).find((command) => command.id === id)?.items;
    if (items === undefined) return;
    const page = { id, before: state.query };
    const show = (top: PalettePage) => set({ query: "", pages: [...state.pages, top] });
    if (typeof items !== "function") return show({ ...page, status: "ready" });
    try {
      const given = items();
      if (!(given instanceof Promise)) return show({ ...page, status: "ready", loaded: given });
      const asked: PalettePage = { ...page, status: "loading" };
      show(asked);
      given.then(
        (loaded) => answer(asked, { status: "ready", loaded }),
        () => answer(asked, { status: "failed" }),
      );
    } catch {
      show({ ...page, status: "failed" });
    }
  };

  const pop = (): void => {
    const top = state.pages.at(-1);
    if (top) set({ query: top.before, pages: state.pages.slice(0, -1) });
  };

  /** Opens it afresh, at its first page or at the page of a command there. */
  const open = (page?: string): void => {
    const { pinnedIds, usage } = ranking();
    set({ open: true, query: "", pages: [], pinnedIds, usage, now: now() });
    if (page !== undefined) push(page);
  };
  const close = (): void => {
    if (state.open) set({ open: false });
  };

  return {
    /** For a `DialogTrigger` anywhere on the page. */
    dialog: createDialogController(),
    /** Runs the highlighted command and focuses the search, while the palette is open. */
    list: createCommandController(),
    open,
    close,
    toggle: () => (state.open ? close() : open()),
    /** Opens the page of a command on the page that is showing. */
    push,
    /** Goes back a page, to what was typed there. */
    pop,
    /** Calls the function behind the page on top again. */
    retry: () => {
      const top = state.pages.at(-1);
      pop();
      if (top) push(top.id);
    },
    setQuery: (query: string) => set({ query }),
    /** Puts a source's commands in place of those it gave before. Giving none takes the source away. */
    register: (source: string, commands: readonly PaletteCommand[]): void => {
      if (commands.length === 0) sources.delete(source);
      else sources.set(source, commands);
      set({ commands: [...new Map([...sources.values()].flat().map((command) => [command.id, command])).values()] });
    },
    /** Says where the user is and what they are looking at. Where two sources speak of one thing, the later stands. */
    setContext: (source: string, context: CommandContext): void => {
      if (context.scope === undefined && context.focus === undefined) contexts.delete(source);
      else contexts.set(source, context);
      const all = [...contexts.values()];
      set({
        scope: all.findLast(({ scope }) => scope !== undefined)?.scope,
        focus: all.findLast(({ focus }) => focus !== undefined)?.focus,
      });
    },
    pin,
    unpin,
    togglePin: (id: string): void => (ranking().pinnedIds.includes(id) ? unpin(id) : pin(id)),
    /** Counts one use. The palette calls it when a command has run. */
    record: (id: string): void =>
      rank(({ usage }) => {
        const at = now();
        const used = { ...usage, [id]: { count: weight(usageOf(usage, id), at) + 1, lastUsedAt: at } };
        const kept = Object.entries(used).toSorted(([, a], [, b]) => b.lastUsedAt - a.lastUsedAt).slice(0, REMEMBERED);
        return { usage: Object.fromEntries(kept) };
      }),
    /** Forgets how often a command was used. A pin is a choice, and stays. */
    resetRanking: (id: string): void => rank(({ usage }) => ({ usage: Object.fromEntries(Object.entries(usage).filter(([one]) => one !== id)) })),
    resetAllRankings: (): void => rank(() => ({ usage: {} })),
    /** Keeps pins and ranking under another key, such as one for each account. */
    setStorageKey: (next: string): void => {
      if (next === key) return;
      key = next;
      refused = false;
      const { pinnedIds, usage } = ranking();
      set({ pinnedIds, usage, now: now() });
    },
    getSnapshot: (): PaletteSnapshot => state,
    getServerSnapshot: (): PaletteSnapshot => CLOSED,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type Palette = ReturnType<typeof createPalette>;

/** The page's one palette. Call it from anywhere, as `toast()` is. `<CommandPalette />` is where it shows. */
export const palette: Palette = createPalette();

/** Offers commands while the component is on the page. Keep a long list in a constant or `useMemo`, so it is not given afresh on each render. */
export function useCommands(sourceId: string, commands: readonly PaletteCommand[]): void {
  useEffect(() => palette.register(sourceId, commands), [sourceId, commands]);
  // Apart from the above, so that new commands take the place of the old ones and do not go to the end.
  useEffect(() => () => palette.register(sourceId, []), [sourceId]);
}

/** Says which page this is and what is open on it, while the component is on the page. */
export function useCommandContext({ scope, focus }: CommandContext): void {
  const source = useId();
  useEffect(() => palette.setContext(source, { scope, focus }), [source, scope, focus]);
  useEffect(() => () => palette.setContext(source, {}), [source]);
}

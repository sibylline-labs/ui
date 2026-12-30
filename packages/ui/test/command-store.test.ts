import { expect, test } from "bun:test";
import { createPalette, frecency, matchScore, type PaletteCommand, type PaletteSnapshot, pageEntries, pageTrail, rankCommands } from "../src/command-store.ts";

const HOUR = 3_600_000;
const KEY = "test:palette";

const worth = (count: number, hours: number) => frecency({ count, lastUsedAt: 0 }, hours * HOUR);
const refuse = () => {
  throw new DOMException("denied", "SecurityError");
};

/** A palette with a clock and a store that the test holds. */
function room(saved?: string) {
  const kept = new Map<string, string>(saved === undefined ? [] : [[KEY, saved]]);
  const clock = { at: 1_000 * HOUR };
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, text: string) => void kept.set(key, text) };
  const make = () => createPalette({ storage: () => storage, storageKey: KEY, now: () => clock.at });
  return { kept, clock, storage, make, palette: make() };
}

const COMMANDS: readonly PaletteCommand[] = [
  { id: "home", label: "Home", group: "Go to" },
  { id: "tickets", label: "Tickets", group: "Go to", scope: ["wallet", "home"] },
  { id: "refund", label: "Refund", group: "Booking", focusMatch: true },
  { id: "print", label: "Print", group: "Booking", scope: "wallet" },
  { id: "help", label: "Help" },
];
const FOCUS = { kind: "booking", id: "bk_1", title: "Edinburgh to York" };

const rank = (snapshot: PaletteSnapshot) => rankCommands({ ...snapshot, entries: pageEntries(snapshot) });
const shown = (snapshot: PaletteSnapshot) => rank(snapshot).map(({ kind, label, entries }) => [label ?? kind, ...entries.map(({ key }) => key)]);
const found = (snapshot: PaletteSnapshot, query: string) => rank({ ...snapshot, query }).flatMap(({ entries }) => entries.map(({ key }) => key));

// admits: algorithmic: a word from the subtitle must find a command, and letters scattered over that subtitle must not.
test("a name beats a keyword, a keyword beats the small print, and scattered letters count only in a name", () => {
  const command = { id: "x", label: "Settings", keywords: ["preferences"], subtitle: "Change the theme of this page", group: "Account" };
  const [name, keyword, small, heading] = ["settings", "preferences", "change", "account"].map((query) => matchScore(command, query));
  expect([name, keyword]).toEqual([1, 0.95]);
  expect(small).toBeGreaterThan(heading ?? 1);
  expect(keyword).toBeGreaterThan(small ?? 1);
  expect(matchScore(command, "stg")).toBeGreaterThan(0);
  expect(matchScore(command, "chtp")).toBe(0);
});

// admits: algorithmic: the half-life, the ceiling and a clock set back are arithmetic that types cannot see.
test("a use is worth half as much after 72 hours, and no number of uses passes the ceiling", () => {
  expect(worth(4, 72)).toBeCloseTo(worth(2, 0));
  expect(worth(1, 0)).toBeGreaterThan(worth(1, 1));
  expect(worth(1e9, 0)).toBeLessThanOrEqual(0.35);
  expect(worth(1, -5)).toBe(worth(1, 0));
  expect(frecency(undefined, 0)).toBe(0);
});

// admits: algorithmic: a command belongs to several groups at once, and has to show in the first and only there.
test("with nothing typed the focus comes first, then pins, this page, the recent and the rest", () => {
  const { palette } = room();
  palette.register("app", COMMANDS);
  expect(shown(palette.getSnapshot())).toEqual([["Go to", "home", "tickets"], ["Booking", "refund", "print"], ["group", "help"]]);
  palette.record("home");
  for (const id of ["print", "refund"]) palette.pin(id);
  palette.setContext("page", { scope: "wallet" });
  palette.setContext("inspector", { focus: FOCUS });
  expect(shown(palette.getSnapshot())).toEqual([["focused", "refund"], ["pinned", "print"], ["scope", "tickets"], ["recent", "home"], ["group", "help"]]);
  palette.setContext("inspector", {});
  expect(palette.getSnapshot().focus).toBeUndefined();
  expect(shown(palette.getSnapshot())[0]).toEqual(["pinned", "print", "refund"]);
});

// admits: algorithmic: each boost has to settle a tie, and none may outrank a clearly better match.
test("a search is one list, where pins, use, the page and the focus settle a tie", () => {
  const { palette } = room();
  palette.register("app", [
    { id: "a", label: "Open one" },
    { id: "b", label: "Open two" },
    { id: "c", label: "Open six", scope: "wallet" },
    { id: "d", label: "Open ten", focusMatch: true },
    { id: "e", label: "Reopen" },
  ]);
  expect(found(palette.getSnapshot(), "open")).toEqual(["a", "b", "c", "d", "e"]);
  palette.setContext("page", { scope: "wallet", focus: FOCUS });
  expect(found(palette.getSnapshot(), "open")).toEqual(["d", "c", "a", "b", "e"]);
  palette.pin("b");
  expect(found(palette.getSnapshot(), "open")).toEqual(["d", "b", "c", "a", "e"]);
  palette.pin("e");
  expect(found(palette.getSnapshot(), "open").at(-1)).toBe("e");
  palette.unpin("b");
  palette.setContext("page", {});
  palette.record("b");
  expect(found(palette.getSnapshot(), "open")).toEqual(["b", "a", "c", "d", "e"]);
  expect(found(palette.getSnapshot(), "zzz")).toEqual([]);
});

// admits: algorithmic: an old habit has to give way to a new one, and a reset must take one command or all, and never a pin.
test("use fades, and a reset forgets one command or every one", () => {
  const { palette, clock } = room();
  palette.register("app", COMMANDS);
  for (let uses = 0; uses < 6; uses += 1) palette.record("home");
  clock.at += 24 * 30 * HOUR;
  for (const id of ["home", "help", "help", "print", "print", "print"]) palette.record(id);
  palette.open();
  const recent = () => shown(palette.getSnapshot()).find(([name]) => name === "recent");
  expect(recent()).toEqual(["recent", "print", "help", "home"]);
  palette.resetRanking("help");
  expect(recent()).toEqual(["recent", "print", "home"]);
  palette.register("more", ["1", "2", "3", "4", "5"].map((id) => ({ id, label: id })));
  for (const id of ["1", "2", "3", "4", "5"]) palette.record(id);
  expect(recent()).toHaveLength(6);
  palette.pin("help");
  palette.resetAllRankings();
  expect(recent()).toBeUndefined();
  expect(palette.getSnapshot().pinnedIds).toEqual(["help"]);
});

// admits: algorithmic: the record would otherwise grow for as long as the browser is used.
test("only the last 250 commands used are remembered", () => {
  const { palette, clock } = room();
  for (let index = 0; index < 260; index += 1) {
    clock.at += 1;
    palette.record(`c${index}`);
  }
  const ids = Object.keys(palette.getSnapshot().usage);
  expect(ids).toHaveLength(250);
  expect(ids).not.toContain("c9");
  expect(ids).toContain("c10");
});

// admits: boundary-io: what is saved outlives the page, belongs to one key, and is written by other tabs meanwhile.
test("pins and use outlive the page, under their own key, with what another tab added", () => {
  const { palette, make, kept } = room();
  const other = make();
  palette.togglePin("home");
  other.togglePin("help");
  palette.record("home");
  const later = make();
  later.open();
  expect(later.getSnapshot().pinnedIds).toEqual(["home", "help"]);
  expect(later.getSnapshot().usage["home"]?.count).toBe(1);
  later.togglePin("home");
  expect(later.getSnapshot().pinnedIds).toEqual(["help"]);
  later.setStorageKey("test:another");
  expect(later.getSnapshot()).toMatchObject({ pinnedIds: [], usage: {} });
  expect([...kept.keys()]).toEqual([KEY]);
});

// admits: boundary-io: the text may be from an older build or cut short, and one bad entry must not lose or poison the rest.
test.each([
  ["{", [], []],
  ["[]", [], []],
  ["null", [], []],
  ['{"pinnedIds":["home",4,"home"],"usage":{"help":{"count":1,"lastUsedAt":5},"home":{"count":"many"},"print":{"count":-1,"lastUsedAt":5},"refund":null}}', ["home"], ["help"]],
])("what was saved as %p is read as far as it can be", (saved, pinnedIds, used) => {
  const { palette } = room(saved);
  palette.register("app", COMMANDS);
  palette.open();
  expect(palette.getSnapshot().pinnedIds).toEqual(pinnedIds);
  expect(Object.keys(palette.getSnapshot().usage)).toEqual(used);
  palette.record("constructor");
  expect(palette.getSnapshot().usage["constructor"]?.count).toBe(1);
});

// admits: boundary-io: a browser throws on blocked storage and on a full one, at the read or at the write.
test.each(["storage", "getItem", "setItem"])("where %p throws, pins and use last as long as the page", (fails) => {
  const { storage } = room();
  const palette = createPalette({ storage: fails === "storage" ? refuse : () => ({ ...storage, [fails]: refuse }), now: () => 0 });
  palette.pin("home");
  palette.record("help");
  palette.open();
  palette.pin("print");
  expect(palette.getSnapshot()).toMatchObject({ open: true, pinnedIds: ["home", "print"], usage: { help: { count: 1 } } });
  palette.setStorageKey("test:another-account");
  expect(palette.getSnapshot()).toMatchObject({ pinnedIds: [], usage: {} });
  palette.pin("help");
  palette.setStorageKey();
  expect(palette.getSnapshot().pinnedIds).toEqual(["home", "print"]);
});

const NESTED: readonly PaletteCommand[] = [
  { id: "theme", label: "Theme", items: [{ id: "dark", label: "Dark" }, { id: "more", label: "More", items: () => [{ id: "sepia", label: "Sepia" }] }] },
  { id: "help", label: "Help" },
];

// admits: algorithmic: each level has to give back what was typed above it, and name its commands apart from theirs.
test("a page opens over the last, and going back restores what was typed there", () => {
  const { palette } = room();
  palette.register("app", NESTED);
  palette.open();
  palette.setQuery("th");
  palette.push("theme");
  palette.setQuery("mo");
  palette.push("more");
  expect(pageTrail(palette.getSnapshot())).toEqual(["Theme", "More"]);
  expect(pageEntries(palette.getSnapshot()).map(({ key }) => key)).toEqual(["theme/more/sepia"]);
  palette.push("sepia");
  expect(palette.getSnapshot().pages).toHaveLength(2);
  palette.pop();
  expect(palette.getSnapshot()).toMatchObject({ query: "mo", pages: [{ id: "theme" }] });
  palette.pop();
  expect(palette.getSnapshot()).toMatchObject({ query: "th", pages: [] });
  palette.pop();
  palette.open("theme");
  expect(pageTrail(palette.getSnapshot())).toEqual(["Theme"]);
  palette.toggle();
  palette.toggle();
  expect(palette.getSnapshot()).toMatchObject({ open: true, query: "", pages: [] });
});

// admits: algorithmic: answers come back late, twice or never, and must not land on a page that did not ask.
test("a page that is fetched waits, fails, tries again, and ignores an answer it no longer wants", async () => {
  const { palette } = room();
  const calls: { resolve: (found: readonly PaletteCommand[]) => void; reject: (why: Error) => void }[] = [];
  const items = () => new Promise<readonly PaletteCommand[]>((resolve, reject) => calls.push({ resolve, reject }));
  palette.register("app", [{ id: "trains", label: "Trains", items }]);
  const top = () => palette.getSnapshot().pages.at(-1);
  palette.open("trains");
  expect(top()?.status).toBe("loading");
  calls[0]?.reject(new Error("offline"));
  await Bun.sleep(0);
  expect(top()?.status).toBe("failed");
  palette.retry();
  expect(top()?.status).toBe("loading");
  palette.pop();
  palette.push("trains");
  calls[1]?.resolve([{ id: "late", label: "Late" }]);
  await Bun.sleep(0);
  expect(top()?.status).toBe("loading");
  expect(top()?.loaded).toBeUndefined();
  calls[2]?.resolve([{ id: "lner", label: "LNER 1E05" }]);
  await Bun.sleep(0);
  expect(top()?.status).toBe("ready");
  expect(pageEntries(palette.getSnapshot()).map(({ key }) => key)).toEqual(["trains/lner"]);
  palette.register("app", [{ id: "broken", label: "Broken", items: refuse }]);
  palette.open("broken");
  expect(top()?.status).toBe("failed");
});

// admits: algorithmic: two parts of an app register at once, and one that updates must neither jump the queue nor drop the other.
test("a source replaces only its own commands and keeps its place, and an open page follows it", () => {
  const { palette } = room();
  const ids = () => palette.getSnapshot().commands.map(({ id }) => id);
  palette.register("a", NESTED);
  palette.register("b", [{ id: "print", label: "Print" }]);
  palette.open("theme");
  palette.register("a", [{ id: "theme", label: "Theme", items: [{ id: "light", label: "Light" }] }]);
  expect(ids()).toEqual(["theme", "print"]);
  expect(pageEntries(palette.getSnapshot()).map(({ key }) => key)).toEqual(["theme/light"]);
  palette.register("b", [{ id: "theme", label: "Colours" }]);
  palette.open();
  expect(pageEntries(palette.getSnapshot())).toEqual([{ key: "theme", command: { id: "theme", label: "Colours" } }]);
});

// admits: algorithmic: effects run from the inside out on a first load and the other way on a visit, and the page has to win both times.
test("of two that speak of one thing the inner one stands, whichever spoke last", () => {
  const { palette } = room();
  const app = { scope: "app" };
  const page = { scope: "bookings" };
  const names = () => pageEntries(palette.getSnapshot()).map(({ command }) => command.label);
  palette.setContext("page", page, 2);
  palette.setContext("app", app, 1);
  expect(palette.getSnapshot().scope).toBe("bookings");
  palette.register("page", [{ id: "help", label: "Help with a booking" }], 2);
  const leave = palette.register("app", [{ id: "help", label: "Help" }, { id: "home", label: "Home" }], 1);
  expect(names()).toEqual(["Help with a booking", "Home"]);
  // An app that draws again gives its commands afresh, and then takes away the ones it gave before.
  palette.register("app", [{ id: "home", label: "Start" }], 1);
  leave();
  expect(names()).toEqual(["Start", "Help with a booking"]);
});

// admits: algorithmic: a page can lose the command that opened it, and has to keep its name.
test("a page keeps its name when what opened it goes away", () => {
  const { palette } = room();
  const leave = palette.register("app", NESTED);
  palette.open("theme");
  leave();
  expect(pageTrail(palette.getSnapshot())).toEqual(["Theme"]);
  expect(pageEntries(palette.getSnapshot())).toEqual([]);
});

/** A palette open on some commands, and one run of `home` that ends when the test says. */
function running() {
  const made = room();
  let finish: () => void = refuse;
  let fail: (why: Error) => void = refuse;
  let starts = 0;
  const start = (keepOpen?: boolean) =>
    made.palette.run("home", () => new Promise<void>((resolve, reject) => {
      starts += 1;
      [finish, fail] = [resolve, reject];
    }), keepOpen);
  made.palette.register("app", [...COMMANDS, ...NESTED]);
  made.palette.open();
  return { ...made, start, starts: () => starts, finish: () => finish(), fail: (why: Error) => fail(why) };
}

// admits: algorithmic: a refund pressed twice must be sent once, from any key and even if the palette was closed and opened between.
test("a command that is working does not start again, and closes the palette when it is done", async () => {
  const { palette, start, starts, finish } = running();
  const end = start();
  expect(palette.getSnapshot().runs).toEqual({ home: "working" });
  expect(start()).toBeUndefined();
  palette.close();
  palette.open();
  expect(start()).toBeUndefined();
  expect(starts()).toBe(1);
  finish();
  expect(await end).toEqual({ failed: false });
  expect(palette.getSnapshot()).toMatchObject({ open: true, runs: {}, usage: { home: { count: 1 } } });
  const again = start();
  finish();
  await again;
  expect(palette.getSnapshot().open).toBe(false);
});

// admits: algorithmic: a slow command ends after the user has gone on, and must not shut what they are doing now.
test.each<[string, (palette: ReturnType<typeof createPalette>) => void]>([
  ["typed something else", (palette) => palette.setQuery("print")],
  ["opened a page", (palette) => palette.push("theme")],
  ["closed it and opened it again", (palette) => { palette.close(); palette.open(); }],
])("a command that ends after the user %s leaves the palette as it is", async (_, goOn) => {
  const { palette, start, finish, fail } = running();
  const end = start();
  goOn(palette);
  const { query, pages } = palette.getSnapshot();
  finish();
  await end;
  expect(palette.getSnapshot()).toMatchObject({ open: true, query, pages });
  palette.open();
  const second = start();
  goOn(palette);
  fail(new Error("offline"));
  expect(await second).toMatchObject({ failed: true, seen: false });
});

// admits: algorithmic: a failure comes back as a rejection or as a throw, and either way is said, uncounted, and can be tried again.
test("a command that fails says so where it was run, until it is run again or the palette is opened afresh", async () => {
  const { palette, start, finish, fail } = running();
  const why = new Error("offline");
  const end = start();
  fail(why);
  expect(await end).toEqual({ failed: true, error: why, seen: true });
  expect(palette.getSnapshot()).toMatchObject({ open: true, runs: { home: "failed" }, usage: {} });
  const again = start(true);
  expect(palette.getSnapshot().runs).toEqual({ home: "working" });
  finish();
  await again;
  expect(palette.getSnapshot()).toMatchObject({ open: true, runs: {} });
  expect(await palette.run("help", () => { throw why; })).toEqual({ failed: true, error: why, seen: true });
  palette.open();
  expect(palette.getSnapshot().runs).toEqual({});
  expect(palette.run("help", () => {})).toBeUndefined();
  expect(palette.getSnapshot().open).toBe(false);
});

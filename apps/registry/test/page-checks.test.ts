/** Each check against a small page that has the fault and the same page put right, so no check can stop firing unseen. */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPage, watch } from "@sibylline-labs/ui/testing";
import type { Page } from "playwright-core";
import { launch } from "./browser.ts";

const SLOW = 30_000;
const browser = await launch();
const HEAD = `<!doctype html><meta name="viewport" content="width=device-width"><style>
  * { box-sizing: border-box } body { margin: 0; font: 16px/1.5 sans-serif } p, h1, h2 { margin: 0 }
  .row { display: grid; grid-template-columns: repeat(4, 1fr); width: 720px } .row > * { padding-left: 20px } .row > :first-child { padding-left: 0 }
  .sheet { position: fixed; inset: auto 0 0; background: #fff; padding: 16px }
  .away { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
</style>`;
const ALERT = "<p role=alert>This account could not be read, because it belongs to a team you have not joined yet.</p>";
const ADDRESS = "https://example.com/northwind/web/pull/412/files?diff=split&view=1&notification=NT_kwDOABCDEF123456";
const pairs = (style: string) => `<dl style="display:grid;grid-template-columns:140px 140px;font-size:13px">
  <dd style="margin:0;${style}">${ADDRESS}</dd><dd style="margin:0">Harness</dd></dl>`;
const figures = (inset: string) => `<div class=row><p>Received 447</p><p>Filed 440</p><p style="padding-left:${inset}">Pending 4</p><p>Failed 3</p></div>`;

// One field has a line under its label and the other has none, so the second box rides up.
const form = (style: string) => `<div style="display:grid;grid-template-columns:160px 160px;gap:0 16px;${style}">
  <div class=field><label for=token>Token name</label><p>Shown in logs</p><input id=token style="width:100%"></div>
  <div class=field><label for=team>Team</label><input id=team style="width:100%;grid-row:3"></div></div>`;
const LINED = "</div><style>.field { display: grid; grid-template-rows: subgrid; grid-row: span 3 }</style><div>";

const timetable = (heading: string, grow: string) => `<div style="overflow-x:auto"><table style="width:1000px;border-collapse:collapse;text-align:left"><thead><tr><th style="padding:0;${grow}">From</th><th style="padding:0;${heading}">Destination</th><th style="padding:0">Platform</th><th style="padding:0">Leaves</th></tr></thead>
  <tbody><tr><td style="padding:0">Leeds</td><td style="padding:0">York</td><td style="padding:0">Platform 4</td><td style="padding:0">09:18 today</td></tr></tbody></table></div>`;
const invite = (align: string) => `<form style="display:flex;gap:16px;align-items:${align}"><div><label for=who style="display:block">Name</label><input id=who style="height:36px"><p style="height:24px;margin-bottom:-24px"></p></div><div><button style="height:36px">Invite</button></div></form>`;
const cell = (cut: string) => `<div style="display:grid;grid-template-columns:120px 120px"><div style="white-space:nowrap;${cut}"><a href="#">The 09:18 to Leeds calls at Garforth</a></div><span>On time</span></div>`;
// A run that wraps has a box as wide as the paragraph, with the next run inside it.
const code = (nudge: string) => `<div style="width:260px">Run <code>bun run typecheck --watch</code> and then <code style="${nudge}">bun run lint</code> before you push.</div>`;
// Without an edge, the room above and below a button's label is not seen.
const beside = (edge: string) => `<div style="position:relative;width:260px"><p>northwind/web</p><p style="text-align:right">14 hours ago</p><button style="position:absolute;right:0;top:-12px;height:48px;padding:0 8px;${edge}"><span style="display:block;margin-bottom:12px;line-height:1">Refresh</span></button></div>`;
// Set tight, a large figure has a box that reaches past it, into a line it does not touch.
const price = (line: number) => `<div style="font-size:160px;line-height:${line}px">3</div><p style="font-size:24px">per seat, each month</p>`;
const drawing = (fill: string) => `<svg width="300" height="80"><text x="20" y="40">Next session</text><rect x="4" y="10" width="280" height="50" fill="${fill}" stroke="#000" /><text x="20" y="40">Later session</text></svg>`;
const panel = (ground: string) => `<div style="position:relative;height:200px"><p>Leeds to York</p><button>Find trains</button><div style="position:absolute;inset:0;background:${ground}"><p>Calling at Garforth</p></div></div>`;
// Chrome calls text in a part of a drawing that is not displayed visible, and gives it a box, while an animation runs on it.
const arrival = (display: string) => `<svg width="300" height="80"><text x="20" y="40">Next session</text><g style="display:${display}" opacity="0"><text x="20" y="40">Later session</text><animate attributeName="opacity" values="1;1" dur="1s" repeatCount="indefinite" /></g></svg>`;
const rows = (overflow: string) => `<div style="height:40px;overflow:${overflow}">${'<p style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Leeds to York, calling at Garforth</p>'.repeat(3)}</div><button>Actions</button>`;

/** What each fault is called, the page that has it, and the page without it. */
const TWINS: Readonly<Record<string, readonly [says: string, broken: string, fixed: string]>> = {
  "a form wider than the phone": ["the page scrolls sideways", '<main style="width:640px"><h1>Set a limit</h1></main>', '<main style="max-width:640px"><h1>Set a limit</h1></main>'],
  "a button cut off by the box around it": ['off the screen: <button> "Store"', '<main style="overflow:hidden"><button style="margin-left:360px">Store</button></main>', '<main style="overflow:hidden"><button style="margin-left:36px">Store</button></main>'],
  "a pill": ["a pill (999px)", '<button style="border-radius:999px;border:0">Show all</button>', '<button style="border-radius:6px;border:0">Show all</button>'],
  "a label too long for its button": ["its label is wider than it", '<button style="width:60px;white-space:nowrap">Find trains</button>', '<button style="white-space:nowrap">Find trains</button>'],
  "a long address across its neighbour": ["overlap: ", pairs(""), pairs("overflow-wrap:anywhere")],
  "a heading that runs past its cell": ["overlap: ", cell("overflow:visible"), cell("overflow:hidden;text-overflow:ellipsis")],
  "two runs of code on one spot": ["overlap: ", code("position:absolute;left:40px;top:0"), code("")],
  "a button with an edge over the line below it": ["overlap: ", beside("border:1px solid"), beside("border:0;background:none")],
  "a price that runs into what it buys": ["overlap: ", price(40), price(120)],
  "two labels on one spot of a drawing": ["overlap: ", drawing("none"), drawing("#fff")],
  "a panel that what is under it shows through": ["overlap: ", panel("none"), panel("#fff")],
  "a label that arrives on top of another": ["overlap: ", arrival("inline"), arrival("none")],
  "one alert for every row": ["the same sentence 4 times", ALERT.repeat(4), `<div style="padding-top:900px">${ALERT}</div>`.repeat(4)],
  "a figure against its divider": ["uneven inset across a row: 20, 0, 20px", figures("0"), figures("20px")],
  "two fields whose boxes are not level": ["fields off one line: ", form("").replaceAll("class=field", 'style="display:flex;flex-direction:column"'), form("") + LINED],
  "a button that is not level with its field": ["a button off the line of its field: ", invite("start"), invite("end")],
  "a heading that is not over its column": ["a heading off its column: ", timetable("padding-left:16px", ""), timetable("", "")],
  "a column that drives the next one away": ["one gap takes the spare width of a table: ", timetable("", "width:80%"), timetable("", "")],
  "a page that scrolls past its end": ["the page runs", '<p>Reports</p><div style="height:1400px"></div>', '<p>Reports</p><div class=away><div style="height:1400px"></div></div>'],
  "a row that runs out of its list and under the bar below": ["overlap: ", rows("visible"), rows("auto")],
  "a reason cut off mid-letter": ["cut short with no ellipsis: ", cell("overflow:hidden;text-overflow:ellipsis").replace("<a ", '<a style="display:inline-flex" '), cell("overflow:hidden;text-overflow:ellipsis")],
  "a word cut in two": ['a word is broken across lines: "Sibylline"', '<h1 style="width:80px;overflow-wrap:anywhere">Sibylline</h1>', '<h1 style="overflow-wrap:anywhere">Sibylline</h1>'],
};

const picker = (taken: string) => `<main style="padding:16px"><h1>Find a train</h1>
  <label for=from>From</label><div id=field style="${taken}"><input id=from placeholder="Station"></div><button id=open>Choose a station</button><h2>Popular routes</h2></main>
  <script>document.getElementById("open").onclick = () => {
    const sheet = Object.assign(document.createElement("div"), { className: "sheet", role: "dialog", ariaLabel: "Stations" });
    sheet.innerHTML = "<h2>Stations</h2><button>Leeds</button>";
    document.body.append(sheet);
    if (!document.getElementById("field").style.height) sheet.prepend(document.getElementById("from"));
  }</script>`;

async function render(html: string, before?: (page: Page) => Promise<void>): Promise<Page> {
  if (!browser) throw new Error("no browser");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await before?.(page);
  await page.route("http://twins.test/**", (route) => route.fulfill({ contentType: "text/html", body: HEAD + html }));
  await page.goto("http://twins.test/");
  return page;
}

/** Opens the sheet, picks a station, and says what was found on the way. */
async function pick(taken: string): Promise<string[] | undefined> {
  let watched: Awaited<ReturnType<typeof watch>> | undefined;
  const page = await render(picker(taken), async (blank) => {
    watched = await watch(blank);
  });
  await page.getByRole("button", { name: "Choose a station" }).tap();
  await page.getByRole("button", { name: "Leeds" }).tap();
  const found = await watched?.found();
  await page.context().close();
  return found;
}

/** Mints a token from the foot of a list, which `also` does something to as the dialog opens, and says what was found. */
async function mint(also: string): Promise<string[]> {
  const page = await render(`<main id=list style="height:300px;overflow:auto"><p id=first style="width:fit-content;margin-left:auto">First token</p><div style="height:200px"></div><h2>Mint a token</h2><button id=mint>Mint</button><div style="height:300px"></div></main>
    <script>document.getElementById("mint").onclick = () => {
      const [list, first] = [document.getElementById("list"), document.getElementById("first")];
      ${also}
      document.body.append(Object.assign(document.createElement("div"), { className: "sheet", role: "dialog", ariaLabel: "Copy it now", innerHTML: "<button>Copy</button>" }));
    }</script>`);
  const watched = await watch(page);
  await page.getByRole("button", { name: "Mint" }).tap();
  await page.getByRole("button", { name: "Copy" }).tap();
  const found = await watched.found();
  await page.context().close();
  return found;
}

/** Types a word, with or without tapping the field first. */
async function type(focus: boolean): Promise<string[]> {
  const page = await render("<label for=q>Search</label><input id=q>");
  const watched = await watch(page);
  if (focus) await page.getByLabel("Search").tap();
  await page.keyboard.type("york");
  const found = await watched.found();
  await page.context().close();
  return found;
}

/** Opens a list above the screen, which either lands on it a moment later or stays there. */
async function list(lands: boolean): Promise<string[]> {
  const page = await render(`<button onclick="const box = Object.assign(document.createElement('div'), { role: 'listbox', textContent: 'Leeds', style: 'position:fixed;top:-900px;height:40px' }); document.body.append(box); ${lands ? "setTimeout(() => { box.style.top = '80px' }, 60)" : ""}">Open</button>`);
  const watched = await watch(page);
  await page.getByRole("button", { name: "Open" }).tap();
  await page.keyboard.press("ArrowDown");
  if (!lands) await page.getByRole("listbox").evaluate(() => new Promise((late) => setTimeout(late, 600)));
  const found = await watched.found();
  await page.context().close();
  return found;
}

describe.skipIf(browser === undefined)("the page checks", () => {
  afterAll(() => browser?.close());

  for (const [fault, [says, broken, fixed]] of Object.entries(TWINS)) {
    // admits: integration: only a browser lays the page out, and a check that has never been seen to fail may never fire.
    test.concurrent(`${fault} is found, and is not found once it is put right`, async () => {
      const wide = /figure|address/.test(fault) ? { width: 1024, height: 768 } : { width: 390, height: 844 };
      const [bad, good] = await Promise.all([render(broken), render(fixed)]);
      await Promise.all([bad.setViewportSize(wide), good.setViewportSize(wide)]);
      expect(await checkPage(bad)).toContainEqual(expect.stringContaining(says));
      expect(await checkPage(good)).toEqual([]);
      await Promise.all([bad.context().close(), good.context().close()]);
    }, SLOW);
  }

  // admits: integration: what a dialog does to the page behind it exists only between two real states of a browser.
  test.concurrent("a sheet that takes the field it was opened from is found, and one that leaves it alone is not", async () => {
    expect(await pick("")).toEqual([
      expect.stringContaining('after a tap on <button> "Choose a station": opening <div> "Stations" took away <input> "Station"'),
      expect.stringMatching(/opening <div> "Stations" moved <button> "Choose a station" by 0, -\d+px/),
    ]);
    expect(await pick("height:24px")).toEqual([]);
  }, SLOW);

  // admits: integration: why something moved, a dialog or the page's own news, shows only in the states either side of it.
  test.concurrent("a dialog that shifts the page is found, and a page that gained a row, scrolled its list or changed its words is not", async () => {
    expect(await mint('first.style.marginTop = "60px";')).toEqual([expect.stringMatching(/opening <div> "Copy it now" moved <p> "First token" by 0, \d+px/)]);
    expect(await mint('first.insertAdjacentHTML("beforebegin", "<p>Second token</p>");')).toEqual([]);
    expect(await mint("list.scrollTop = 40;")).toEqual([]);
    expect(await mint('first.textContent = "First of two tokens";')).toEqual([]);
  }, SLOW);

  // admits: integration: a list is laid out off the screen before it is placed, and a fast test acts while it is there.
  test.concurrent("a list still on its way to its place is not judged, and one left off the screen is", async () => {
    expect(await list(true)).toEqual([]);
    expect(await list(false)).toEqual([expect.stringContaining('opened off the screen: <div> "Leeds"')]);
  }, SLOW);

  // admits: integration: a check that waits for the page to be still never runs on a page that never is.
  test.concurrent("the rest of the page is checked while one part of it is moving", async () => {
    const page = await render(`<style>@keyframes go { to { transform: translateY(30px) } } i { display: block; animation: go 60s }</style><i>Loading</i>${ALERT.repeat(4)}`);
    expect(await checkPage(page)).toEqual([expect.stringContaining("the same sentence 4 times")]);
    await page.context().close();
  }, SLOW);

  // admits: integration: which element has the focus when a key arrives exists only in a browser.
  test.concurrent("letters typed with nothing focused are found, and letters typed into a field are not", async () => {
    expect(await type(false)).toContainEqual(expect.stringContaining('"y" was typed with nothing focused'));
    expect(await type(true)).toEqual([]);
  }, SLOW);

  // admits: integration: what a test leaves without a tap or a key is gone from the browser before the journey ends.
  test.concurrent("a page the test only passes through is checked before it is left", async () => {
    const page = await render("");
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: HEAD + (new URL(route.request().url()).pathname === "/plans" ? '<button style="border-radius:999px">Show all</button>' : "<h1>Billing</h1>") }));
    const watched = await watch(page);
    await page.goto("https://northwind.example/plans");
    await page.goto("https://northwind.example/billing");
    await page.reload();
    expect(await watched.found()).toEqual([expect.stringContaining("/plans, after the page opened: a pill (999px)")]);
    // The page `render` opened, the plans, and the billing page before and after its reload.
    expect(watched.states()).toBe(4);
    await page.context().close();
  }, SLOW);

  // admits: boundary-io: the pictures cross the browser's debugging protocol and the disk before anyone looks at them.
  test.concurrent("a picture is kept of each state, named for the step before it", async () => {
    const room = mkdtempSync(join(tmpdir(), "page-checks-"));
    const page = await render("<button>One</button> <button>Two</button>");
    const watched = await watch(page, { frames: room });
    await page.getByRole("button", { name: "One" }).tap();
    await page.getByRole("button", { name: "Two" }).tap();
    expect(await watched.found()).toEqual([]);
    expect(watched.states()).toBe(3);
    const shots = readdirSync(room).toSorted();
    expect(shots).toEqual(["001-the-page-opened.png", "002-a-tap-on-button-one.png", "003-a-tap-on-button-two.png"]);
    // The page, and none of the wider window it is painted in.
    for (const shot of shots) {
      const png = readFileSync(join(room, shot));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([390, 844]);
    }
    await page.context().close();
    rmSync(room, { recursive: true });
  }, SLOW);

  // admits: boundary-io: a run is filmed from one setting, and what lies below the screen is painted only when it is scrolled to.
  test.concurrent("one setting films each page of a run in a directory of its own, down to its foot, and leaves it where it was", async () => {
    const run = mkdtempSync(join(tmpdir(), "page-checks-"));
    const screens = '<section style="height:900px;background:#eee"><h2>Leeds</h2></section><section style="height:900px"><h2>York</h2></section><p>Garforth</p>';
    const pages = await Promise.all([render(screens), render(`<main style="height:100vh;overflow-y:auto">${screens}</main>`)]);
    process.env["UI_FRAMES"] = run;
    const starting = pages.map((page) => watch(page));
    delete process.env["UI_FRAMES"];
    for (const watched of await Promise.all(starting)) expect(await watched.found()).toEqual([]);
    expect(readdirSync(run).toSorted()).toEqual(["001-390x844", "002-390x844"]);
    for (const room of readdirSync(run)) {
      const shots = readdirSync(join(run, room)).toSorted();
      expect(shots).toEqual(["001-the-page-opened.png", "002-further-down-the-page.png", "003-further-down-the-page.png"]);
      expect(new Set(shots.map((shot) => Bun.hash(readFileSync(join(run, room, shot))))).size).toBe(3);
    }
    expect(await Promise.all(pages.map((page) => page.evaluate(() => scrollY + (document.querySelector("main")?.scrollTop ?? 0))))).toEqual([0, 0]);
    await Promise.all(pages.map((page) => page.context().close()));
    rmSync(run, { recursive: true });
  }, SLOW);
});

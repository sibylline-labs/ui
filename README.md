# Sibylline UI (`@sibylline-labs/ui`)

React components, design tokens and four switchable skins, on Tailwind CSS v4 and `@ui-sdk`. Contrast, layout and accessibility are proven in CI at four widths in every skin. MIT licensed.

## Use

```css
/* Your app's one stylesheet. It imports Tailwind. */
@import "@sibylline-labs/ui/tailwind.css";
```

```html
<html data-skin="gbr">
```

```tsx
import { Button, Combobox, Field } from "@sibylline-labs/ui";

<Field label="From" description="A station, or its three-letter code.">
  <Combobox options={stations} onValueChange={setFrom} />
</Field>
<Button variant="primary" onClick={search}>Find trains</Button>
```

## Components

| Group | Components |
|---|---|
| Actions and navigation | `Button` `CopyButton` `SegmentedControl` `Tabs` `NavHeader` `CommandPalette` `SkinSwitcher` `ArmedInterlock` |
| Fields | `Field` `Input` `Textarea` `Select` `Combobox` `Checkbox` `RadioGroup` `Switch` |
| Surfaces | `Card` `Band` `Banner` `Sheet` `Dialog` `Popover` `Disclosure` |
| Feedback and figures | `MetricStrip` `Badge` `Status` `Seal` `Ledger` `LedgerRow` `Toaster` `Tooltip` |

`Field` names the control inside it. A control on its own takes an `aria-label`.

`Button` takes `pending` when something outside its `onClick` owns the work (such as a form submission): it keeps keyboard focus, sets `aria-busy` and `data-pending`, and refuses a second press or submit.

`RadioGroup` is for long-row choices with optional descriptions, hints or custom `RadioGroupItem` rows; use `SegmentedControl` for a few short labels in one line.

`Sheet` is modal by default; pass `modal={false}` for a panel beside the page with no scrim, focus trap or scroll lock.

`NavHeader` draws plain `<a>` links by default; pass `renderLink` to use a router's link component, and mark secondary items `quiet: true`.

`SkinSwitcher` sets `data-skin` and saves it. Put `SKIN_BOOT_SCRIPT` in an inline script in `<head>`, so that a saved skin, or one in `?skin=`, applies, and is saved, before the first paint. An app that offers only some skins passes the same list to `SkinSwitcher`'s `skins` and to `skinBootScript(allowed)`, and the others are refused.

### The head

`documentMeta` gives TanStack Start's `head()` the tags a page is easily shipped without: the social card, the canonical address, the viewport and the icons. What a shared link cannot do without is required, so leaving it out is a type error.

```tsx
import { documentMeta } from "@sibylline-labs/ui";

export const Route = createRootRoute({
  head: () => {
    const { meta, links } = documentMeta({
      title: "Trains to York",
      description: "Every train, with its price.",
      url: "https://trains.example/",
      image: "https://trains.example/og-image.png", // 1200 by 630
      imageAlt: "A departure board",
      siteName: "Trains",
      iconSvg: "/icon.svg",
    });
    return { meta, links: [{ rel: "stylesheet", href: appCss }, ...links] };
  },
});
```

Call it in one route of a page's chain. The router keeps the `links` of a route and of its parents, so calling it in both gives the page two canonical addresses.

### Command palette

Mount one palette near the root, beside `Toaster`. ⌘K or Ctrl+K opens it, and any part of the app gives it commands:

```tsx
import { CommandPalette, CommandPaletteTrigger, palette, Toaster, useCommandContext, useCommands } from "@sibylline-labs/ui";

const COMMANDS = [
  { id: "wallet", label: "Open wallet", group: "Go to", shortcut: "mod+e", onSelect: () => navigate("/wallet") },
  { id: "station", label: "Departures from", group: "Trains", items: () => fetchStations() }, // a page of its own
];

function App() {
  useCommands("app", COMMANDS);
  return <><CommandPaletteTrigger /><Routes /><CommandPalette storageKey={`trains:${account.id}`} /><Toaster /></>;
}

function Booking({ booking }) {
  useCommandContext({ scope: "bookings", focus: useMemo(() => ({ kind: "booking", id: booking.id, title: booking.route }), [booking]) });
}
```

Where an app and a page inside it give a command the same `id`, or both name a scope, the page's stands. `palette` is the same palette from outside React: `palette.open()`, `palette.open("station")`, `palette.togglePin("wallet")`.

| Key | Does |
|---|---|
| ⌘K | Opens the palette, over a dialog too, and inside it opens and shuts the Action Panel of the highlighted command |
| ↵, ⇧↵ | Runs `onSelect`, or `onSecondarySelect` |
| ⌘⇧P, ⌘⇧C | Pins the command, and copies its `copyText` or `cliCommand` |
| ⌫ in an empty search | Goes back a page, to what was typed there |
| Esc | Empties the search, then goes back a page, then closes. In the Action Panel it answers the panel first |

The Action Panel has every one of these, for a phone and for a browser that keeps a key to itself, as Firefox does ⌘⇧P.

With nothing typed, commands with `focusMatch` come first while something is in focus. Then come the pins, those whose `scope` is this page, the five used most of late, and the rest by `group`. A search ranks all of them by how well they match, and lifts the same ones. A use counts half as much after 72 hours. The Action Panel resets the ranking of one command or of all of them, and a pin stays until it is taken out.

Pins and ranking are kept in `localStorage` under `storageKey`, for the last 250 commands used. Where storage is blocked they last as long as the page. A command's `id` is what they are kept by, so give it one that stays the same.

`onSelect` may return a promise. The command shows that it is working and does not start twice. When it is done the palette closes, unless you have gone on to something else in it. When it fails its row says so, or a toast if you have left, and the error goes to `reportError`. The palette gives the focus back as it closes, so a command that moves it does so in a `setTimeout`. `actions` adds your own entries to the Action Panel, `keepOpen` leaves the palette open afterwards, and `labels` replaces its words. Copying is confirmed by a toast.

### Phones

Give the page this viewport, which `documentMeta` includes:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content" />
```

With it, Chrome on Android resizes the page for the keyboard, so whatever is fixed to the foot of your page stays above the keys. Safari ignores it and lays the keyboard over the page. The components measure what is left in both.

On a touch screen up to 640px wide, `Combobox` opens a picker that fills the screen above the keyboard, with the search focused. Its heading is `title`, else the `aria-label`, else the label of the `Field` around it. `closeLabel` and `clearLabel` name its two buttons. The field keeps its place on the page, as a button, while the picker is open. `CommandPalette` fills the screen in the same way.

### Copy the source instead

Add the registry to your `components.json`, then install by name:

```json
{ "registries": { "@sibylline-labs": "https://ui.sibylline.group/r/{name}.json" } }
```

```bash
bunx shadcn add @sibylline-labs/combobox
```

The tokens come with it, in `styles/sibylline-tokens.css` at the root of your project. Import them after Tailwind, and remove the `:root`, `.dark` and `@theme inline` blocks that shadcn wrote, because these tokens take their place:

```css
@import "@ui-sdk/core/layer.css";
@import "tailwindcss";
@import "../../styles/sibylline-tokens.css"; /* from src/styles */
```

The faces come from `bunx shadcn add @sibylline-labs/fonts`, which writes `styles/sibylline-fonts.css` with the three OFL faces inside it. Import it after the tokens. A page whose `font-src` is `'self'` without `data:` needs the files served from its own origin instead.

| Skin | Character | Corners |
|---|---|---|
| `sibylline` (default) | Warm paper, black ink, lime actions, Playfair Display | 2 to 10px |
| `fluid` | The same palette for money: a teal masthead and forest selections | 2 to 10px |
| `gbr` | British station signage: cream, rail blue, flame red | 2px |
| `govuk` | After GOV.UK Frontend: green button on a hard shadow, yellow focus | 0 |

The `govuk` skin is a study. It carries no crown, crest or GDS Transport, and must not be used to pass a service off as GOV.UK.

## Registers

A register is a ground with the text, lines, actions and status colours that are legible on it. Put its class on an element and everything inside follows, so nothing needs a `dark:` variant.

`reg-paper` · `reg-bone` · `reg-band` (also `reg-teal`) · `reg-night` · `reg-masthead`

`data-theme="dark"` on `<html>` puts the page on the register its skin names as `dark`: `band`, the deep teal, for `sibylline`, and `night` for the rest. `"system"` follows the device. The `govuk` night register is light, as GOV.UK has no dark mode.

## Entry points

| Import | Gives |
|---|---|
| `@sibylline-labs/ui` | The components, `documentMeta`, `cn`, the skin state, the tokens and the font loader |
| `@sibylline-labs/ui/data-table` | `DataTable`, for a list of records: it sorts, searches, filters, pages, selects and opens rows. Needs `@tanstack/react-table`. The plain `Table` parts are in the main entry |
| `@sibylline-labs/ui/tokens` | `skins`, `palettes`, `contrastProofs`, `tokensCss` and the scales, as typed data |
| `@sibylline-labs/ui/tailwind.css` | Everything a Tailwind page needs |
| `@sibylline-labs/ui/styles.css` | The same without Tailwind |
| `@sibylline-labs/ui/inline` | One skin's CSS and fonts as text, for a card in a single HTML file. Build time only, no dependencies |
| `@sibylline-labs/ui/fonts` | `loadFaces`, which the card calls in the browser |
| `@sibylline-labs/ui/testing` | `watch` and `checkPage`, which find what looks broken in a Playwright test. Needs `playwright-core` |
| `@sibylline-labs/ui/rules/no-pill-controls.yml` | `ast-grep` rules banning pill-shaped controls (`.tsx`, `.ts`, `.css`) |
| `@sibylline-labs/ui/rules/no-off-system-styles.yml` | `ast-grep` rules banning `dark:` variants, raw/arbitrary colours, and cleared Tailwind default scales |

```ts
import { cardStyles, faceBlocks } from "@sibylline-labs/ui/inline";

const html = `<style>${await cardStyles("fluid")}</style>${await faceBlocks("fluid")}`;
```

## Page checks

Call `watch` once in a Playwright test, before the page loads. It checks every state the journey passes through: after each tap and each key press, before the test goes to another page, and again at the end.

```ts
import { watch } from "@sibylline-labs/ui/testing";

const watched = await watch(page);
await page.goto(url);
// the journey, written as usual
expect(await watched.found()).toEqual([]);
```

| It finds | For example |
|---|---|
| Something behind a dialog, list or menu that moved or went missing when it opened | `/plan, after a tap on <button> "From": opening <div> "Stations" took away <input> "Station"` |
| A page wider than the screen, or content off it | `the page scrolls sideways: 640 > 390` |
| Text or controls lying across one another | `overlap: <dd> "https://example.com/…" and <dd> "Harness"` |
| A label wider than its control, text cut short with no ellipsis, a word cut in two, a pill | `a word is broken across lines: "Sibylline" in <h1> "Sibylline"` |
| One cell of a row that starts its text elsewhere, figures off one baseline, unequal segments | `uneven inset across a row: 20, 0, 20px from <p> "Filed 440"` |
| Fields side by side whose labels or controls are not level, or a button not level with its field | `fields off one line: <label> "Token name" and <label> "Team", labels 0px apart, controls 24px` |
| A table whose heading is not over its column, or where one gap takes all the spare width | `one gap takes the spare width of a table: 477px after <th> "Subject"` |
| One long sentence three or more times | `the same sentence 4 times: "This account could not be read, because"` |
| A page that scrolls well past its content | `the page runs 556px past its last content` |
| Letters typed with nothing focused | `"y" was typed with nothing focused` |

- `maxRadius` reports any corner larger than it. Without it, only a fully rounded box counts as a pill.
- `frames` names a directory for a picture of each state, and of the rest of the page once the journey ends. It needs Chromium.
- `UI_FRAMES=<directory>` does the same for every watched page of a test run, with no change to the tests.
- `checkPage(page)` checks one state, for a test that has no journey.
- What is moving, fading or leaving (`data-ending-style`) is left out. The rest of the page is still checked.
- Text is judged by what shows of it: a line cut short with an ellipsis stops there, and a borderless button is only its label and its icon.

It measures, so it cannot tell you that a page is dull, that a button is missing, or that a line is two pixels too long. Look at the page as well.

## Contrast

`contrastProofs(skin)` computes every text colour on every surface (4.5:1), every control label and notice on its fill (4.5:1), field borders and focus rings (3:1), and secondary button separation from every surface (1.2:1 via fill or border). CI fails when a pair is short.

Two things are outside the 3:1 edge bar. A button's fill or secondary outline may sit closer to the page (still at least 1.2:1, so it never blends in), because its label identifies it. Hairlines are decoration.

## Lint rules

`@sibylline-labs/ui` ships its `ast-grep` rules under `dist/rules/` (`no-pill-controls.yml` and `no-off-system-styles.yml`). Point your app's `sgconfig.yml` at the installed package with no local rule copy:

```yaml
ruleDirs:
  - node_modules/@sibylline-labs/ui/dist/rules
```

Then run `ast-grep scan` in CI. The rules scan `apps/`, `packages/` and `src/` (`.tsx`, `.ts`, `.css`) while ignoring `dist/`, `node_modules/` and test files, and fail on pill-shaped controls, `dark:` variants, raw or arbitrary colour literals, and cleared Tailwind default scales. Add `- rules` alongside it if your repo keeps its own `ast-grep` rules.

## Develop

```bash
bun install --frozen-lockfile
bun run dev   # the showcase
bun run ci    # every gate
```

The browser gate in `apps/registry/test/layout.test.ts` opens the showcase in Google Chrome at 375, 768, 1024 and 1280px in all four skins. It fails on anything the [page checks](#page-checks) find, in any state a journey passes through, and on any axe-core WCAG 2.2 AA violation. `page-checks.test.ts` holds each check to a small page that has the fault and the same page put right. `UI_SHOTS=<directory>` also writes the screenshots.

Static `ast-grep` rules in `rules/` (`no-pill-controls.yml`, `no-off-system-styles.yml`) fail `bun run ci` on pill-shaped controls, `dark:` variants, raw or arbitrary colour literals outside `packages/ui/src/tokens/skins/`, and cleared Tailwind default scales.

To add a component: write it in `packages/ui/src/components/`, describe it in `apps/registry/scripts/registry.ts`, and show it in a `<Specimen>`. The build or the gate fails if one is missed.

`bun apps/registry/scripts/brand.ts` redraws the showcase's icons and social card from the tokens. Look at the files before you commit them.

Fonts are self-hosted under the SIL Open Font License. See [`packages/ui/src/fonts/README.md`](packages/ui/src/fonts/README.md).

## Release

Deploy the showcase and registry to `ui.sibylline.group` with the `cf` CLI. The account is chosen at run time and is never committed:

```bash
CLOUDFLARE_ACCOUNT_ID=<32-hex-id> bun scripts/deploy.ts            # build, deploy, then smoke the live domain
CLOUDFLARE_ACCOUNT_ID=<32-hex-id> bun scripts/deploy.ts --dry-run  # build and validate only
bun scripts/deploy.ts --smoke-only                                 # only check the live domain
```

Publish the package by pushing a `v*` tag. `.github/workflows/release.yml` runs the gates, then publishes `@sibylline-labs/ui` to npm through trusted publishing (OIDC), with no stored token. A tag with a hyphen (`v0.2.0-rc.1`) publishes under the `next` dist-tag.

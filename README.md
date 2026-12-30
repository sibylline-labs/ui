# Sibylline UI (`@sibylline-labs/ui`)

React components, design tokens and four switchable skins, on Tailwind CSS v4 and `@ui-sdk`. Contrast, layout and accessibility are proven in CI at three widths in every skin. MIT licensed.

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
| Actions and navigation | `Button` `CopyButton` `SegmentedControl` `Tabs` `NavHeader` `SkinSwitcher` `ArmedInterlock` |
| Fields | `Field` `Input` `Textarea` `Select` `Combobox` `Checkbox` `Switch` |
| Surfaces | `Card` `Band` `Banner` `Sheet` `Dialog` `Disclosure` |
| Feedback and figures | `MetricStrip` `Badge` `Status` `Seal` `Ledger` `LedgerRow` `Toaster` |

`Field` names the control inside it. A control on its own takes an `aria-label`.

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

### Phones

Give the page this viewport, which `documentMeta` includes:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content" />
```

With it, Chrome on Android resizes the page for the keyboard, so whatever is fixed to the foot of your page stays above the keys. Safari ignores it and lays the keyboard over the page. The components measure what is left in both.

On a touch screen up to 640px wide, `Combobox` opens a picker that fills the screen above the keyboard, with the search focused. Its heading is `title`, else the `aria-label`, else the label of the `Field` around it. `closeLabel` and `clearLabel` name its two buttons. The field keeps its place on the page, as a button, while the picker is open.

### Copy the source instead

Add the registry to your `components.json`, then install by name:

```json
{ "registries": { "@sibylline": "https://ui.sibylline.group/r/{name}.json" } }
```

```bash
bunx shadcn add @sibylline/combobox
```

The tokens come with it, in `styles/sibylline-tokens.css` at the root of your project. Import them after Tailwind, and remove the `:root`, `.dark` and `@theme inline` blocks that shadcn wrote, because these tokens take their place:

```css
@import "@ui-sdk/core/layer.css";
@import "tailwindcss";
@import "../../styles/sibylline-tokens.css"; /* from src/styles */
```

The faces come from `bunx shadcn add @sibylline/fonts`, which writes `styles/sibylline-fonts.css` with the three OFL faces inside it. Import it after the tokens. A page whose `font-src` is `'self'` without `data:` needs the files served from its own origin instead.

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

`data-theme="dark"` on `<html>` applies the skin's night register to the page, and `"system"` follows the device. The `govuk` night register is light, as GOV.UK has no dark mode.

## Entry points

| Import | Gives |
|---|---|
| `@sibylline-labs/ui` | The components, `documentMeta`, `cn`, the skin state, the tokens and the font loader |
| `@sibylline-labs/ui/tokens` | `skins`, `contrastProofs`, `tokensCss` and the scales, as typed data |
| `@sibylline-labs/ui/tailwind.css` | Everything a Tailwind page needs |
| `@sibylline-labs/ui/styles.css` | The same without Tailwind |
| `@sibylline-labs/ui/inline` | One skin's CSS and fonts as text, for a card in a single HTML file. Build time only, no dependencies |
| `@sibylline-labs/ui/fonts` | `loadFaces`, which the card calls in the browser |

```ts
import { cardStyles, faceBlocks } from "@sibylline-labs/ui/inline";

const html = `<style>${await cardStyles("fluid")}</style>${await faceBlocks("fluid")}`;
```

## Contrast

`contrastProofs(skin)` computes every text colour on every surface (4.5:1), every control label and notice on its fill (4.5:1), and field borders and focus rings (3:1). CI fails when a pair is short.

Two things are outside it. A button's fill may sit close to the page, because its label identifies it. Hairlines are decoration.

## Develop

```bash
bun install --frozen-lockfile
bun run dev   # the showcase
bun run ci    # every gate
```

The browser gate in `apps/registry/test/layout.test.ts` opens the showcase in Google Chrome at 375, 768, 1024 and 1280px in all four skins. It fails on sideways scroll, overlap, figures off one baseline, wrapped segments, a word cut across two lines, pill corners and any axe-core WCAG 2.2 AA violation. `UI_SHOTS=<directory>` also writes the screenshots.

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

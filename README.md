# Sibylline UI (`@sibylline-labs/ui`)

Design tokens and four switchable skins for Tailwind CSS v4 and `@ui-sdk`, with contrast proofs in CI and a shadcn registry. MIT licensed.

## Use

```css
/* Your app's one stylesheet. It imports Tailwind. */
@import "@sibylline-labs/ui/tailwind.css";
```

```html
<html data-skin="gbr">
```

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
| `@sibylline-labs/ui` | `cn`, the tokens and the font loader |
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

`contrastProofs(skin)` computes every text colour on every surface (4.5:1), every control label on its fill (4.5:1), and field borders and focus rings (3:1). CI fails when a pair is short.

Two things are outside it. A button's fill may sit close to the page, because its label identifies it. Hairlines are decoration.

## Develop

```bash
bun install --frozen-lockfile
bun run dev   # the showcase
bun run ci    # every gate
```

Fonts are self-hosted under the SIL Open Font License. See [`packages/ui/src/fonts/README.md`](packages/ui/src/fonts/README.md).

# CLAUDE.md: Agent Contributor Guide (`sibylline-labs/ui`)

Sibylline UI is a **public, MIT-licensed** design system: React components, typed tokens, four skins, and a shadcn registry on Cloudflare Workers. It is built on `@ui-sdk/core`, `@ui-sdk/react` and Tailwind CSS v4.

## Layout

| Path | Holds |
|---|---|
| `packages/ui/src/components/` | One file per component. Each is exported, and is one registry item |
| `packages/ui/src/tokens/skins/` | One file per skin. The only place a raw colour may be written |
| `packages/ui/src/tokens/css.ts` | Turns the skins into `tokens.gen.css` and `theme.gen.css` |
| `packages/ui/src/tokens/proofs.ts` | The contrast pairs every skin must hold |
| `packages/ui/src/inline.ts` | `@sibylline-labs/ui/inline`, for single-file cards |
| `packages/ui/src/testing.ts` | `@sibylline-labs/ui/testing`, the page checks that apps run in their browser tests |
| `apps/registry/` | The Worker: the showcase at `/` and the registry at `/r/{name}.json` |
| `apps/registry/scripts/registry.ts` | Turns the component sources into registry items |
| `apps/registry/test/layout.test.ts` | The browser gate: four widths, four skins, axe-core |
| `apps/registry/test/page-checks.test.ts` | Each page check against a broken page and the same page put right. A new check needs both |
| `rules/`, `rule-tests/` | ast-grep rules and their cases |

## Strict Rules

1. **Public repo hygiene:** Never put private tracker keys, internal URLs, account IDs or planning directories into commits, code, comments or PR bodies.
2. **No pills:** Buttons, tabs, segmented controls, badges and nav toggles take a radius token (`rounded-xs`, `-sm`, `-md`, `-lg`, `-sheet`). `rules/no-pill-controls.yml` fails the build. A round mark is a square element with `rounded-[50%]`.
3. **Names, not values:** Components read token names. They never name a skin, write a raw colour, use `dark:`, or use cleared Tailwind default scales. `rules/no-off-system-styles.yml` fails the build.
4. **Edit tokens, not generated CSS:** After changing a token run `bun run build` and commit the `*.gen.css` files.
5. **Contrast is proven:** A new text colour or control pair goes into `proofs.ts`. Fix a failing value. Never lower a threshold.
6. **Pragma 2.0 only:** Architecture lives in `pragma.ts` files. Never add a YAML manifest.
7. **Cloudflare `cf` CLI only:** Use `cloudflare.config.ts` and `cf`. Never add `wrangler` or its config.
8. **Supply-chain hardening:** Never weaken `.npmrc` or `bunfig.toml`.

## Verification

```bash
bun run ci
```

It needs [Bun](https://bun.sh), Node 22.19 or later, [ast-grep](https://ast-grep.github.io) and Google Chrome. Look at the page as well: `UI_SHOTS=data/scratch/shots bun test apps/registry/test/layout.test.ts` writes a screenshot of every state.

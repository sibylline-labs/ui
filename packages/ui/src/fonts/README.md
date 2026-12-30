# Faces

Three families under the SIL Open Font License 1.1. Each licence is beside its files.

| File | Source | Changed |
|---|---|---|
| `playfair-display-latin.woff2` | Playfair Display variable, latin | No. Its licence reserves the name, so a trimmed copy could not be called Playfair Display. |
| `playfair-display-latin-italic.woff2` | Playfair Display variable italic, latin | No, for the same reason. |
| `dm-sans-latin-400-600.woff2` | DM Sans variable, latin | Weight axis cut to 400 to 600. |
| `jetbrains-mono-latin-400-500.woff2` | `@fontsource-variable/jetbrains-mono@5.3.0` | Weight axis cut to 400 to 500, and ligatures dropped so a command is shown as it is typed. |

`faces.css` declares the files for a page, `index.ts` lists them for a single-file card, and `fallback.css` stretches a system
face to the same metrics, so nothing moves when they arrive.

The `govuk` skin embeds no face. GDS Transport is licensed only for services on GOV.UK, so that skin uses Arial, as GOV.UK
Frontend does elsewhere.

import type { Option } from "./control.ts";

export interface SearchOption<Value extends string = string> extends Option<Value> {
  /** Other words that find it, as well as its name would. They are not shown. */
  readonly keywords?: string;
}

/** What the field shows once an option is chosen. */
export const optionText = ({ label, hint }: SearchOption): string => (hint === undefined ? label : `${label} (${hint})`);

/** 0 for its code typed in full, 1 for the start of its name or of a keyword, 2 for the start of a later word, 3 for anywhere, or none. */
function rank({ label, hint, keywords }: SearchOption, query: string): number {
  const name = label.toLowerCase();
  if (hint?.toLowerCase() === query) return 0;
  if (name.startsWith(query) || (keywords !== undefined && keywords !== "" && ` ${keywords}`.toLowerCase().includes(` ${query}`))) return 1;
  if (name.includes(` ${query}`)) return 2;
  return `${name} ${hint ?? ""} ${keywords ?? ""}`.toLowerCase().includes(query) ? 3 : Number.POSITIVE_INFINITY;
}

/**
 * The options a query finds, best first and otherwise in their own order. A field that still shows a chosen option has not
 * been searched, so it finds all of them.
 */
export function matchOptions<Value extends string>(options: readonly SearchOption<Value>[], typed: string): readonly SearchOption<Value>[] {
  const query = typed.trim().toLowerCase();
  if (query === "" || options.some((option) => optionText(option).toLowerCase() === query)) return options;
  return options
    .map((option) => ({ option, at: rank(option, query) }))
    .filter(({ at }) => Number.isFinite(at))
    .toSorted((a, b) => a.at - b.at)
    .map(({ option }) => option);
}

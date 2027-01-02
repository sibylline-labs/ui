/** Small sentence and identifier helpers shared by the graph lab. Pure. */
import type { LabNode } from "./model.ts";
import type { GraphIndex } from "./scene.ts";

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nameOf = (idx: GraphIndex, id: string) => idx.nodes.get(id)?.name ?? id;
export const list = (names: readonly string[], max = 4) =>
  names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} and ${names.length - max} more`;

/**
 * Formats a node label qualified by its owner (`owner/name`), avoiding a duplicated prefix
 * when `name` already starts with `owner/` (case-insensitively on the `/` boundary), equals
 * `owner`, or when `owner` is blank.
 */
export function ownedName(node: Pick<LabNode, "owner" | "name">): string {
  const owner = node.owner.trim();
  const name = node.name.trim();
  if (owner === "" || name === "") return name || owner;
  const lowerName = name.toLowerCase();
  const lowerOwner = owner.toLowerCase();
  if (lowerName === lowerOwner || lowerName.startsWith(`${lowerOwner}/`)) return name;
  return `${owner}/${name}`;
}

const BREAK_DELIMITER_RE = /(?<=[^\s_/:])([_]+|:\/+|\/+|:(?=[^\d\s_/:]))(?=[^\s_/:])/g;
const MULTI_WORD_TOKEN_MIN = 16;

function splitIdentifierRun(run: string): readonly string[] {
  const parts: string[] = [];
  let last = 0;
  for (const match of run.matchAll(BREAK_DELIMITER_RE)) {
    const end = (match.index ?? 0) + match[0].length;
    parts.push(run.slice(last, end));
    last = end;
  }
  if (last === 0) return [run];
  if (last < run.length) parts.push(run.slice(last));
  return parts;
}

/**
 * Splits identifier strings into delimiter-suffixed segments for `<wbr />` soft line breaks.
 *
 * Standalone identifiers (no whitespace) split after every internal `_`, `/`, or non-numeric `:`.
 * Multi-word text splits only long tokens (`>= 16` chars) so short prose identifiers remain intact
 * while long embedded identifiers wrap cleanly at token boundaries instead of breaking mid-word.
 */
export function splitBreakable(text: string): readonly string[] {
  if (text === "") return [""];
  if (!/\s/.test(text)) return splitIdentifierRun(text);

  const segments: string[] = [];
  let buffer = "";
  for (const piece of text.split(/(\s+)/)) {
    if (piece === "") continue;
    if (!/\s/.test(piece) && piece.length >= MULTI_WORD_TOKEN_MIN) {
      const sub = splitIdentifierRun(piece);
      if (sub.length > 1) {
        segments.push(buffer + (sub[0] ?? ""));
        for (let i = 1; i < sub.length - 1; i += 1) {
          segments.push(sub[i] ?? "");
        }
        buffer = sub[sub.length - 1] ?? "";
        continue;
      }
    }
    buffer += piece;
  }
  if (buffer !== "" || segments.length === 0) segments.push(buffer);
  return segments;
}

/** Small sentence helpers shared by the graph lab's question modules. Pure. */
import type { GraphIndex } from "./scene.ts";

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nameOf = (idx: GraphIndex, id: string) => idx.nodes.get(id)?.name ?? id;
export const list = (names: readonly string[], max = 4) =>
  names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} and ${names.length - max} more`;

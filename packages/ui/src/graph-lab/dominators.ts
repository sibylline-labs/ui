/**
 * What a single failure strands, for every node and seam at once. Removing one node or cutting one
 * seam strands exactly the nodes it dominates from the root, so one dominator tree per walk direction
 * answers every removal.
 */
import type { Reach } from "./scene.ts";

export type Stranded = {
  /** Node id to the nodes reached only through it, in `order`. The root and unreached nodes have no entry. */
  readonly byNode: ReadonlyMap<string, readonly string[]>;
  /** Seam id to the nodes reached only through it, in `order`. */
  readonly byEdge: ReadonlyMap<string, readonly string[]>;
};

/** Immediate dominators of every node reachable from `root` in `succ` (Cooper, Harvey and Kennedy). */
function immediateDominators(succ: readonly (readonly number[])[], root: number): Int32Array {
  const n = succ.length;
  const post = new Int32Array(n).fill(-1);
  const order: number[] = [];
  const state = new Uint8Array(n);
  const stack: { v: number; next: number }[] = [{ v: root, next: 0 }];
  state[root] = 1;
  while (stack.length > 0) {
    const top = stack[stack.length - 1] as { v: number; next: number };
    const out = succ[top.v] as readonly number[];
    if (top.next < out.length) {
      const w = out[top.next++] as number;
      if (state[w] === 0) {
        state[w] = 1;
        stack.push({ v: w, next: 0 });
      }
    } else {
      post[top.v] = order.length;
      order.push(top.v);
      stack.pop();
    }
  }
  const preds: number[][] = Array.from({ length: n }, () => []);
  for (const v of order) for (const w of succ[v] as readonly number[]) (preds[w] as number[]).push(v);
  const idom = new Int32Array(n).fill(-1);
  idom[root] = root;
  const intersect = (a: number, b: number): number => {
    let x = a;
    let y = b;
    while (x !== y) {
      while ((post[x] as number) < (post[y] as number)) x = idom[x] as number;
      while ((post[y] as number) < (post[x] as number)) y = idom[y] as number;
    }
    return x;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = order.length - 1; i >= 0; i--) {
      const v = order[i] as number;
      if (v === root) continue;
      let next = -1;
      for (const p of preds[v] as number[]) {
        if ((idom[p] as number) === -1) continue;
        next = next === -1 ? p : intersect(p, next);
      }
      if (next !== idom[v]) {
        idom[v] = next;
        changed = true;
      }
    }
  }
  return idom;
}

export function strandedBy(reach: Reach, order: Iterable<string>): Stranded {
  const root = reach.query.root;
  if (root === null) return { byNode: new Map(), byEdge: new Map() };
  const ids = [...reach.depth.keys()];
  const at = new Map(ids.map((id, i) => [id, i]));
  const V = ids.length;
  const E = reach.edges.length;
  const rootAt = at.get(root) as number;

  const steps = reach.query.dir === "both" ? (["out", "in"] as const) : ([reach.query.dir] as const);
  const idoms = steps.map((step) => {
    const succ: number[][] = Array.from({ length: V + E }, () => []);
    reach.edges.forEach((e, k) => {
      const a = at.get(step === "out" ? e.from : e.to);
      const b = at.get(step === "out" ? e.to : e.from);
      if (a === undefined || b === undefined) return;
      (succ[a] as number[]).push(V + k);
      (succ[V + k] as number[]).push(b);
    });
    return immediateDominators(succ, rootAt);
  });

  const byNode = new Map<string, string[]>();
  const byEdge = new Map<string, string[]>();
  const strand = (dominator: number, id: string) => {
    if (dominator === rootAt) return;
    const into = dominator < V ? byNode : byEdge;
    const key = dominator < V ? (ids[dominator] as string) : (reach.edges[dominator - V]?.id as string);
    const list = into.get(key);
    if (list === undefined) into.set(key, [id]);
    else list.push(id);
  };

  for (const id of order) {
    const n = at.get(id);
    if (n === undefined || n === rootAt) continue;
    const reaching: Set<number>[] = [];
    for (const idom of idoms) {
      if (idom[n] === -1) continue;
      const chain = new Set<number>();
      for (let d = idom[n] as number; ; d = idom[d] as number) {
        chain.add(d);
        if (d === rootAt) break;
      }
      reaching.push(chain);
    }
    const [first, ...rest] = reaching;
    if (first === undefined) continue;
    for (const d of first) if (rest.every((chain) => chain.has(d))) strand(d, id);
  }
  return { byNode, byEdge };
}

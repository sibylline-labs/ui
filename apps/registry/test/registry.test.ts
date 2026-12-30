import { expect, test } from "bun:test";
import { registryResponse } from "../src/registry.ts";

const get = (path: string, method = "GET") => registryResponse(new Request(`https://ui.test${path}`, { method }));

async function item(name: string) {
  const reply = get(`/r/${name}.json`);
  if (!reply) throw new Error(`the registry left ${name} to the showcase`);
  expect(reply.headers.get("access-control-allow-origin")).toBe("*");
  return reply.json();
}

// admits: integration: the index and the item route are separate paths, and a listed item that 404s breaks `shadcn add`.
test("every listed item is served to any origin with its file", async () => {
  const index = await item("registry");
  expect(index.items.length).toBeGreaterThan(4);
  for (const { name } of index.items) {
    const { files } = await item(name);
    expect(files[0].content).toContain("@theme");
  }
});

// admits: algorithmic: the prefix decides between two handlers, and a slip would hide the showcase or leak its HTML as an item.
test("only /r/ is the registry's", () => {
  expect(get("/")).toBeUndefined();
  expect(get("/register")).toBeUndefined();
  expect(get("/r/none.json")?.status).toBe(404);
  expect(get("/r/tokens.json", "OPTIONS")?.status).toBe(204);
  expect(get("/r/tokens.json", "POST")?.status).toBe(405);
});

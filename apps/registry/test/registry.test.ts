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
    expect(files[0].content.length).toBeGreaterThan(100);
  }
  expect((await item("tokens")).files[0].content).toContain("@theme");
});

// admits: integration: an item is source with its imports rewritten, and one that is missed only fails in the reader's app.
test("an item asks only for what its app can reach", async () => {
  const { items } = await item("registry");
  const paths = items.map((one: { files: { path: string }[] }) => one.files[0]?.path.replace(/\.tsx?$/, ""));
  for (const { name, type } of items.filter((one: { type: string }) => one.type !== "registry:file")) {
    const { files: [file], registryDependencies = [] } = await item(name);
    const imported = [...file.content.matchAll(/from "([^"]+)"/g)].map(([, specifier]) => specifier ?? "");
    expect(imported.filter((specifier) => specifier.startsWith("."))).toEqual([]);
    for (const specifier of imported.filter((one) => one.startsWith("@/"))) {
      expect(paths).toContain(specifier.slice(2));
      expect(registryDependencies).toContain(`https://ui.sibylline.group/r/${specifier.split("/").at(-1)}.json`);
    }
    if (type === "registry:ui") expect(registryDependencies).toContain("https://ui.sibylline.group/r/tokens.json");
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

// admits: integration: a font item that ships a face without its bytes or licence only fails as a system fallback in the reader's app.
test("the fonts item carries every face's bytes and each licence", async () => {
  const { files: [file] } = await item("fonts");
  expect(file.target).toBe("~/styles/sibylline-fonts.css");
  for (const family of ["DM Sans", "Playfair Display", "JetBrains Mono"]) {
    expect(file.content).toContain(`font-family: "${family}";`);
    expect(file.content).toContain(`font-family: "${family} Fallback";`);
  }
  expect(file.content.match(/url\("data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}"\)/g)).toHaveLength(4);
  expect(file.content).toContain("SIL OPEN FONT LICENSE Version 1.1");
  expect(file.content).not.toMatch(/url\("(?!data:)/);
});

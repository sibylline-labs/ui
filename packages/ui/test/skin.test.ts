import { expect, test } from "bun:test";
import { SKIN_BOOT_SCRIPT, skinBootScript } from "../src/skin.ts";

/** Runs the head script against a page at `search`, with the given storage, and returns what it did. */
function boot(script: string, search: string, saved: string | null, blocked = false) {
  const root = { dataset: {} as Record<string, string> };
  const store = new Map<string, string>(saved === null ? [] : [["sibylline-ui:skin", saved]]);
  const storage = {
    getItem: (key: string) => {
      if (blocked) throw new Error("blocked");
      return store.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (blocked) throw new Error("blocked");
      store.set(key, value);
    },
  };
  new Function("location", "localStorage", "document", script)({ search }, storage, { documentElement: root });
  return { applied: root.dataset["skin"], saved: store.get("sibylline-ui:skin") };
}

// admits: algorithmic: the script is a string run before any module, so only executing it shows what it applies and saves.
test("a skin in the address is applied and saved", () => {
  expect(boot(SKIN_BOOT_SCRIPT, "?skin=gbr", null)).toEqual({ applied: "gbr", saved: "gbr" });
  expect(boot(SKIN_BOOT_SCRIPT, "?skin=gbr", "fluid")).toEqual({ applied: "gbr", saved: "gbr" });
});

// admits: algorithmic: the saved skin is the fallback, and a bad or blocked store must never throw out of the head.
test("a saved skin is used when the address names none, and a blocked store is survived", () => {
  expect(boot(SKIN_BOOT_SCRIPT, "", "fluid")).toEqual({ applied: "fluid", saved: "fluid" });
  expect(boot(SKIN_BOOT_SCRIPT, "?skin=nonsense", "fluid")).toEqual({ applied: "fluid", saved: "fluid" });
  expect(boot(SKIN_BOOT_SCRIPT, "?skin=gbr", null, true)).toEqual({ applied: "gbr", saved: undefined });
  expect(boot(SKIN_BOOT_SCRIPT, "", null)).toEqual({ applied: undefined, saved: undefined });
});

// admits: algorithmic: an app that offers some skins must refuse the rest from the address and from storage alike.
test("an app that offers a subset refuses the other skins, and keeps what it refused out of storage", () => {
  const some = skinBootScript(["sibylline", "fluid"]);
  expect(boot(some, "?skin=govuk", null)).toEqual({ applied: undefined, saved: undefined });
  expect(boot(some, "?skin=govuk", "fluid")).toEqual({ applied: "fluid", saved: "fluid" });
  expect(boot(some, "", "gbr")).toEqual({ applied: undefined, saved: "gbr" });
  expect(boot(some, "?skin=fluid", null)).toEqual({ applied: "fluid", saved: "fluid" });
});

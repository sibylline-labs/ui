import { DEFAULT_SKIN, isSkinName, SKIN_NAMES, type SkinName } from "@sibylline-labs/ui/tokens";
import { useSyncExternalStore } from "react";

const KEY = "sibylline-ui:skin";

/**
 * Runs in `<head>` before first paint, so a saved or shared skin never flashes the default. `<html data-skin>` is then the
 * one source of truth: the stylesheet reads it for tokens, and `useSkin` for the switcher.
 */
export const SKIN_BOOT_SCRIPT = `(function(){var a=${JSON.stringify(SKIN_NAMES)},v=new URLSearchParams(location.search).get("skin");try{if(a.indexOf(v)<0)v=localStorage.getItem("${KEY}")}catch(e){}if(a.indexOf(v)>-1)document.documentElement.dataset.skin=v})()`;

/** Applies a skin, saves it, and puts it in the address so the page can be shared as seen. */
export function setSkin(skin: SkinName): void {
  document.documentElement.dataset["skin"] = skin;
  try {
    localStorage.setItem(KEY, skin);
  } catch {
    // Storage is blocked, so the choice lasts for this page only.
  }
  const url = new URL(location.href);
  url.searchParams.set("skin", skin);
  history.replaceState(history.state, "", url);
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["data-skin"] });
  return () => observer.disconnect();
}

function current(): SkinName {
  const skin = document.documentElement.dataset["skin"];
  return isSkinName(skin) ? skin : DEFAULT_SKIN;
}

export const useSkin = (): SkinName => useSyncExternalStore(subscribe, current, () => DEFAULT_SKIN);

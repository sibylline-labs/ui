"use client";

/**
 * A two-step guard for something that cannot be undone. Lifting the cover arms the trigger, and firing it closes the cover
 * again. The `agent` contract lets a program see and drive it, and the trigger still asks a person first.
 */
import { createChange, definePrimitive } from "@ui-sdk/core";
import { createParts } from "@ui-sdk/react/primitive";

export type InterlockReason = "arm" | "disarm" | "fire";

export type InterlockOptions = {
  onArmedChange?: (armed: boolean, details: { readonly reason: string }) => void;
  onFire?: () => void;
};

const primitive = definePrimitive({
  name: "armed-interlock",
  options: { onArmedChange: "callback", onFire: "callback" },
  state: (_options: InterlockOptions) => ({ armed: false }),
  api: (context) => {
    const change = createChange(context);
    const set = (armed: boolean, reason: InterlockReason) => change("armed", armed, { reason });
    return {
      arm: () => set(true, "arm"),
      disarm: () => set(false, "disarm"),
      fire: () => {
        if (!context.store.get().armed) throw new Error("The cover is down. Call arm() before fire().");
        set(false, "fire");
        context.options().onFire?.();
      },
    };
  },
  slots: (slot) => ({
    root: slot({ attrs: ({ armed }) => ({ role: "group", "data-armed": armed ? "" : undefined }) }),
    cover: slot({
      attrs: ({ armed }) => ({ type: "button", "aria-pressed": String(armed) }),
      press: ({ api, store }) => {
        if (store.get().armed) api.disarm();
        else api.arm();
      },
    }),
    trigger: slot({
      attrs: ({ armed }) => ({ type: "button", disabled: armed ? undefined : "" }),
      press: ({ api, store }) => {
        if (store.get().armed) api.fire();
      },
    }),
  }),
  agent: { actions: ["arm", "disarm", "fire"] },
});

export const Interlock = createParts(primitive, { root: "div", cover: "button", trigger: "button" });

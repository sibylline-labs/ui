"use client";

import { TabsList, TabsPanel, TabsTab, Tabs as UiTabs } from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";
import { cn } from "../cn.ts";

export interface TabItem<Value extends string = string> {
  readonly value: Value;
  readonly label: string;
  readonly panel: ReactNode;
  readonly disabled?: boolean;
}

export interface TabsProps<Value extends string> {
  /** What the tabs choose between, for a screen reader. */
  readonly label: string;
  readonly items: readonly TabItem<Value>[];
  /** Leave it out and the first tab starts selected. */
  readonly defaultValue?: Value;
  readonly value?: Value;
  readonly onValueChange?: (value: Value) => void;
  readonly className?: string;
}

/** Panels, one at a time. On a phone the tabs share the width equally, and never wrap. */
export function Tabs<Value extends string>({ label, items, onValueChange, className, ...choice }: TabsProps<Value>) {
  const change = (next: unknown): void => {
    const item = items.find(({ value }) => value === next);
    if (item) onValueChange?.(item.value);
  };
  return (
    <UiTabs {...choice} onValueChange={change} className={cn("grid min-w-0 gap-5", className)}>
      <TabsList
        aria-label={label}
        className="grid auto-cols-fr grid-flow-col border-b border-hairline-strong sm:flex sm:gap-2"
      >
        {items.map(({ value, label: name, disabled = false }) => (
          <TabsTab
            key={value}
            value={value}
            disabled={disabled}
            className="relative -mb-px flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-none border-b-3 border-transparent px-1.5 py-2 text-center font-sans text-ui font-semibold text-ink-2 transition-colors duration-(--time-press) ease-out [overflow-wrap:anywhere] hover:text-ink focus-visible:z-10 data-disabled:cursor-not-allowed data-disabled:text-ink-3 data-disabled:hover:text-ink-3 data-selected:border-accent data-selected:text-ink sm:px-4"
          >
            {name}
          </TabsTab>
        ))}
      </TabsList>
      {items.map(({ value, panel }) => (
        <TabsPanel key={value} value={value}>
          {panel}
        </TabsPanel>
      ))}
    </UiTabs>
  );
}

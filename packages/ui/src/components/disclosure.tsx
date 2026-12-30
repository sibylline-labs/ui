"use client";

import { CollapsiblePanel, CollapsibleTrigger, Collapsible as UiCollapsible } from "@ui-sdk/react/collapsible";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../cn.ts";

export interface DisclosureProps {
  readonly summary: string;
  readonly defaultOpen?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

/** Detail that most people can skip. It is in the page while closed, so the browser's own find can open it. */
export const Disclosure = ({ summary, defaultOpen = false, className, children }: DisclosureProps) => (
  <UiCollapsible defaultOpen={defaultOpen} className={cn("min-w-0 border-y border-hairline-strong", className)}>
    <CollapsibleTrigger className="group/disclosure flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 rounded-xs py-2 text-left type-ui font-semibold text-ink hover:text-accent">
      {summary}
      <ChevronDown
        aria-hidden="true"
        className="size-4 shrink-0 text-ink-2 transition-transform duration-(--time-press) ease-out group-aria-expanded/disclosure:rotate-180"
      />
    </CollapsibleTrigger>
    <CollapsiblePanel hiddenUntilFound className="type-row text-ink-2">
      {/* Inside, because a panel hidden until it is found keeps its own padding. */}
      <div className="pb-4">{children}</div>
    </CollapsiblePanel>
  </UiCollapsible>
);

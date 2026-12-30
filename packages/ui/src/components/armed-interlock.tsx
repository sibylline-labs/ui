"use client";

import { Lock, LockOpen, TriangleAlert } from "lucide-react";
import { useId } from "react";
import { cn } from "../cn.ts";
import { Interlock } from "../interlock.ts";
import { buttonVariants } from "./button.tsx";
import { Status } from "./status.tsx";

export interface ArmedInterlockProps {
  /** What firing it does. */
  readonly title: string;
  /** What cannot be undone. An agent that drives the page is told to put this to a person first. */
  readonly consequence: string;
  readonly fireLabel: string;
  readonly armLabel?: string;
  readonly disarmLabel?: string;
  readonly armedLabel?: string;
  readonly lockedLabel?: string;
  readonly onFire: () => void;
  readonly onArmedChange?: (armed: boolean) => void;
  readonly className?: string;
}

/** Two presses, in two places, for something that cannot be undone. The second does nothing until the first. */
export function ArmedInterlock({
  title,
  consequence,
  fireLabel,
  armLabel = "Lift the cover",
  disarmLabel = "Close the cover",
  armedLabel = "Armed",
  lockedLabel = "Locked",
  onFire,
  onArmedChange,
  className,
}: ArmedInterlockProps) {
  const id = useId();
  return (
    <Interlock.Root
      aria-labelledby={id}
      onFire={onFire}
      onArmedChange={(armed) => onArmedChange?.(armed)}
      className={cn(
        "group/interlock grid min-w-0 gap-4 rounded-lg border-2 border-hairline-strong bg-panel p-5 transition-colors duration-(--time-press) data-armed:border-danger sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={id} className="type-h3">
          {title}
        </h3>
        <div role="status">
          <Status tone="quiet" className="group-data-armed/interlock:hidden">
            {lockedLabel}
          </Status>
          <Status tone="bad" className="hidden group-data-armed/interlock:flex">
            {armedLabel}
          </Status>
        </div>
      </div>
      <p className="type-row text-ink-2">{consequence}</p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-3">
        <Interlock.Cover className={buttonVariants({ variant: "secondary" })}>
          <span className="contents group-data-armed/interlock:hidden">
            <Lock aria-hidden="true" />
            {armLabel}
          </span>
          <span className="hidden group-data-armed/interlock:contents">
            <LockOpen aria-hidden="true" />
            {disarmLabel}
          </span>
        </Interlock.Cover>
        <Interlock.Trigger
          data-agent-confirm={consequence}
          className={cn(
            buttonVariants({ variant: "danger" }),
            "disabled:pointer-events-none disabled:border-dashed disabled:border-hairline-strong disabled:text-ink-3 enabled:border-notice enabled:bg-notice enabled:text-notice-ink enabled:hover:border-ink",
          )}
        >
          <TriangleAlert aria-hidden="true" />
          {fireLabel}
        </Interlock.Trigger>
      </div>
    </Interlock.Root>
  );
}

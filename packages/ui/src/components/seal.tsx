import type { ComponentProps } from "react";
import { cn } from "../cn.ts";
import { SEAL_VIEW_BOX, sealOf } from "../seal.ts";

export interface SealProps extends Omit<ComponentProps<"div">, "children"> {
  /** The receipt's id and what it states. A change to either draws another seal. */
  readonly of: string;
  readonly children?: string;
  /** Draws the seal in, for the moment it is earned. */
  readonly strike?: boolean;
}

/** The mark of something settled: lace drawn from the receipt's own id, to compare by eye. It proves nothing by itself. */
export function Seal({ of, children = "Settled", strike = false, className, ...props }: SealProps) {
  const { threads, turn } = sealOf(of);
  return (
    <div {...props} className={cn("@container grid aspect-square w-44 max-w-full shrink-0 place-items-center text-ok", className)}>
      <svg viewBox={SEAL_VIEW_BOX} aria-hidden="true" className="col-start-1 row-start-1 size-full overflow-visible fill-none stroke-current stroke-[0.7]">
        <g transform={`rotate(${turn})`}>
          {threads.map((d) => (
            <path
              key={d}
              d={d}
              pathLength={1}
              // A little over the whole path, or rounding leaves the ends of the lace apart.
              className={cn(strike && "transition-[stroke-dashoffset] duration-(--time-strike) ease-draw [stroke-dasharray:1.05] starting:[stroke-dashoffset:1.05]")}
            />
          ))}
        </g>
      </svg>
      <span className="col-start-1 row-start-1 font-display text-[11.8cqi]/none font-medium italic">{children}</span>
    </div>
  );
}

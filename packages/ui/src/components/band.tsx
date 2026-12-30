import { type PartProps, renderElement } from "@ui-sdk/react/primitive";
import type { ReactNode } from "react";
import { cn, type Styled } from "../cn.ts";
import type { RegisterName } from "../tokens/skin.ts";

export interface BandProps extends Omit<Styled<PartProps<"section">>, "children"> {
  readonly on?: RegisterName;
  /** How wide the content may grow. */
  readonly width?: "site" | "doc";
  readonly children: ReactNode;
}

const WIDTHS = { site: "max-w-site", doc: "max-w-doc" } as const;

/** One step of a page, edge to edge on its own register. `render={<footer />}` changes its element. */
export const Band = ({ on = "band", width = "site", className, render, children, ...props }: BandProps) =>
  renderElement(
    "section",
    {
      ...props,
      className: cn(`reg-${on}`, "py-12 sm:py-16", className),
      children: <div className={cn("mx-auto grid gap-6 px-4 sm:px-6", WIDTHS[width])}>{children}</div>,
    },
    render,
  );

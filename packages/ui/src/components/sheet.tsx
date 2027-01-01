"use client";

import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  type DrawerProps,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cn } from "../cn.ts";
import { buttonVariants } from "./button.tsx";

/** The drawer places and moves it. This only gives it a size. */
const panel = cva("m-0 flex max-w-none flex-col overflow-y-auto overscroll-contain border-hairline-strong bg-ground p-0 text-ink shadow-lift", {
  variants: {
    side: {
      right: "h-dvh max-h-none w-[min(26rem,100vw)] border-l",
      left: "h-dvh max-h-none w-[min(26rem,100vw)] border-r",
      // Never taller than the room above the keyboard, however the browser reports it.
      bottom: "max-h-[min(85dvh,var(--available-height,100dvh),calc(100dvh-env(keyboard-inset-height,0px)))] w-full rounded-t-sheet border-t",
    },
  },
  defaultVariants: { side: "right" },
});

export interface SheetProps extends Pick<DrawerProps, "open" | "defaultOpen" | "onOpenChange">, VariantProps<typeof panel> {
  /** The button that opens it. Leave it out when `open` is yours. */
  readonly trigger?: ReactElement<Record<string, unknown>>;
  readonly title: string;
  readonly description?: string;
  readonly closeLabel?: string;
  /** Stays in view under the content. */
  readonly footer?: ReactNode;
  /** False leaves the page behind it usable, with no scrim, focus trap or scroll lock. */
  readonly modal?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

/** A panel from an edge of the screen, over or beside the page. Modal by default; set `modal={false}` to leave the page usable. */
export function Sheet({ trigger, title, description, closeLabel = "Close", footer, side, modal = true, className, children, ...state }: SheetProps) {
  return (
    <Drawer {...state} modal={modal} side={side ?? "right"}>
      {trigger && <DrawerTrigger render={trigger} />}
      {modal && <DrawerBackdrop className="fixed inset-0 z-50 bg-scrim" />}
      <DrawerContent className={cn(panel({ side }), className)}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-hairline-strong bg-ground py-3 pr-3 pl-5">
          <div className="grid gap-1 py-2">
            <DrawerTitle className="type-h3">{title}</DrawerTitle>
            {description !== undefined && <DrawerDescription className="type-ui text-ink-2">{description}</DrawerDescription>}
          </div>
          <DrawerClose aria-label={closeLabel} className={buttonVariants({ variant: "ghost", size: "icon" })}>
            <X aria-hidden="true" />
          </DrawerClose>
        </div>
        <div className="flex-1 p-5">{children}</div>
        {footer !== undefined && <div className="sticky bottom-0 border-t border-hairline-strong bg-ground p-5">{footer}</div>}
      </DrawerContent>
    </Drawer>
  );
}

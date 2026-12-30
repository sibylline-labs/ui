"use client";

import {
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  type DialogProps as UiDialogProps,
  DialogTitle,
  DialogTrigger,
  Dialog as UiDialog,
} from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cn } from "../cn.ts";
import { buttonVariants } from "./button.tsx";

export { DialogClose };

export interface DialogProps extends Pick<UiDialogProps, "open" | "defaultOpen" | "onOpenChange" | "dismissible"> {
  /** The button that opens it. Leave it out when `open` is yours. */
  readonly trigger?: ReactElement<Record<string, unknown>>;
  readonly title: string;
  readonly description?: string;
  readonly closeLabel?: string;
  /** Its buttons, the one that matters first. Wrap one in `DialogClose` to close with it. */
  readonly actions?: ReactNode;
  readonly className?: string;
  readonly children?: ReactNode;
}

/** A question the page waits on. For something to read or fill in beside the page, use `Sheet`. */
export function Dialog({ trigger, title, description, closeLabel = "Close", actions, className, children, ...state }: DialogProps) {
  return (
    <UiDialog {...state}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogBackdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--time-press) data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent
        className={cn(
          "fixed inset-0 z-50 m-auto grid h-fit max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-copy gap-5 overflow-y-auto overscroll-contain rounded-sheet border border-hairline-strong bg-raised p-5 text-ink shadow-lift transition-[opacity,translate] duration-(--time-press) ease-out data-ending-style:translate-y-2 data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0 sm:p-6",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-2 pt-1.5">
            <DialogTitle className="type-h3">{title}</DialogTitle>
            {description !== undefined && <DialogDescription className="type-row text-ink-2">{description}</DialogDescription>}
          </div>
          <DialogClose aria-label={closeLabel} className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "-mt-1 -mr-2")}>
            <X aria-hidden="true" />
          </DialogClose>
        </div>
        {children}
        {actions !== undefined && <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">{actions}</div>}
      </DialogContent>
    </UiDialog>
  );
}

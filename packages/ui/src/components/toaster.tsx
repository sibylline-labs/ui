"use client";

import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from "@ui-sdk/react/toast";
import { X } from "lucide-react";
import { buttonVariants } from "./button.tsx";

export { toast };

export interface ToasterProps {
  readonly closeLabel?: string;
}

/** Where `toast("Saved")` shows, on the night register in every skin. Put one near the root of the app. */
export const Toaster = ({ closeLabel = "Dismiss" }: ToasterProps) => (
  <ToastRegion className="fixed inset-auto right-4 bottom-4 z-60 m-0 flex w-96 max-w-[calc(100vw-2rem)] flex-col-reverse overflow-visible border-0 bg-transparent p-0">
    {() => (
      <Toast className="group/toast reg-night mt-2 flex items-start gap-3 rounded-md border border-hairline-strong py-2 pr-2 pl-4 shadow-lift transition-[opacity,translate] duration-(--time-control) ease-snap data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0">
        <span
          aria-hidden="true"
          className="mt-4 size-2 shrink-0 bg-accent group-data-[type=error]/toast:rotate-45 group-data-[type=error]/toast:bg-danger group-data-[type=success]/toast:bg-ok group-data-[type=warning]/toast:bg-warn"
        />
        <div className="grid min-w-0 flex-1 gap-0.5 py-2.5">
          <ToastTitle className="type-ui font-semibold text-ink" />
          <ToastDescription className="type-ui text-ink-2" />
        </div>
        <ToastAction className={buttonVariants({ variant: "secondary", size: "sm", className: "mt-1" })} />
        <ToastClose aria-label={closeLabel} className={buttonVariants({ variant: "ghost", size: "icon" })}>
          <X aria-hidden="true" />
        </ToastClose>
      </Toast>
    )}
  </ToastRegion>
);

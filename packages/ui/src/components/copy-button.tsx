"use client";

import { Check, Copy, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../cn.ts";
import { Button, type ButtonProps } from "./button.tsx";

type Copied = "idle" | "done" | "refused";

const SHOWN_FOR = 2400;

export interface CopyButtonProps extends Omit<ButtonProps, "children" | "onClick"> {
  /** What is copied. */
  readonly text: string;
  readonly children?: string;
  readonly doneLabel?: string;
  /** Said when the browser does not allow it, as on a page over plain HTTP. */
  readonly refusedLabel?: string;
}

/** Copies, and says how it went in its own place. All three labels hold their room, so the button never changes size. */
export function CopyButton({ text, children = "Copy", doneLabel = "Copied", refusedLabel = "Not allowed", ...props }: CopyButtonProps) {
  const [copied, setCopied] = useState<Copied>("idle");
  useEffect(() => {
    if (copied === "idle") return undefined;
    const timer = setTimeout(() => setCopied("idle"), SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("done");
    } catch {
      setCopied("refused");
    }
  };
  const faces = [
    { when: "idle", Mark: Copy, words: children },
    { when: "done", Mark: Check, words: doneLabel },
    { when: "refused", Mark: X, words: refusedLabel },
  ] as const;
  return (
    <>
      <Button {...props} aria-label={children} onClick={() => void copy()}>
        <span aria-hidden="true" className="grid">
          {faces.map(({ when, Mark, words }) => (
            <span key={when} className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", when !== copied && "invisible")}>
              <Mark />
              {words}
            </span>
          ))}
        </span>
      </Button>
      <span role="status" className="sr-only">
        {copied === "idle" ? "" : copied === "done" ? doneLabel : refusedLabel}
      </span>
    </>
  );
}

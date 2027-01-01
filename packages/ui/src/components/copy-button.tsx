"use client";

import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../cn.ts";
import { Button, type ButtonProps } from "./button.tsx";

type Copied = "idle" | "done" | "refused";

const SHOWN_FOR = 2400;

const wordsOf = (value: string): string[] =>
  value
    .normalize("NFKC")
    .replaceAll(/\([^()]*\)/g, " ")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether `haystack` already contains `needle` as a contiguous word sequence (WCAG 2.5.3 Label in Name). */
const includesWords = (haystack: string, needle: string): boolean => {
  const [inName, inLabel] = [wordsOf(haystack), wordsOf(needle)];
  return inLabel.length === 0 || inName.some((_, at) => inLabel.every((word, offset) => inName[at + offset] === word));
};

export interface CopyButtonProps extends Omit<ButtonProps, "children" | "onClick"> {
  /** What is copied. */
  readonly text: string;
  readonly children?: string;
  readonly doneLabel?: string;
  /** Said when the browser does not allow it, as on a page over plain HTTP. */
  readonly refusedLabel?: string;
}

/** Copies, and says how it went in its own place. All three labels hold their room, so the button never changes size. */
export function CopyButton({
  text,
  children = "Copy",
  doneLabel = "Copied",
  refusedLabel = "Not allowed",
  "aria-label": ariaLabel,
  ...props
}: CopyButtonProps) {
  const [copied, setCopied] = useState<Copied>("idle");
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);
  const copy = async (): Promise<void> => {
    let next: Copied = "done";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "refused";
    }
    if (!alive.current) return;
    setCopied(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied("idle"), SHOWN_FOR);
  };
  const faces = [
    { when: "idle", Mark: Copy, words: children },
    { when: "done", Mark: Check, words: doneLabel },
    { when: "refused", Mark: X, words: refusedLabel },
  ] as const;
  const shown = copied === "idle" ? children : copied === "done" ? doneLabel : refusedLabel;
  const custom = ariaLabel?.trim();
  const label = custom ? (includesWords(custom, shown) ? custom : `${shown}, ${custom}`) : undefined;
  return (
    <>
      <Button {...props} {...(label === undefined ? {} : { "aria-label": label })} onClick={() => void copy()}>
        <span className="grid">
          {faces.map(({ when, Mark, words }) => (
            <span
              key={when}
              {...(when !== copied ? { "aria-hidden": true } : {})}
              className={cn("col-start-1 row-start-1 inline-flex items-center justify-center gap-2", when !== copied && "invisible")}
            >
              <Mark aria-hidden="true" />
              {words}
            </span>
          ))}
        </span>
      </Button>
      <span role="status" className="sr-only">
        {copied === "idle" ? "" : shown}
      </span>
    </>
  );
}

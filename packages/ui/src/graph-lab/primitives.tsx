"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { Check, Copy } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../cn.ts";
import { splitBreakable } from "./text.ts";

/** Clipboard copy hook with timed feedback state. */
export function useClipboardCopy(resetMs = 1500) {
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);
  const copy = useCallback(
    (text: string) => {
      if (typeof navigator === "undefined" || !navigator.clipboard) return;
      void navigator.clipboard.writeText(text).then(
        () => {
          if (!alive.current) return;
          setCopied(true);
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            if (alive.current) setCopied(false);
          }, resetMs);
        },
        () => {},
      );
    },
    [resetMs],
  );
  return { copied, copy };
}

const chipVariants = cva("inline-flex h-5 shrink-0 items-center gap-1.5 rounded-xs px-2 text-micro whitespace-nowrap", {
  variants: {
    tone: {
      kind: "border border-hairline-strong text-ink-2",
      scope: "bg-sunken font-mono text-ink-2",
      ok: "border border-hairline-strong bg-panel text-ink",
      warn: "border border-warn/35 bg-warn/8 text-warn",
      quiet: "border border-hairline-strong text-ink-2",
      danger: "border border-danger/40 bg-danger/8 text-danger",
    },
  },
  defaultVariants: { tone: "kind" },
});

const DOT = {
  ok: "size-1.5 rounded-[50%] bg-ok",
  warn: "size-1.5 rounded-[50%] bg-warn",
  quiet: "size-1.5 rounded-[50%] border border-ink-3",
  danger: "size-1.5 rounded-[50%] bg-danger",
} as const;

export function GraphChip({
  tone = "kind",
  className,
  children,
}: VariantProps<typeof chipVariants> & { readonly className?: string | undefined; readonly children: ReactNode }) {
  const dot = tone === "ok" || tone === "warn" || tone === "quiet" || tone === "danger" ? DOT[tone] : null;
  return (
    <span className={cn(chipVariants({ tone }), className)}>
      {dot === null ? null : <span aria-hidden="true" className={dot} />}
      {children}
    </span>
  );
}

/** Monospace identifier button that copies its value on click. */
export function CopyId({ value, label, quiet = false, wrap = false }: { readonly value: string; readonly label: string; readonly quiet?: boolean; readonly wrap?: boolean }) {
  const { copied, copy } = useClipboardCopy(1500);
  return (
    <>
      <button
        type="button"
        aria-label={`Copy ${label}: ${value}`}
        title={value}
        onClick={() => copy(value)}
        className={cn(
          "group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md font-mono text-micro tabular-nums transition-colors duration-200 hover:bg-ink/6 hover:text-ink",
          wrap ? "min-h-6 py-1 text-left" : "-mx-1.5 h-6 px-1.5",
          quiet ? "text-ink-3" : "text-ink-2",
        )}
      >
        <span className={wrap ? "min-w-0 wrap-anywhere" : "truncate"}>{value}</span>
        {copied ? (
          <Check aria-hidden="true" className="size-3 shrink-0 text-ok" />
        ) : (
          <Copy aria-hidden="true" className="size-3 shrink-0 text-ink-3 transition-colors duration-200 group-hover:text-ink-2" />
        )}
      </button>
      <span role="status" className="sr-only">
        {copied ? `${label} copied` : ""}
      </span>
    </>
  );
}

/** Compact relative timestamp (e.g. `4m ago`, `2d ago`, or `Dec-29`). */
export function RelativeTimestamp({ iso }: { readonly iso: string }) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return <span className="tabular-nums">snapshot</span>;
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60_000);
  if (diff >= 0 && mins < 1) return <span className="tabular-nums">just now</span>;
  if (diff >= 0 && mins < 60) return <span className="tabular-nums">{mins}m ago</span>;
  const hours = Math.floor(mins / 60);
  if (diff >= 0 && hours < 24) return <span className="tabular-nums">{hours}h ago</span>;
  const d = new Date(ms);
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const day = String(d.getUTCDate()).padStart(2, "0");
  return <span className="tabular-nums">{`${mon}-${day}`}</span>;
}

/** Renders text with `<wbr />` soft break opportunities after identifier delimiters (`_`, `/`, non-numeric `:`). */
export function BreakableText({ children }: { readonly children: string }) {
  const segments = splitBreakable(children);
  if (segments.length <= 1) return <>{children}</>;
  return (
    <>
      {segments.map((part, i) => (
        <Fragment key={`${i}-${part}`}>
          {i === 0 ? null : <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}

import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "../cn.ts";

const banner = cva("font-sans text-ui [&_a]:font-semibold", {
  variants: {
    tone: {
      /** A block of crimson: this is a demonstration, or something here is not real. The ring inside it is the text's colour. */
      notice:
        "bg-notice text-notice-ink [--color-focus-ink:var(--color-notice-ink)] [--color-focus:var(--color-notice-ink)] [&_a]:text-notice-ink [&_a]:decoration-current",
      /** The stage a service is at, as a government service states it. */
      phase: "border-b border-hairline-strong bg-ground text-ink",
    },
  },
  defaultVariants: { tone: "notice" },
});

const tag = cva("mr-2.5 inline-block px-2 py-0.5 font-semibold", {
  variants: { tone: { notice: "border border-current", phase: "bg-segment text-segment-ink" } },
  defaultVariants: { tone: "notice" },
});

export interface BannerProps extends Omit<ComponentProps<"aside">, "aria-label">, VariantProps<typeof banner> {
  /** The landmark's name. */
  readonly label: string;
  /** A word set apart at the start: `Alpha`, `Demonstrator`. */
  readonly tag?: string;
}

/** A line across the top of a page that says what the page is. */
export const Banner = ({ label, tag: word, tone, className, children, ...props }: BannerProps) => (
  <aside {...props} aria-label={label} className={cn(banner({ tone }), className)}>
    <p className="mx-auto max-w-site px-4 py-2 sm:px-6">
      {word !== undefined && <strong className={tag({ tone })}>{word}</strong>}
      {children}
    </p>
  </aside>
);

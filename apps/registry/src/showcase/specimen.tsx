import type { ReactNode } from "react";

/** A part of the page with a heading. The menu links to its id. */
export const Section = ({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="grid scroll-mt-4 gap-8 border-t border-hairline-strong py-12 sm:py-16">
    <h2 id={`${id}-title`} className="type-h2">
      {title}
    </h2>
    {children}
  </section>
);

interface SpecimenProps {
  /** The registry item it shows. */
  readonly of: string;
  readonly wide?: boolean;
  readonly children: ReactNode;
}

/** One component at work, under the name it is installed by. The browser gate looks for one of every item. */
export const Specimen = ({ of, wide = false, children }: SpecimenProps) => (
  <article data-specimen={of} className={`grid min-w-0 content-start gap-4 ${wide ? "md:col-span-2" : ""}`}>
    <h3 className="type-code text-ink-3">{of}</h3>
    {children}
  </article>
);

export const Specimens = ({ children }: { readonly children: ReactNode }) => (
  <div className="grid gap-x-10 gap-y-12 md:grid-cols-2">{children}</div>
);

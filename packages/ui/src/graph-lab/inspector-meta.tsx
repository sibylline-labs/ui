"use client";

/**
 * Shared compact display primitives for the Graph Lab Node & Seam inspectors:
 * metadata hover explainers (`glossary.ts`), fact rows, section headings, and clickable
 * source declaration lists (`resolveSiteHref`).
 */
import { ArrowUpRight, FileCode2 } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { cn } from "../cn.ts";
import { explainMeta } from "./glossary.ts";
import { resolveSiteHref, type Site } from "./model.ts";

export function Fact({ term, children, quiet }: { readonly term: string; readonly children: ReactNode; readonly quiet?: boolean }) {
  return (
    <div className="flex gap-2 py-1">
      <dt className="w-32 shrink-0 text-micro text-ink-3">{term}</dt>
      <dd className={cn("min-w-0 flex-1 break-words text-micro", quiet ? "text-ink-3 italic" : "text-ink-2")}>{children}</dd>
    </div>
  );
}

export function Heading({ children }: { readonly children: ReactNode }) {
  return <h3 className="mt-5 mb-1.5 font-mono text-micro font-medium text-ink-3">{children}</h3>;
}

export function MetaValue({
  category,
  value,
  label,
}: {
  readonly category: string;
  readonly value: string | null | undefined;
  readonly label?: string;
}) {
  const display = label ?? value ?? "not stated";
  const tip = explainMeta(category, value);
  if (!tip) return <>{display}</>;
  return (
    <span title={tip} className="cursor-help underline decoration-ink-3/50 decoration-dotted underline-offset-2">
      {display}
    </span>
  );
}

/** A path that breaks after a slash, never inside a file's name. */
function Path({ children }: { readonly children: string }) {
  return children.split("/").map((part, i) => (
    <Fragment key={`${i}-${part}`}>
      {i === 0 ? null : (
        <>
          /<wbr />
        </>
      )}
      {part}
    </Fragment>
  ));
}

export function DeclarationsList({
  sites,
  githubOwner,
  emptyLabel = "No declaration site recorded in code.",
}: {
  readonly sites: readonly Site[];
  readonly githubOwner: string | null;
  readonly emptyLabel?: string;
}) {
  if (sites.length === 0) {
    return <p className="text-micro text-ink-3 italic">{emptyLabel}</p>;
  }
  return (
    <ul className="space-y-1">
      {sites.map((site) => {
        const href = resolveSiteHref(site, githubOwner);
        const shortSha = site.commitSha ? site.commitSha.slice(0, 7) : null;
        const prefix = site.repo !== "" ? `${site.repo}/` : "";
        const linePart = site.line !== undefined ? `:${site.line}` : "";
        const label = `${prefix}${site.path}${linePart}${site.symbol ? `#${site.symbol}` : ""}`;
        const key = `${site.repo}|${site.path}|${site.line ?? ""}|${site.symbol ?? ""}|${site.commitSha ?? ""}`;
        return (
          <li key={key} className="flex items-start gap-1.5 rounded-md border border-hairline bg-sunken/40 px-2 py-1.5 text-micro">
            <FileCode2 className="mt-0.5 size-3 shrink-0 text-ink-3" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  title="Open file at declaring commit on GitHub"
                  className="font-mono break-words text-ink-2 underline decoration-hairline-strong underline-offset-2 transition-colors duration-150 hover:text-accent hover:decoration-accent"
                >
                  <Path>{label}</Path>
                  <ArrowUpRight aria-hidden="true" className="ml-0.5 inline size-3 align-middle" />
                  <span className="sr-only"> (opens on GitHub)</span>
                </a>
              ) : (
                <span className="font-mono break-words text-ink-2">
                  <Path>{label}</Path>
                </span>
              )}
              {shortSha && <span className="font-mono whitespace-nowrap text-ink-3"> @ {shortSha}</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

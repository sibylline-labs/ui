"use client";

/**
 * The Graph Lab's question & answer lens panel.
 *
 * Keeps the active question in a compact switcher header with quick lens chips and a grouped
 * full-question drawer so the live answers sit immediately above the fold on every screen size.
 * Hovering a row previews its evidence on desktop side-by-side canvases; selecting pins and frames it.
 */
import { Check, ChevronDown, Copy, Crosshair } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { cn } from "../cn.ts";
import { type QuestionId, type Row, type Section, type Tone, type WhatIf } from "./ask.ts";
import { AskLensMenu } from "./ask-lens-menu.tsx";
import { BreakableText, useClipboardCopy } from "./primitives.tsx";
import { plural } from "./text.ts";

/**
 * Desktop side-by-side hover preview holds only at or above Tailwind's `lg` breakpoint (`64rem`,
 * where `GraphLab` shows the canvas beside `AskPanel` rather than hiding it behind the mobile
 * `Graph` overlay) on pointers that support hover.
 */
export const HOVER_PREVIEW_MEDIA = "(min-width: 64rem) and (hover: hover)";

function watchHoverPreview(changed: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(HOVER_PREVIEW_MEDIA);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

function readHoverPreview(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(HOVER_PREVIEW_MEDIA).matches;
}

function useCanHoverPreview(): boolean {
  return useSyncExternalStore(watchHoverPreview, readHoverPreview, () => true);
}

export function resolveSectionNote(
  section: Pick<Section, "note" | "touchNote">,
  canHoverPreview: boolean,
): string | undefined {
  return canHoverPreview ? section.note : (section.touchNote ?? section.note);
}

export function formatWhatIfOutcome(outcome: WhatIf): string {
  const cut = plural(outcome.cut.length, "seam closes", "seams close");
  const lost =
    outcome.lost.length === 0
      ? "everything is still reached."
      : `${plural(outcome.lost.length, "node is", "nodes are")} no longer reached.`;
  return `${cut}; ${lost}`;
}

export function formatAskLensHeader(question: QuestionId, lensCount: number): string {
  return `Ask · ${SHORT_LABEL[question]} (${plural(lensCount, "lens", "lenses")})`;
}

const TONE: Readonly<Record<Tone, string>> = {
  neutral: "bg-ink-3",
  risk: "bg-danger",
  warn: "bg-(--gl-secret)",
  ok: "bg-ok",
  muted: "border border-ink-3 bg-transparent",
};

const SHORT_LABEL: Readonly<Record<QuestionId, string>> = {
  relies: "Overview",
  trust: "Trust",
  triage: "Fix first",
  secrets: "Custody",
  surface: "Surface",
  reach: "Reach",
  objects: "Objects",
  path: "Path",
  share: "Shared",
  spof: "SPOF",
  govern: "Unstated",
  drift: "Drift",
  flags: "Guards",
};

const QUICK_LENSES: readonly QuestionId[] = ["relies", "trust", "secrets", "surface", "triage"];

export type AskPanelProps = {
  readonly questions: readonly { readonly id: QuestionId; readonly text: string; readonly available: boolean }[];
  readonly question: QuestionId;
  readonly onQuestion: (q: QuestionId) => void;
  readonly sections: readonly Section[];
  readonly pinned: string | null;
  readonly offFlags: ReadonlySet<string>;
  readonly onHover: (row: Row | null) => void;
  readonly onRow: (row: Row) => void;
  readonly onFrameRow: (row: Row) => void;
  readonly outcome: WhatIf | null;
  readonly nameOf: (id: string) => string;
  readonly onClearFlags: () => void;
  readonly className?: string;
};

export function AskPanel(props: AskPanelProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const canHoverPreview = useCanHoverPreview();
  const current = props.questions.find((q) => q.id === props.question) ?? props.questions[0];
  const quickSet = new Set(props.questions.map((q) => q.id));
  const quickPills = QUICK_LENSES.filter((q) => quickSet.has(q));

  return (
    <aside aria-label="Ask the graph" className={cn("flex min-h-0 w-full flex-col border-r border-hairline bg-ground lg:w-80 lg:shrink-0", props.className)}>
      <div className="shrink-0 border-b border-hairline bg-sunken/40 p-3">
        <button
          type="button"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
          className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-left transition-colors duration-150 hover:border-rule"
        >
          <span className="min-w-0">
            <span className="block font-mono text-micro text-ink-3">
              {formatAskLensHeader(props.question, props.questions.length)}
            </span>
            <span className="mt-0.5 block break-words text-ui font-medium text-ink">
              <BreakableText>{current?.text ?? props.question}</BreakableText>
            </span>
          </span>
          <ChevronDown className={cn("mt-1 size-4 shrink-0 text-ink-3 transition-transform duration-150", menuOpen && "rotate-180")} aria-hidden="true" />
        </button>

        {menuOpen ? (
          <AskLensMenu
            questions={props.questions}
            question={props.question}
            shortLabels={SHORT_LABEL}
            onQuestion={props.onQuestion}
            onClose={() => setMenuOpen(false)}
          />
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {quickPills.map((id) => {
              const q = props.questions.find((item) => item.id === id);
              if (!q) return null;
              const active = props.question === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  title={q.text}
                  onClick={() => props.onQuestion(id)}
                  className={cn(
                    "h-6 shrink-0 cursor-pointer rounded-xs border px-2.5 text-micro whitespace-nowrap transition-colors duration-150",
                    active ? "border-accent/50 bg-accent/10 font-medium text-ink" : "border-hairline bg-panel text-ink-2 hover:border-hairline-strong hover:text-ink",
                    !q.available && !active && "opacity-55",
                  )}
                >
                  {SHORT_LABEL[id]}
                </button>
              );
            })}
            {props.questions.length > quickPills.length && (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="h-6 shrink-0 cursor-pointer rounded-xs border border-hairline bg-panel px-2 font-mono text-micro text-ink-3 transition-colors duration-150 hover:border-hairline-strong hover:text-ink"
                title="Show all graph lenses"
              >
                +{props.questions.length - quickPills.length}
              </button>
            )}
          </div>
        )}
      </div>

      <div
        key={props.question}
        data-slot="ask-list"
        className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pt-3 pb-6"
        onMouseLeave={() => props.onHover(null)}
        onScroll={(event) => {
          const listEl = event.currentTarget;
          const active = typeof document !== "undefined" ? document.activeElement : null;
          const focusedRowEl = active instanceof Element && listEl.contains(active) ? active.closest<HTMLElement>("[data-slot=ask-row]") : null;
          if (focusedRowEl) {
            const listRect = listEl.getBoundingClientRect();
            const rowRect = focusedRowEl.getBoundingClientRect();
            if (rowRect.bottom > listRect.top && rowRect.top < listRect.bottom) {
              const focusedId = focusedRowEl.dataset["rowId"];
              const focusedRow = focusedId ? (props.sections.flatMap((s) => s.rows).find((r) => r.id === focusedId) ?? null) : null;
              props.onHover(focusedRow);
              return;
            }
          }
          props.onHover(null);
        }}
      >
        {props.sections.map((s) => {
          const sectionKey = s.heading ?? s.rows[0]?.id ?? s.note ?? "section";
          const note = resolveSectionNote(s, canHoverPreview);
          return (
            <section key={sectionKey}>
              {s.heading && <h3 className="mb-1.5 px-2 font-mono text-micro font-medium text-ink-3">{s.heading}</h3>}
              {s.rows.length > 0 && (
                <ol className="space-y-0.5">
                  {s.rows.map((r) => (
                    <RowItem
                      key={r.id}
                      row={r}
                      on={props.pinned === r.id || (r.flag !== undefined && props.offFlags.has(r.flag))}
                      onHover={props.onHover}
                      onRow={props.onRow}
                      onFrame={props.onFrameRow}
                    />
                  ))}
                </ol>
              )}
              {note && (
                <p data-slot="ask-note" className="mt-1.5 px-2 text-micro text-ink-3">
                  {note}
                </p>
              )}
            </section>
          );
        })}

        {props.outcome && (
          <div className="space-y-1.5 rounded-lg border border-hairline-strong bg-panel p-3 text-ui shadow-soft">
            <div className="font-mono text-micro break-words text-ink-3">
              <BreakableText>{`${[...props.offFlags].map(props.nameOf).join(" + ")} off`}</BreakableText>
            </div>
            <div className="text-ink">{formatWhatIfOutcome(props.outcome)}</div>
            <button type="button" className="cursor-pointer text-micro text-accent underline underline-offset-2 hover:text-accent-strong" onClick={props.onClearFlags}>
              Switch them back on
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function RowItem({
  row,
  on,
  onHover,
  onRow,
  onFrame,
}: {
  readonly row: Row;
  readonly on: boolean;
  readonly onHover: (r: Row | null) => void;
  readonly onRow: (r: Row) => void;
  readonly onFrame: (r: Row) => void;
}) {
  const { copied, copy } = useClipboardCopy(1500);
  const hasNodes = row.nodes.length + (row.lost?.length ?? 0) > 0;
  return (
    <li className="relative">
      <div
        data-slot="ask-row"
        data-row-id={row.id}
        onMouseEnter={() => onHover(row)}
        onMouseLeave={(event) => {
          if (typeof document === "undefined" || !(document.activeElement instanceof Node && event.currentTarget.contains(document.activeElement))) {
            onHover(null);
          }
        }}
        onFocus={() => onHover(row)}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
            onHover(null);
          }
        }}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] rounded-md transition-colors duration-150",
          on ? "bg-ink/6 ring-1 ring-accent/50" : "hover:bg-ink/4 focus-within:bg-ink/4",
        )}
      >
        <button
          type="button"
          onClick={() => onRow(row)}
          className={cn(
            "peer/trigger col-start-1 row-start-1 min-w-0 cursor-pointer rounded-md px-2 text-left",
            row.action ? "pt-1.5 pb-1" : "py-1.5",
            hasNodes && (on ? "rounded-r-none" : "hover:rounded-r-none focus:rounded-r-none focus-visible:rounded-r-none"),
          )}
        >
          <div className="flex items-baseline gap-2 text-ui">
            <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 self-start rounded-[50%]", TONE[row.tone])} />
            <span data-slot="ask-title" className="min-w-0 flex-1 text-balance break-words text-ink">
              <BreakableText>{row.text}</BreakableText>
            </span>
            {row.figure !== undefined && (
              <span data-slot="ask-figure" className="shrink-0 pl-2 font-mono text-micro text-ink-3 tabular-nums">
                {row.figure}
              </span>
            )}
          </div>
          {row.detail && <div className="mt-0.5 ml-4 text-micro text-ink-3">{row.detail}</div>}
        </button>
        {hasNodes && (
          <button
            type="button"
            data-slot="ask-frame"
            aria-label={`Frame ${row.text} on canvas`}
            title="Frame on canvas"
            onClick={() => onFrame(row)}
            className={cn(
              "col-start-2 row-start-1 flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-r-md text-ink-3 transition-colors duration-150 hover:bg-ink/6 hover:text-accent",
              row.action && "row-span-2",
              on
                ? "w-7 border-l border-accent/25 opacity-100"
                : "w-0 border-l-0 border-transparent opacity-0 peer-hover/trigger:w-7 peer-hover/trigger:border-l peer-hover/trigger:border-hairline peer-hover/trigger:opacity-100 peer-focus/trigger:w-7 peer-focus/trigger:border-l peer-focus/trigger:border-hairline peer-focus/trigger:opacity-100 hover:w-7 hover:border-l hover:border-hairline hover:opacity-100 focus:w-7 focus:border-l focus:border-hairline focus:opacity-100 focus-visible:w-7 focus-visible:border-l focus-visible:border-hairline focus-visible:opacity-100",
            )}
          >
            <Crosshair className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
        {row.action && (
          <div className="col-start-1 row-start-2 pt-0.5 pr-2 pb-1.5 pl-6">
            <button
              type="button"
              data-slot="ask-action"
              onClick={() => copy(row.action?.text ?? "")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-hairline-strong bg-panel px-2 py-0.5 text-micro text-ink-2 transition-colors hover:border-accent/60 hover:text-ink"
            >
              {copied ? <Check className="size-3 text-ok" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
              {copied ? "Copied" : row.action.label}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

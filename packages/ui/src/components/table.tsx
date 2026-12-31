import type { ComponentProps, CSSProperties } from "react";
import { cn, type Styled } from "../cn.ts";

/**
 * How one column takes its width. `text` is as wide as its content and takes an equal share of what is left over, so no
 * one column drives its neighbours apart. `long` does too, and is the one that gives way where there is not enough.
 * `fit` is as wide as its content and no wider: figures, times and buttons.
 */
export type TableTrack = "text" | "long" | "fit";

const TRACKS: Readonly<Record<TableTrack, string>> = { text: "auto", long: "minmax(7rem, auto)", fit: "max-content" };

export interface TableProps extends Styled<ComponentProps<"table">> {
  /** Its name. Leave it out where a `TableCaption` gives one. */
  readonly label?: string;
  /** Each column, in order. */
  readonly columns: readonly TableTrack[];
  /** The width of the box from which it has room for its columns. In a narrower one each row stacks. `md` is for a few short columns. `never` scrolls sideways. */
  readonly stack?: "md" | "2xl" | "3xl" | "4xl" | "never";
  /** `compact` is for a panel, or beside other work. */
  readonly density?: "regular" | "compact";
}

/**
 * Rows and columns. The table is one grid and every row lies on its lines, so a heading and the cells below it cannot
 * part. The roles are stated, because a browser drops a table's own meaning once its `display` is changed.
 */
export const Table = ({ label, columns, stack = "2xl", density = "regular", className, style, ...props }: TableProps) => (
  <div
    data-stack={stack}
    data-density={density}
    className={cn("group/table @container isolate min-w-0", stack === "never" && "overflow-x-auto")}
    {...(stack === "never" ? { role: "region", tabIndex: 0, "aria-label": label } : {})}
  >
    <table
      {...props}
      role="table"
      {...(label === undefined ? {} : { "aria-label": label })}
      style={{ ...style, "--table-columns": columns.map((column) => TRACKS[column]).join(" ") } as CSSProperties}
      className={cn("grid w-full grid-cols-1 gap-x-6 group-data-[density=compact]/table:gap-x-4 text-left font-sans text-ui text-ink columns:grid-cols-(--table-columns)", className)}
    />
  </div>
);

const BAND = "col-span-full grid grid-cols-subgrid";

/** The headings. Where the rows are stacked it is read out and not shown. `sticky` keeps it in view as its box scrolls. */
export const TableHeader = ({ sticky = false, className, ...props }: Styled<ComponentProps<"thead">> & { readonly sticky?: boolean }) => (
  <thead
    {...props}
    role="rowgroup"
    className={cn("sr-only columns:not-sr-only", "columns:col-span-full columns:grid columns:grid-cols-subgrid", sticky && "columns:sticky columns:top-0 columns:z-20 columns:bg-ground", className)}
  />
);

export const TableBody = ({ className, ...props }: Styled<ComponentProps<"tbody">>) => (
  <tbody {...props} role="rowgroup" className={cn(BAND, "border-t border-hairline-strong columns:border-t-0", className)} />
);

/** Totals, ruled off from the rows above them. */
export const TableFooter = ({ className, ...props }: Styled<ComponentProps<"tfoot">>) => (
  <tfoot {...props} role="rowgroup" className={cn(BAND, "font-semibold [&>tr]:border-rule [&>tr]:border-t [&>tr]:-mt-px", className)} />
);

/** Said once for the table, above it. */
export const TableCaption = ({ className, ...props }: Styled<ComponentProps<"caption">>) => (
  <caption {...props} className={cn("col-span-full block pb-3 text-left text-ui text-ink-2", className)} />
);

export interface TableRowProps extends Styled<ComponentProps<"tr">> {
  /** Drawn as chosen. */
  readonly selected?: boolean;
  /** `top` lines its cells up along their first line, for cells of several lines. */
  readonly align?: "middle" | "top";
}

/** One row. Its tint runs past the text on both sides, so the first column keeps the edge of the page. */
export const TableRow = ({ selected = false, align = "middle", className, ...props }: TableRowProps) => (
  <tr
    {...props}
    role="row"
    data-selected={selected ? "" : undefined}
    className={cn(
      "group/row relative col-span-full grid grid-cols-2 items-start gap-x-6 gap-y-1 border-b border-hairline py-3",
      "columns:min-h-10 columns:grid-cols-subgrid columns:gap-y-0 columns:py-2 group-data-[density=compact]/table:columns:min-h-8 group-data-[density=compact]/table:columns:py-1",
      align === "top" ? "columns:py-3" : "columns:items-center",
      "before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-sm before:bg-ink/6 before:opacity-0 before:transition-opacity before:duration-(--time-press) hover:before:opacity-100 has-focus-visible:before:opacity-100",
      "in-[thead]:border-hairline-strong in-[thead]:before:hidden columns:in-[thead]:min-h-0 columns:in-[thead]:py-0",
      selected && "before:bg-accent/12 before:opacity-100",
      className,
    )}
  />
);

export interface TableHeadProps extends Omit<Styled<ComponentProps<"th">>, "align"> {
  readonly align?: "start" | "end";
}

/** A column's heading. */
export const TableHead = ({ align = "start", className, ...props }: TableHeadProps) => (
  <th
    scope="col"
    {...props}
    role="columnheader"
    className={cn("flex h-9 items-center text-micro font-medium whitespace-nowrap text-ink-3", align === "end" && "justify-end text-right", className)}
  />
);

export interface TableCellProps extends Omit<Styled<ComponentProps<"td">>, "align"> {
  /** `end` is for figures, amounts and times. */
  readonly align?: "start" | "end";
  /** Names the record, and is read out as the row's heading. It leads a stacked row, on a line of its own. */
  readonly primary?: boolean;
  /** What it is, said beside the value where the rows are stacked and no heading shows. */
  readonly label?: string | undefined;
  /** Cuts a long value short with an ellipsis, in a `long` column. */
  readonly truncate?: boolean;
  /** Runs a long value over several lines, in a `long` column. */
  readonly wrap?: boolean;
  /** Holds what can be done to the row, usually one button or a `RowMenu`. It sits at the end of the row, or in the corner of a stacked one. */
  readonly actions?: boolean;
}

/** One value. */
export const TableCell = ({ align = "start", primary = false, label, truncate = false, wrap = false, actions = false, className, children, ...props }: TableCellProps) => {
  const Cell = primary ? "th" : "td";
  return (
    <Cell
      {...props}
      data-actions={actions ? "" : undefined}
      {...(primary ? { scope: "row", role: "rowheader" } : { role: "cell" })}
      className={cn(
        // Only a value that may be cut short gives way to its neighbours.
        "min-w-0",
        !truncate && !wrap && "columns:min-w-fit",
        "[overflow-wrap:anywhere] columns:[overflow-wrap:normal]",
        primary ? "order-first col-span-2 text-left font-normal group-has-[[data-actions]_:is(a,button)]/row:pr-24 columns:order-none columns:col-span-1 columns:pr-0!" : "text-micro text-ink-2 columns:text-ui columns:text-ink",
        align === "end" ? "tabular-nums columns:text-right columns:whitespace-nowrap" : !truncate && !wrap && "columns:whitespace-nowrap",
        truncate && "columns:truncate",
        // As tall as a line, so that what it holds is level with the name of the record.
        actions && "absolute top-3 right-0 z-10 flex h-lh items-center justify-end text-ui columns:static",
        className,
      )}
    >
      {label !== undefined && <span className="text-ink-3 columns:hidden">{label} </span>}
      {actions ? <div className="flex items-center justify-end gap-1 has-aria-[haspopup=menu]:-mr-2">{children}</div> : children}
    </Cell>
  );
};

/** A line under a row, or in place of the rows, across every column. It never widens them. `inset` starts it at the second. */
export const TableSpan = ({ inset = false, className, ...props }: Styled<ComponentProps<"td">> & { readonly inset?: boolean }) => (
  <tr role="row" className="col-span-full grid grid-cols-subgrid border-b border-hairline">
    <td {...props} role="cell" className={cn("col-span-full w-0 min-w-full", inset && "columns:col-start-2", className)} />
  </tr>
);

/** For the one link that names a record: the whole row opens it. Whatever else can be pressed in the row needs `relative z-10`. */
export const ROW_LINK =
  "font-medium text-ink no-underline outline-none after:absolute after:inset-0 focus-visible:after:rounded-sm focus-visible:after:outline-(length:--focus-width) focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus";

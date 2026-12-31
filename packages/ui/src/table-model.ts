import {
  type Column,
  type Row,
  type RowData,
  type SortingState,
  type ColumnFiltersState,
  columnFacetingFeature,
  columnFilteringFeature,
  columnVisibilityFeature,
  constructFilterFn,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  createTableHook,
  globalFilteringFeature,
  metaHelper,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
  tableFeatures,
} from "@tanstack/react-table";
import type { ReactNode } from "react";

/**
 * What every data table shares: TanStack Table with its features bound once, so a table is its columns and its rows and
 * nothing else. `tableColumns<Row>()` makes a column that reads a value from the row. The table sorts, searches and
 * filters by that value, and the cell only decides how it looks.
 *
 * A value that is missing is `undefined`, never `null`, and sorts last in both directions. Give a moment as a number, so
 * that newest first is a sort by size and a search never finds digits inside a date: only text is searched. A column to
 * filter by holds the word its cell shows, so that a filter reads as its rows do.
 */
export interface TableColumnMeta {
  /** `end` is for counts, amounts and times. The column is then no wider than what it holds. */
  readonly align?: "start" | "end";
  /** The column with the longest text. It is the one that is cut short where there is not room for every column. */
  readonly grow?: boolean;
  /** Names the record, and leads a stacked row. The first column does, unless another says so. */
  readonly primary?: boolean;
  /** In a stacked row: `hide` leaves it out, `label` says its heading beside it, `line` gives it a line of its own. */
  readonly narrow?: "hide" | "label" | "line" | "corner";
  /** Offers its values as a filter above the table, each with its count. */
  readonly facet?: boolean;
  /** What can be done to the row, as `actionsColumn` makes it. */
  readonly actions?: boolean;
}

/** The text values one cell holds: its string, or each string of a list (the environments a gate is seen in). */
export function textValues(value: unknown): readonly string[] {
  if (typeof value === "string") return value === "" ? [] : [value];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item !== "") : [];
}

/** What a facet's filter holds: the chosen values. A row passes when one of its values is among them. */
const oneOf = constructFilterFn({
  filter: (value: unknown, chosen: ReadonlySet<string>) => textValues(value).some((text) => chosen.has(text)),
  autoRemove: (chosen: unknown) => !Array.isArray(chosen) || chosen.length === 0,
  // Resolved once per filter, before any row is tested.
  resolveFilterValue: (chosen: unknown): ReadonlySet<string> => new Set(textValues(chosen)),
});

const features = tableFeatures({
  columnVisibilityFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  columnFacetingFeature,
  rowSortingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  // `auto` picks between these by the column's values: natural order where they hold digits
  // ("NOR-9" before "NOR-10"), plain text otherwise; numbers need no entry.
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
  filterFns: { oneOf },
  columnMeta: metaHelper<TableColumnMeta>(),
});

export type TableFeatureSet = typeof features;

/** One row's searchable text: every string value its searchable columns hold, lower-cased, read once per row. */
const haystacks = new WeakMap<object, string>();

function haystack<TData extends RowData>(row: Row<TableFeatureSet, TData>): string {
  const known = haystacks.get(row);
  if (known !== undefined) return known;
  const parts: string[] = [];
  for (const column of row.table.getAllLeafColumns()) {
    if (!column.getCanGlobalFilter()) continue;
    for (const text of textValues(row.getValue(column.id))) parts.push(text.toLowerCase());
  }
  const text = parts.join("\n");
  haystacks.set(row, text);
  return text;
}

/**
 * The search box's filter. The table asks once per searchable column and keeps a row any of them
 * passes; this answers the same for every column, from the whole row, so "linear comment" finds a
 * row whose source is Linear and whose event is a comment. Every word must appear somewhere.
 */
const search = Object.assign(
  <TData extends RowData>(row: Row<TableFeatureSet, TData>, _columnId: string, words: readonly string[]): boolean => {
    const text = haystack(row);
    return words.every((word) => text.includes(word));
  },
  { resolveFilterValue: (query: unknown): readonly string[] => String(query).toLowerCase().split(/\s+/).filter((word) => word !== "") },
);

export const { createAppColumnHelper: tableColumns, useAppTable: useTable } = createTableHook({
  features,
  globalFilterFn: search,
  // Every column that reads a value is searched. The default asks whether the first row's value is a
  // string or a number, which drops a column whose first row happens to hold nothing, or a list.
  getColumnCanGlobalFilter: () => true,
  // Only the reader leaves a page: new rows keep it.
  autoResetPageIndex: false,
  enableMultiSort: false,
  defaultColumn: { sortUndefined: "last", filterFn: "oneOf" },
});

/**
 * A column of `Row`, as `tableColumns<Row>()` makes them. A list of columns holds different value
 * types, so the element type is the one the helper's own `columns()` accepts.
 */
export type TableColumn<TData extends RowData> = Parameters<ReturnType<typeof tableColumns<TData>>["columns"]>[0][number];

/** The table `useTable` returns: the core table and the adapter's `FlexRender`. */
export type TableOf<TData extends RowData> = ReturnType<typeof useTable<TData>>;

/** A column's header as plain words: its label in the sort and filter controls and in a stacked row. */
export function columnLabel<TData extends RowData>(column: Column<TableFeatureSet, TData, unknown>): string {
  const header = column.columnDef.header;
  return typeof header === "string" ? header : column.id;
}

/** The trailing column of things to do to a row, usually a `RowMenu`. Return `null` for a row with nothing to do. */
export const actionsColumn = <TData extends RowData>(cell: (row: TData) => ReactNode): TableColumn<TData> =>
  tableColumns<TData>().display({ id: "actions", header: "Actions", cell: ({ row }) => cell(row.original), meta: { actions: true } });

/** How a reader has arranged a table. */
export interface TableView {
  readonly sorting: SortingState;
  readonly search: string;
  readonly filters: ColumnFiltersState;
  /** The page asked for. The table shows its last page when there are no longer that many. */
  readonly pageIndex: number;
  /** Columns the reader has put away, by id. */
  readonly hidden: readonly string[];
}

export const newView = (sorting: SortingState = []): TableView => ({ sorting, search: "", filters: [], pageIndex: 0, hidden: [] });

/** A view and how to change it, for an app that keeps it: in the address, or so that Back finds the table as it was left. */
export type TableViewState = readonly [view: TableView, change: (patch: (old: TableView) => Partial<TableView>) => void];

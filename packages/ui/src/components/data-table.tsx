"use client";

import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuItemIndicator, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import type { Cell, Column, ColumnVisibilityState, Row as TableRowOf, RowData, RowSelectionState, SortingState } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Columns3, Minus, Search, X } from "lucide-react";
import { type ComponentProps, type Dispatch, Fragment, type ReactNode, type SetStateAction, useId, useMemo, useState } from "react";
import { cn } from "../cn.ts";
import { CONTROL, MENU_ITEM, MENU_POPUP } from "../control.ts";
import { columnLabel, newView, type TableColumn, type TableFeatureSet, type TableOf, type TableView, type TableViewState, textValues, useTable } from "../table-model.ts";
import { Button } from "./button.tsx";
import { ROW_LINK, Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, type TableProps, TableRow, TableSpan, type TableTrack } from "./table.tsx";

export { ROW_LINK } from "./table.tsx";
export { RowMenu, type RowAction } from "./row-menu.tsx";
export { actionsColumn, newView, type TableColumn, type TableColumnMeta, tableColumns, type TableView, type TableViewState } from "../table-model.ts";

type ColumnOf<Row extends RowData> = Column<TableFeatureSet, Row, unknown>;

const count = (n: number): string => n.toLocaleString("en-GB");

/** The fewest rows worth searching or filtering. */
const FILTER_FROM = 8;

const NONE: ColumnVisibilityState = {};

export interface DataTableProps<Row extends RowData> extends Pick<TableProps, "stack" | "density"> {
  /** Its name. */
  readonly label: string;
  /** From `tableColumns<Row>()`. Keep the same array between renders, and the same `data`: a new one rebuilds every row. */
  readonly columns: readonly TableColumn<Row>[];
  readonly data: readonly Row[];
  readonly getRowId: (row: Row) => string;
  /** Shown when there are no rows: what would be here, and how to add the first. */
  readonly empty?: ReactNode;
  /** The rows are on their way. With none to show yet, their places are drawn. */
  readonly loading?: boolean;
  /** What went wrong, and how to try again. It takes the place of the rows. */
  readonly error?: ReactNode;
  /** Adds a search over every text value: its name, as "Search tokens". It shows once there are enough rows to need one. */
  readonly search?: string;
  /** Rows to a page. Without it every row is listed. */
  readonly pageSize?: number;
  /** `false` where the order is the meaning, as on a bill. */
  readonly sortable?: boolean;
  /** The order the rows start in: `[{ id: "used", desc: true }]`. Without it a third press puts them back as they came. */
  readonly initialSorting?: SortingState;
  /** Columns to leave out, by id: `{ owner: false }`. A column left out is still searched. */
  readonly columnVisibility?: ColumnVisibilityState;
  /** Lets the reader choose which columns show. */
  readonly columnChoice?: boolean;
  /** Rows can be ticked. Given those ticked that are listed now, returns the buttons that act on them. */
  readonly bulkActions?: (rows: readonly Row[], clear: () => void) => ReactNode;
  /** What a row opens to show. `null` for a row that has no more to show. */
  readonly detail?: (row: Row) => ReactNode;
  /** Names a row where it is ticked or opened: "ci-runner". */
  readonly rowLabel?: (row: Row) => string;
  /** Keeps the headings in view while the box around the table scrolls. */
  readonly stickyHeader?: boolean;
  /** Cells of several lines share their first line instead of their middle. */
  readonly tall?: boolean;
  /** Said under the table, beside the count. */
  readonly note?: ReactNode;
  /** Props for each row's element. */
  readonly rowProps?: (row: Row) => Omit<ComponentProps<"tr">, "className" | "children">;
  /** Where the app keeps how the table is arranged. Without it the table does, until it leaves the page. */
  readonly view?: TableViewState;
  readonly className?: string;
}

/** A list of records. The rows it is given are all the rows there are: it sorts, searches and pages them itself. */
export function DataTable<Row extends RowData>({
  label,
  columns,
  data,
  getRowId,
  empty = "Nothing here yet.",
  loading = false,
  error,
  search,
  pageSize,
  sortable = true,
  initialSorting,
  columnVisibility = NONE,
  columnChoice = false,
  bulkActions,
  detail,
  rowLabel = getRowId,
  stickyHeader = false,
  tall = false,
  note,
  rowProps,
  view: kept,
  stack = "2xl",
  density = "regular",
  className,
}: DataTableProps<Row>) {
  const own = useOwnView(initialSorting);
  const [view, change] = kept ?? own;
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const size = pageSize ?? Number.POSITIVE_INFINITY;
  const table = useRecords({ columns, data, getRowId, sortable, unsorts: initialSorting === undefined, columnVisibility, view, change, selection, setSelection, size });

  const total = table.getCoreRowModel().rows.length;
  const listed = table.getPrePaginatedRowModel().rows;
  const pages = Math.max(Math.ceil(listed.length / size), 1);
  const page = Math.min(view.pageIndex, pages - 1);
  const rows = page === view.pageIndex ? table.getRowModel().rows : listed.slice(page * size, (page + 1) * size);
  const visible = table.getVisibleLeafColumns();
  const fields = visible.filter((column) => column.columnDef.meta?.actions !== true);
  const primaryId = (fields.find((column) => column.columnDef.meta?.primary === true) ?? fields[0])?.id;
  const filtering = view.search.trim() !== "" || view.filters.length > 0;
  const filterable = total >= FILTER_FROM;
  const chosen = bulkActions ? listed.filter((row) => row.getIsSelected()) : [];
  const clear = (): void => change(() => ({ search: "", filters: [], pageIndex: 0 }));
  const failed = error !== undefined && error !== null && error !== false;
  const waiting = loading && total === 0 && !failed;

  const lead = bulkActions !== undefined || detail !== undefined;
  // Spare width goes to the columns of text. With only one of those, the figures take their share, or it would all go to one gap.
  const natural = visible.map(trackOf);
  const lone = natural.filter((track) => track !== "fit").length < 2;
  const tracks: TableTrack[] = [...(lead ? (["fit"] as const) : []), ...natural.map((track, at) => (lone && visible[at]?.columnDef.meta?.actions !== true && track === "fit" ? "text" : track))];
  const choices = columnChoice ? table.getAllLeafColumns().filter((column) => column.columnDef.meta?.actions !== true && column.id !== primaryId && columnVisibility[column.id] !== false) : [];

  return (
    <div data-stack={stack} className={cn("@container min-w-0", className)} aria-busy={loading || undefined}>
      <Toolbar
        table={table}
        view={view}
        change={change}
        search={filterable ? search : undefined}
        filterable={filterable}
        sortColumns={total > 1 ? fields.filter((column) => column.getCanSort()) : []}
        removable={initialSorting === undefined}
        choices={choices}
        onClear={filtering ? clear : undefined}
        chosen={bulkActions === undefined || total === 0 ? undefined : chosen.length}
        actions={chosen.length === 0 ? undefined : bulkActions?.(chosen.map((row) => row.original), () => setSelection({}))}
        onUnselect={() => setSelection({})}
      />
      <Table label={label} columns={tracks} stack={stack} density={density}>
        <TableHeader sticky={stickyHeader}>
          <TableRow>
            {lead && (
              <TableHead className="gap-1">
                {bulkActions === undefined ? (
                  <span className="sr-only">Details</span>
                ) : (
                  <Tick
                    label={`Select every row of ${label}`}
                    checked={chosen.length === 0 ? false : chosen.length === listed.length ? true : "indeterminate"}
                    onChange={(on) => setSelection(on ? Object.fromEntries(listed.map((row) => [row.id, true])) : {})}
                  />
                )}
              </TableHead>
            )}
            <Headings table={table} sorts={total > 1} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {failed ? (
            <TableSpan className="py-8 text-center">{error}</TableSpan>
          ) : waiting ? (
            <Places columns={visible} lead={lead} rows={Math.min(size, 5)} primaryId={primaryId} />
          ) : total === 0 ? (
            <TableSpan className="py-8 text-center text-ink-2">{empty}</TableSpan>
          ) : rows.length === 0 ? (
            <TableSpan className="py-8 text-center text-ink-2">
              <p className="pb-3">No row matches the search and filters.</p>
              <Button size="sm" onClick={clear}>
                Clear search and filters
              </Button>
            </TableSpan>
          ) : (
            rows.map((row) => (
              <DataRow
                key={row.id}
                row={row}
                name={rowLabel(row.original)}
                primaryId={primaryId}
                tall={tall}
                selectable={bulkActions !== undefined}
                selected={bulkActions !== undefined && row.getIsSelected()}
                lead={lead}
                detail={detail?.(row.original)}
                open={opened.has(row.id)}
                onOpen={() => setOpened((old) => (old.has(row.id) ? new Set([...old].filter((id) => id !== row.id)) : new Set(old).add(row.id)))}
                rowProps={rowProps?.(row.original)}
              />
            ))
          )}
        </TableBody>
        {!failed && !waiting && rows.length > 0 && visible.some((column) => column.columnDef.footer !== undefined) && <Totals table={table} lead={lead} primaryId={primaryId} />}
      </Table>
      {!failed && !waiting && (filterable || pages > 1 || note !== undefined) && (
        <div className="grid min-h-11 grid-cols-2 items-center gap-x-6 pt-2 text-micro text-ink-3 columns:flex columns:justify-between">
          {/* Always here, so that a search says how many it found. */}
          <p role="status" className={cn("tabular-nums", pages === 1 && "col-span-2")}>
            {standing({ page, pages, size, matched: listed.length, total, filtering })}
            {note !== undefined && <> · {note}</>}
          </p>
          {pages > 1 && <Pager label={label} page={page} pages={pages} onPage={(pageIndex) => change(() => ({ pageIndex }))} />}
        </div>
      )}
    </div>
  );
}

/** The headings. One that sorts is a button. */
const Headings = <Row extends RowData>({ table, sorts }: { readonly table: TableOf<Row>; readonly sorts: boolean }) =>
  table.getHeaderGroups().flatMap((group) =>
    group.headers.map((header) => {
        const { column } = header;
        const { actions = false, align = "start" } = column.columnDef.meta ?? {};
        const sortable = sorts && column.getCanSort();
        const sorted = column.getIsSorted();
        return (
          <TableHead key={header.id} align={align} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : sortable ? "none" : undefined}>
            {actions ? (
              <span className="sr-only">Actions</span>
            ) : sortable ? (
              <SortHeading column={column} end={align === "end"}>
                <table.FlexRender header={header} />
              </SortHeading>
            ) : (
              <table.FlexRender header={header} />
            )}
          </TableHead>
        );
      }),
    );

const Totals = <Row extends RowData>({ table, lead, primaryId }: { readonly table: TableOf<Row>; readonly lead: boolean; readonly primaryId: string | undefined }) => (
  <TableFooter>
    {table.getFooterGroups().map((group) => (
      <TableRow key={group.id}>
        {lead && <TableCell className="hidden columns:block" />}
        {group.headers.map((header) => (
          <TableCell key={header.id} align={header.column.columnDef.meta?.align ?? "start"} primary={header.column.id === primaryId} className={cn("text-ink", header.column.columnDef.footer === undefined && "hidden columns:block")}>
            <table.FlexRender footer={header} />
          </TableCell>
        ))}
      </TableRow>
    ))}
  </TableFooter>
);

interface RecordsOptions<Row extends RowData> extends Pick<DataTableProps<Row>, "columns" | "data" | "getRowId"> {
  readonly sortable: boolean;
  /** A third press puts the rows back as they came. */
  readonly unsorts: boolean;
  readonly columnVisibility: ColumnVisibilityState;
  readonly view: TableView;
  readonly change: TableViewState[1];
  readonly selection: RowSelectionState;
  readonly setSelection: Dispatch<SetStateAction<RowSelectionState>>;
  readonly size: number;
}

/** The rows as the reader has arranged them. */
function useRecords<Row extends RowData>({ columns, data, getRowId, sortable, unsorts, columnVisibility, view, change, selection, setSelection, size }: RecordsOptions<Row>): TableOf<Row> {
  // A row keeps what its columns read until it is rebuilt, and rows are rebuilt only for new data. A copy for new columns
  // makes them read again whatever the columns close over.
  const rowData = useMemo(() => [...data], [data, columns]);
  return useTable({
    data: rowData,
    columns,
    getRowId,
    state: {
      sorting: view.sorting,
      globalFilter: view.search,
      columnFilters: view.filters,
      pagination: { pageIndex: view.pageIndex, pageSize: size },
      columnVisibility: { ...columnVisibility, ...Object.fromEntries(view.hidden.map((id) => [id, false])) },
      rowSelection: selection,
    },
    // Whatever changes which rows are listed, or their order, goes back to the first page.
    onSortingChange: (next) => change((old) => ({ sorting: typeof next === "function" ? next(old.sorting) : next, pageIndex: 0 })),
    onColumnFiltersChange: (next) => change((old) => ({ filters: typeof next === "function" ? next(old.filters) : next, pageIndex: 0 })),
    onRowSelectionChange: setSelection,
    enableSorting: sortable,
    enableSortingRemoval: unsorts,
  });
}

function useOwnView(sorting: SortingState | undefined): TableViewState {
  const [view, setView] = useState<TableView>(() => newView(sorting));
  return [view, (patch) => setView((old) => ({ ...old, ...patch(old) }))];
}

function trackOf<Row extends RowData>(column: ColumnOf<Row>): TableTrack {
  const { actions, align, grow } = column.columnDef.meta ?? {};
  return actions === true || align === "end" ? "fit" : grow === true ? "long" : "text";
}

/** Which rows are listed, in words. */
function standing({ page, pages, size, matched, total, filtering }: { readonly page: number; readonly pages: number; readonly size: number; readonly matched: number; readonly total: number; readonly filtering: boolean }): string {
  if (pages > 1) return `${count(page * size + 1)}–${count(Math.min(matched, (page + 1) * size))} of ${count(matched)}${filtering ? `, from ${count(total)}` : ""}`;
  return filtering ? `${count(matched)} of ${count(total)}` : `${count(total)} ${total === 1 ? "row" : "rows"}`;
}

/**
 * One cell's content. It calls the column's `cell`, where `FlexRender` makes it a component: a page that makes its columns
 * again would then hand React a new component, which replaces the cell's elements and drops a focus or a click on its way.
 */
function CellContent<Row extends RowData>({ cell }: { readonly cell: Cell<TableFeatureSet, Row> }) {
  const draw = cell.column.columnDef.cell;
  return <>{typeof draw === "function" ? draw(cell.getContext()) : draw}</>;
}

/** Its second column starts at the half of the table, whatever room its ticks take from the first. */
const HALF = "grid-cols-[minmax(0,1fr)_calc(50cqw-0.75rem)] columns:grid-cols-subgrid";

interface DataRowProps<Row extends RowData> {
  readonly row: TableRowOf<TableFeatureSet, Row>;
  readonly name: string;
  readonly primaryId: string | undefined;
  readonly tall: boolean;
  readonly selectable: boolean;
  readonly selected: boolean;
  readonly lead: boolean;
  readonly detail: ReactNode;
  readonly open: boolean;
  readonly onOpen: () => void;
  readonly rowProps: Omit<ComponentProps<"tr">, "className" | "children"> | undefined;
}

function DataRow<Row extends RowData>({ row, name, primaryId, tall, selectable, selected, lead, detail, open, onOpen, rowProps }: DataRowProps<Row>) {
  const detailId = useId();
  const cells = row.getVisibleCells();
  const opens = detail !== undefined && detail !== null && detail !== false;
  const corner = cells.some(({ column }) => column.columnDef.meta?.narrow === "corner");
  return (
    <Fragment>
      <TableRow {...rowProps} selected={selected} align={tall ? "top" : "middle"} className={cn(lead && (selectable && opens ? `${HALF} pl-17 columns:pl-0` : `${HALF} pl-9 columns:pl-0`), opens && open && "border-transparent")}>
        {lead && (
          <TableCell className="absolute top-2.5 left-0 z-10 flex items-center gap-1 columns:static">
            {selectable && <Tick label={`Select ${name}`} checked={selected} onChange={(on) => row.toggleSelected(on)} />}
            {opens && (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={detailId}
                aria-label={`Details of ${name}`}
                onClick={onOpen}
                className="group/open relative -my-1 -ml-1.5 grid size-7 cursor-pointer place-items-center rounded-sm text-ink-2 transition-colors duration-(--time-press) after:absolute after:-inset-1 hover:bg-ink/6 hover:text-ink"
              >
                <ChevronRight aria-hidden="true" className="size-4 transition-transform duration-(--time-press) ease-out group-aria-expanded/open:rotate-90" />
              </button>
            )}
          </TableCell>
        )}
        {cells.map((cell) => {
          const { actions, align = "start", grow = false, narrow } = cell.column.columnDef.meta ?? {};
          if (actions === true) {
            return (
              <TableCell key={cell.id} actions>
                <CellContent cell={cell} />
              </TableCell>
            );
          }
          const primary = cell.column.id === primaryId;
          return (
            <TableCell
              key={cell.id}
              align={align}
              primary={primary}
              truncate={grow && !tall}
              wrap={grow && tall}
              label={narrow === "label" ? columnLabel(cell.column) : undefined}
              className={cn(
                primary && corner && "pr-24 columns:pr-0",
                narrow === "hide" && "hidden columns:block",
                narrow === "line" && "col-span-2 columns:col-span-1",
                narrow === "corner" && "absolute top-3 right-0 columns:static",
              )}
            >
              <CellContent cell={cell} />
            </TableCell>
          );
        })}
      </TableRow>
      {opens && open && (
        <TableSpan id={detailId} inset={lead} className={cn("pt-1 pb-4", lead && (selectable ? "pl-17 columns:pl-0" : "pl-9 columns:pl-0"))}>
          {detail}
        </TableSpan>
      )}
    </Fragment>
  );
}

/** Where rows will be, drawn at the size they will have. */
const Places = <Row extends RowData>({ columns, lead, rows, primaryId }: { readonly columns: readonly ColumnOf<Row>[]; readonly lead: boolean; readonly rows: number; readonly primaryId: string | undefined }) => (
  <>
    {Array.from({ length: rows }, (_, row) => (
      <TableRow key={row} aria-hidden="true" className="before:hidden">
        {lead && <TableCell className="hidden columns:block" />}
        {columns.map((column, at) => {
          const end = column.columnDef.meta?.align === "end";
          return (
            <TableCell key={column.id} primary={column.id === primaryId} className="py-1">
              <span className={cn("block h-3 rounded-xs bg-ink/10 motion-safe:animate-pulse", end ? "ml-auto w-12" : ["w-32", "w-24", "w-28"][(row + at) % 3])} />
            </TableCell>
          );
        })}
      </TableRow>
    ))}
    <tr role="row" className="sr-only">
      <td role="cell">Loading</td>
    </tr>
  </>
);

/** A box to tick, small enough for a row, with room around it for a finger. */
const Tick = ({ label, checked, onChange }: { readonly label: string; readonly checked: boolean | "indeterminate"; readonly onChange: (on: boolean) => void }) => (
  <Checkbox
    aria-label={label}
    checked={checked}
    onCheckedChange={(on) => onChange(on === true)}
    className="group/check relative z-10 mr-1 grid size-5 shrink-0 cursor-pointer place-items-center rounded-xs border-(length:--control-width) border-control-line bg-panel text-segment-ink transition-colors duration-(--time-press) after:absolute after:-inset-2 hover:border-ink data-checked:border-segment data-checked:bg-segment data-indeterminate:border-segment data-indeterminate:bg-segment"
  >
    <CheckboxIndicator>
      <Check aria-hidden="true" className="size-3.5 stroke-3 group-data-indeterminate/check:hidden" />
      <Minus aria-hidden="true" className="hidden size-3.5 stroke-3 group-data-indeterminate/check:block" />
    </CheckboxIndicator>
  </Checkbox>
);

const NEXT = { asc: "Sort ascending", desc: "Sort descending" } as const;

/** A heading that sorts. At rest it is only its word: the arrows come with the pointer or the keyboard. */
function SortHeading<Row extends RowData>({ column, end, children }: { readonly column: ColumnOf<Row>; readonly end: boolean; readonly children: ReactNode }) {
  const sorted = column.getIsSorted();
  const next = column.getNextSortingOrder();
  const Arrow = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown;
  return (
    <>
      <span className="columns:hidden">{children}</span>
      <button
        type="button"
        title={next === false ? "Clear sorting" : NEXT[next]}
        onClick={() => column.toggleSorting()}
        className={cn(
          "group/sort relative hidden h-7 cursor-pointer items-center rounded-sm transition-colors duration-(--time-press) before:absolute before:-inset-x-1.5 before:inset-y-0 before:-z-10 before:rounded-sm hover:text-ink hover:before:bg-ink/6 columns:inline-flex",
          // Room for both arrows, where a heading that ends its column follows one that starts its own.
          !end && "columns:mr-2",
          sorted !== false && "text-ink",
        )}
      >
        {children}
        {/* Outside the word, in the gap between columns, so the word stays on the column's edge. */}
        <Arrow aria-hidden="true" className={cn("absolute top-2 size-3", end ? "right-full mr-1" : "left-full ml-1", sorted === false && "opacity-0 transition-opacity duration-(--time-press) group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100")} />
      </button>
    </>
  );
}

interface ToolbarProps<Row extends RowData> {
  readonly table: TableOf<Row>;
  readonly view: TableView;
  readonly change: TableViewState[1];
  readonly search: string | undefined;
  readonly filterable: boolean;
  readonly sortColumns: readonly ColumnOf<Row>[];
  readonly removable: boolean;
  readonly choices: readonly ColumnOf<Row>[];
  /** While a search or a filter is in force. */
  readonly onClear: (() => void) | undefined;
  /** How many rows are ticked, where they can be. */
  readonly chosen: number | undefined;
  readonly actions: ReactNode;
  readonly onUnselect: () => void;
}

/**
 * What stands over the table. Over stacked rows it lies on their two columns. Ticking rows puts what can be done to them
 * in its place, and it keeps its room, so no row moves from under a finger.
 */
function Toolbar<Row extends RowData>({ table, view, change, search, filterable, sortColumns, removable, choices, onClear, chosen, actions, onUnselect }: ToolbarProps<Row>) {
  const filters = filterable
    ? table
        .getAllLeafColumns()
        .filter((column) => column.columnDef.meta?.facet === true)
        .map((column) => ({ column, values: valuesOf(table.getCoreRowModel().rows.map((row): unknown => row.getValue(column.id))) }))
        .filter(({ values }) => values.length > 1)
    : [];
  const ticked = chosen !== undefined && chosen > 0;
  const always = search !== undefined || filters.length > 0 || choices.length > 0 || chosen !== undefined;
  if (!always && sortColumns.length === 0) return null;
  return (
    <div className="relative">
      {ticked && (
        <div role="toolbar" aria-label="Selected rows" className={cn(OVER, "absolute inset-x-0 bottom-0")}>
          <div className="flex min-w-0 items-center justify-between gap-1 columns:justify-start">
            <p role="status" className="text-ui font-semibold tabular-nums">
              {count(chosen)} selected
            </p>
            <button type="button" aria-label="Clear selection" onClick={onUnselect} className={cn(STEP, "-mr-2 columns:mr-0")}>
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="flex min-w-0 gap-2 *:flex-1 columns:*:flex-none">{actions}</div>
        </div>
      )}
      <div className={cn(OVER, !always && "columns:hidden", ticked && "invisible **:transition-none")}>
        {search !== undefined && (
          <div className="relative col-span-2 columns:w-64">
            <Search aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-ink-3" />
            <input
              type="text"
              role="searchbox"
              aria-label={search}
              placeholder={search}
              value={view.search}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => change(() => ({ search: event.target.value, pageIndex: 0 }))}
              onKeyDown={(event) => {
                if (event.key === "Escape" && view.search !== "") change(() => ({ search: "", pageIndex: 0 }));
              }}
              className={cn(CONTROL, "h-11 px-9 sm:h-9 sm:text-ui")}
            />
          </div>
        )}
        {filters.map(({ column, values }) => (
          <Filter key={column.id} column={column} values={values} />
        ))}
        {chosen !== undefined && search === undefined && filters.length === 0 && <p className="text-ui text-ink-3">None selected</p>}
        {sortColumns.length > 0 && <SortMenu columns={sortColumns} removable={removable} onReset={() => table.resetSorting(true)} />}
        {onClear !== undefined && (
          <Button size="sm" variant="ghost" onClick={onClear}>
            <X aria-hidden="true" />
            Clear
          </Button>
        )}
        {choices.length > 0 && (
          <TickMenu
            className="ml-auto hidden columns:inline-flex"
            label="Choose columns"
            face={
              <>
                <Columns3 aria-hidden="true" />
                Columns
              </>
            }
            items={choices.map((column) => ({ id: column.id, label: columnLabel(column), on: !view.hidden.includes(column.id) }))}
            onChange={(id, on) => change((old) => ({ hidden: on ? old.hidden.filter((one) => one !== id) : [...old.hidden, id] }))}
          />
        )}
      </div>
    </div>
  );
}

interface TickMenuProps {
  readonly label: string;
  readonly face: ReactNode;
  readonly items: readonly { readonly id: string; readonly label: string; readonly on: boolean; readonly hint?: string }[];
  readonly onChange: (id: string, on: boolean) => void;
  readonly onClear?: (() => void) | undefined;
  readonly className?: string;
}

/** A button that opens a list to tick. It stays open, because more than one is often ticked. */
const TickMenu = ({ label, face, items, onChange, onClear, className }: TickMenuProps) => (
  <Menu>
    <MenuTrigger aria-label={label} className={cn(MENU_BUTTON, className)}>
      {face}
      <ChevronDown aria-hidden="true" className="ml-auto text-ink-2" />
    </MenuTrigger>
    <MenuContent align="start" sideOffset={4} collisionPadding={16} className={MENU_POPUP}>
      {items.map(({ id, label: text, on, hint }) => (
        <MenuCheckboxItem key={id} value={id} label={text} checked={on} closeOnSelect={false} onCheckedChange={(next) => onChange(id, next)} className={cn(MENU_ITEM, "group/tick")}>
          <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-xs border border-control-line group-data-highlighted/tick:border-current">
            <MenuItemIndicator>
              <Check className="size-3! stroke-3" />
            </MenuItemIndicator>
          </span>
          <span className="min-w-0 flex-1 truncate">{text}</span>
          {hint !== undefined && <span className="pl-3 text-micro text-ink-3 tabular-nums group-data-highlighted/tick:text-segment-ink">{hint}</span>}
        </MenuCheckboxItem>
      ))}
      {onClear !== undefined && (
        <>
          <MenuSeparator className="my-1 border-t border-hairline" />
          <MenuItem value="clear" label="Clear filter" onSelect={onClear} className={MENU_ITEM}>
            Clear filter
          </MenuItem>
        </>
      )}
    </MenuContent>
  </Menu>
);

/** Two columns, the same as a stacked row has. Beside columns, one line. */
const OVER = "grid min-h-14 grid-cols-2 items-center gap-x-6 gap-y-2 pb-3 columns:flex columns:flex-wrap columns:gap-2";

const MENU_BUTTON =
  "inline-flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-sm border border-control-line bg-panel px-3 text-ui font-semibold text-ink transition-colors duration-(--time-press) hover:border-ink aria-expanded:border-ink sm:h-9 [&_svg]:size-4 [&_svg]:shrink-0";

/** One column's values, each with how many rows it would leave under the other filters. */
function Filter<Row extends RowData>({ column, values }: { readonly column: ColumnOf<Row>; readonly values: readonly string[] }) {
  const label = columnLabel(column);
  const chosen = textValues(column.getFilterValue());
  const counts: ReadonlyMap<unknown, number> = column.getFacetedUniqueValues();
  const set = (next: readonly string[]): void => column.setFilterValue(next.length === 0 ? undefined : next);
  return (
    <TickMenu
      label={chosen.length === 0 ? `Filter by ${label.toLowerCase()}` : `${label}: ${chosen.join(", ")}. Change filter`}
      face={
        <>
          {label}
          {chosen.length > 0 && <span className="max-w-40 min-w-0 truncate border-l border-hairline-strong pl-2 font-normal">{chosen.length === 1 ? chosen[0] : `${chosen.length} chosen`}</span>}
        </>
      }
      items={values.map((value) => ({ id: value, label: value, on: chosen.includes(value), hint: count(counts.get(value) ?? 0) }))}
      onChange={(value, on) => set(on ? [...chosen, value] : chosen.filter((one) => one !== value))}
      onClear={chosen.length === 0 ? undefined : () => set([])}
    />
  );
}

/** Sorts stacked rows, which show no headings to press. */
function SortMenu<Row extends RowData>({ columns, removable, onReset }: { readonly columns: readonly ColumnOf<Row>[]; readonly removable: boolean; readonly onReset: () => void }) {
  const active = columns.find((column) => column.getIsSorted() !== false);
  return (
    <label className={cn(MENU_BUTTON, "relative has-focus-visible:border-ink columns:hidden")}>
      <span className="sr-only">Sort by</span>
      <select
        className="w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-6 outline-none"
        value={active === undefined ? "" : `${active.id}:${String(active.getIsSorted())}`}
        onChange={(event) => {
          const at = event.target.value.lastIndexOf(":");
          const column = columns.find(({ id }) => id === event.target.value.slice(0, at));
          if (column) column.toggleSorting(event.target.value.endsWith(":desc"));
          else onReset();
        }}
      >
        {(removable || active === undefined) && <option value="">Sort by</option>}
        {columns.flatMap((column) =>
          (column.getFirstSortDir() === "desc" ? (["desc", "asc"] as const) : (["asc", "desc"] as const)).map((way) => (
            <option key={`${column.id}:${way}`} value={`${column.id}:${way}`}>
              {columnLabel(column)} {way === "asc" ? "↑" : "↓"}
            </option>
          )),
        )}
      </select>
      {/* A filter beside it can carry the same column's name, so this one shows that it sorts. */}
      <ArrowUpDown aria-hidden="true" className="pointer-events-none absolute right-3 text-ink-2" />
    </label>
  );
}

const STEP =
  "relative grid size-8 cursor-pointer place-items-center rounded-sm text-ink-2 transition-colors duration-(--time-press) after:absolute after:-inset-1.5 hover:bg-ink/6 hover:text-ink aria-disabled:cursor-not-allowed aria-disabled:text-ink-3 aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";

/** A step that cannot be taken is not `disabled`, so that reaching the last page does not lose the keyboard its place. */
const Pager = ({ label, page, pages, onPage }: { readonly label: string; readonly page: number; readonly pages: number; readonly onPage: (page: number) => void }) => (
  <nav aria-label={`Pages of ${label}`} className="-mx-2 flex items-center justify-between gap-1 columns:ml-0">
    <button type="button" aria-label="Previous page" aria-disabled={page === 0} onClick={() => page > 0 && onPage(page - 1)} className={STEP}>
      <ChevronLeft aria-hidden="true" className="size-4" />
    </button>
    <span className="px-1 tabular-nums">
      Page {count(page + 1)} of {count(pages)}
    </span>
    <button type="button" aria-label="Next page" aria-disabled={page >= pages - 1} onClick={() => page < pages - 1 && onPage(page + 1)} className={STEP}>
      <ChevronRight aria-hidden="true" className="size-4" />
    </button>
  </nav>
);

/** A column's text values, the commonest first and then by name. */
function valuesOf(values: readonly unknown[]): readonly string[] {
  const tally = new Map<string, number>();
  for (const value of values) for (const text of textValues(value)) tally.set(text, (tally.get(text) ?? 0) + 1);
  return [...tally].toSorted(([a, n], [b, m]) => m - n || a.localeCompare(b)).map(([value]) => value);
}

/** The link that names a record, for an app without a router. With one, put `ROW_LINK` on its own link. */
export const RowLink = ({ className, ...props }: ComponentProps<"a">) => <a {...props} className={cn(ROW_LINK, className)} />;

import { Badge, Button, RowMenu, Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow, toast } from "@sibylline-labs/ui";
import { actionsColumn, DataTable, RowLink, tableColumns } from "@sibylline-labs/ui/data-table";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Section, Specimen, Specimens } from "./specimen.tsx";

interface Booking {
  readonly id: string;
  readonly route: string;
  readonly rider: string;
  readonly fare: "Advance" | "Off-peak" | "Anytime";
  readonly state: "Travelled" | "Booked" | "Refunded";
  readonly seats: number;
  readonly pence: number;
  readonly leaves: number;
}

const ROUTES = ["London King's Cross to Edinburgh Waverley", "Leeds to York", "Bristol Temple Meads to Cardiff Central", "Manchester Piccadilly to London Euston", "Inverness to Kyle of Lochalsh"] as const;
const RIDERS = ["Ada Okafor", "Bram de Vries", "Priya Raman", "Tomasz Wiśniewski"] as const;
const FARES = ["Advance", "Off-peak", "Anytime"] as const;
const STATES = ["Travelled", "Travelled", "Booked", "Refunded"] as const;

const pick = <T,>(from: readonly [T, ...T[]], at: number): T => from[at % from.length] ?? from[0];

/** The same on every render, and enough to search, filter and page. */
const BOOKINGS: readonly Booking[] = Array.from({ length: 34 }, (_, at) => ({
  id: `7QX${(at * 7919 + 1000).toString(36).toUpperCase()}`,
  route: pick(ROUTES, at),
  rider: pick(RIDERS, at * 3 + 1),
  fare: pick(FARES, at),
  state: pick(STATES, at),
  seats: (at % 4) + 1,
  pence: 1240 + ((at * 1733) % 9400),
  leaves: Date.UTC(2026, 10, 28, 9, 18) - at * 61_200_000,
}));

const PEOPLE = [
  { name: "Ada Okafor", can: "Change the train, choose seats and ask for a refund, until the day of travel." },
  { name: "Bram de Vries", can: "Choose seats." },
] as const;

const money = (pence: number): string => `£${(pence / 100).toFixed(2)}`;
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const booking = tableColumns<Booking>();

const COLUMNS = booking.columns([
  booking.accessor("route", { id: "route", header: "Route", meta: { grow: true }, cell: ({ getValue }) => <RowLink href="#tables">{getValue()}</RowLink> }),
  booking.accessor("rider", { id: "rider", header: "Rider", meta: { facet: true } }),
  booking.accessor("fare", { id: "fare", header: "Fare", meta: { facet: true } }),
  booking.accessor("state", { id: "state", header: "State", meta: { facet: true }, cell: ({ getValue }) => <Badge tone={getValue() === "Refunded" ? "warn" : "neutral"}>{getValue()}</Badge> }),
  booking.accessor("seats", { id: "seats", header: "Seats", meta: { align: "end", narrow: "label" } }),
  booking.accessor("pence", { id: "price", header: "Price", meta: { align: "end" }, cell: ({ getValue }) => money(getValue()) }),
  booking.accessor("leaves", { id: "leaves", header: "Leaves", sortDescFirst: true, meta: { align: "end" }, cell: ({ getValue }) => <span className="text-ink-2">{day.format(getValue())}</span> }),
  actionsColumn<Booking>(({ id }) => (
    <RowMenu
      label={`Actions for ${id}`}
      actions={[
        { id: "change", label: "Change", icon: <Pencil aria-hidden="true" />, onSelect: () => toast(`Change ${id}`) },
        { id: "refund", label: "Refund", icon: <Trash2 aria-hidden="true" />, tone: "danger", onSelect: () => toast(`Refund ${id}?`) },
      ]}
    />
  )),
]);

const SHORT = booking.columns([
  booking.accessor("route", { id: "route", header: "Route", meta: { grow: true }, footer: "Total" }),
  booking.accessor("state", { id: "state", header: "State" }),
  booking.accessor("pence", { id: "price", header: "Price", meta: { align: "end" }, cell: ({ getValue }) => money(getValue()), footer: ({ table }) => money(table.getCoreRowModel().rows.reduce((sum, { original }) => sum + original.pence, 0)) }),
]);

const FEW = BOOKINGS.slice(0, 4);
const NONE: readonly Booking[] = [];
const idOf = ({ id }: Booking): string => id;

const LINES = [
  { item: "Advance single", detail: "Two adults", count: 2, pence: 6840 },
  { item: "Seat reservation", detail: "Coach C, 21 and 22", count: 2, pence: 0 },
  { item: "Bicycle space", detail: "Leeds to York only", count: 1, pence: 350 },
] as const;

const States = () => {
  const [state, setState] = useState<"loading" | "empty" | "failed">("loading");
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {(["loading", "empty", "failed"] as const).map((name) => (
          <Button key={name} size="sm" variant={name === state ? "primary" : "secondary"} aria-pressed={name === state} onClick={() => setState(name)}>
            {name === "loading" ? "Loading" : name === "empty" ? "Empty" : "Failed"}
          </Button>
        ))}
      </div>
      <DataTable
        label="Bookings in each state"
        columns={SHORT}
        data={NONE}
        getRowId={idOf}
        loading={state === "loading"}
        empty="No bookings yet. Find a train to make the first."
        error={state === "failed" ? "The bookings did not load. Reload the page to try again." : undefined}
      />
    </div>
  );
};

const Use = ({ says, wide = false, children }: { readonly says: string; readonly wide?: boolean; readonly children: ReactNode }) => (
  <div className={`grid min-w-0 content-start gap-4 ${wide ? "md:col-span-2" : ""}`}>
    <p className="text-ui text-ink-2">{says}</p>
    {children}
  </div>
);

export const Tables = () => (
  <Section id="tables" title="Tables">
    <Specimens>
      <Specimen of="data-table" wide>
        <div className="grid gap-x-10 gap-y-12 md:grid-cols-2">
        <Use wide says="A list to search, filter, sort and page">
        <DataTable label="Bookings" columns={COLUMNS} data={BOOKINGS} getRowId={idOf} stack="4xl" search="Search bookings" pageSize={8} initialSorting={[{ id: "leaves", desc: true }]} columnChoice note="The last 90 days" />
        </Use>
        <Use wide says="Rows to act on together">
        <DataTable
          label="Bookings to refund"
          columns={COLUMNS}
          data={FEW}
          getRowId={idOf}
          rowLabel={({ route }) => route}
          stack="4xl"
          bulkActions={(rows) => (
            <Button size="sm" variant="danger" onClick={() => toast(`Refund ${rows.length}?`)}>
              Refund
            </Button>
          )}
        />
        </Use>
        <Use says="Rows that open, set close for a panel">
        <DataTable
          label="Bookings with details"
          columns={SHORT}
          data={FEW}
          getRowId={idOf}
          rowLabel={({ route }) => route}
          density="compact"
          stack="never"
          detail={({ rider, seats, fare }) => (
            <p className="text-ui text-ink-2">
              {rider} booked {seats === 1 ? "one seat" : `${seats} seats`} at the {fare} fare. Tickets are held at the station until the train leaves.
            </p>
          )}
        />
        </Use>
        <Use says="Before there are rows">
        <States />
        </Use>
        </div>
      </Specimen>
      <Specimen of="table">
        <div className="grid gap-8">
        <Table columns={["long", "fit", "fit"]} stack="never" label="What you paid for">
          <TableCaption>What you paid for</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead align="end">Count</TableHead>
              <TableHead align="end">Price</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {LINES.map(({ item, detail, count, pence }) => (
              <TableRow key={item}>
                <TableCell primary>
                  {item}
                  <span className="block text-micro text-ink-3">{detail}</span>
                </TableCell>
                <TableCell align="end">{count}</TableCell>
                <TableCell align="end">{money(pence)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell primary>Total</TableCell>
              <TableCell />
              <TableCell align="end">{money(LINES.reduce((sum, { pence }) => sum + pence, 0))}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
        <Table columns={["text", "long", "fit"]} stack="md" label="Who can change this booking" className="max-w-xl">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>What they can do</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {PEOPLE.map(({ name, can }) => (
              <TableRow key={name} align="top">
                <TableCell primary>{name}</TableCell>
                <TableCell wrap className="col-span-2 columns:col-span-1">
                  {can}
                </TableCell>
                <TableCell actions>
                  <Button variant="ghost" size="sm" onClick={() => toast(`Remove ${name}?`)}>
                    Remove<span className="sr-only"> {name}</span>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </div>
      </Specimen>
      <Specimen of="row-menu">
        <div>
          <RowMenu label="Actions for this booking" actions={[{ id: "change", label: "Change", onSelect: () => toast("Change this booking") }, { id: "refund", label: "Refund", tone: "danger", onSelect: () => toast("Refund this booking?") }]} />
        </div>
      </Specimen>
    </Specimens>
  </Section>
);

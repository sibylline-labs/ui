import { ArmedInterlock, Button, buttonVariants, CopyButton, SegmentedControl, Tabs, toast, Toaster } from "@sibylline-labs/ui";
import { ArrowRight, Settings } from "lucide-react";
import { useState } from "react";
import { PaletteSpecimen } from "./palette.tsx";
import { Section, Specimen, Specimens } from "./specimen.tsx";

const VIEWS = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
] as const;

const FARES = [
  { value: "advance", label: "Advance single, one train only" },
  { value: "offpeak", label: "Off-peak return, any train after 09:30" },
] as const;

const PANELS = [
  { value: "journey", label: "Journey", panel: <p className="type-row text-ink-2">Two trains, one change at York.</p> },
  { value: "tickets", label: "Tickets", panel: <p className="type-row text-ink-2">Two advance singles, standard class.</p> },
  { value: "receipts", label: "Receipts", panel: <p className="type-row text-ink-2">Paid on 4 March, and settled the same day.</p> },
] as const;

const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 1500));

export function Actions() {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("week");
  const [released, setReleased] = useState(0);
  return (
    <Section id="actions" title="Actions">
      <Specimens>
        <Specimen of="button">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary">
              Continue <ArrowRight aria-hidden="true" />
            </Button>
            <Button>Go back</Button>
            <Button variant="ghost">Skip</Button>
            <Button variant="danger">Cancel booking</Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" disabled>
              Continue
            </Button>
            <Button disabled>Go back</Button>
            <Button variant="primary" pending>
              Saving
            </Button>
            <Button onClick={wait}>Check again</Button>
            <Button size="sm">Small</Button>
            <Button size="icon" aria-label="Settings">
              <Settings aria-hidden="true" />
            </Button>
            <a href="#fields" className={buttonVariants({ size: "sm" })}>
              A link
            </a>
          </div>
        </Specimen>
        <Specimen of="command-palette">
          <PaletteSpecimen />
        </Specimen>
        <Specimen of="copy-button">
          <pre className="reg-night whitespace-pre-wrap rounded-md p-4 type-code [overflow-wrap:anywhere]">
            <code>bunx shadcn add @sibylline-labs/button</code>
          </pre>
          <div>
            <CopyButton text="bunx shadcn add @sibylline-labs/button">Copy command</CopyButton>
          </div>
        </Specimen>
        <Specimen of="segmented-control">
          <SegmentedControl aria-label="Range" value={view} onValueChange={setView} options={VIEWS} />
          <SegmentedControl aria-label="Fare" defaultValue="advance" options={FARES} stack />
        </Specimen>
        <Specimen of="tabs">
          <Tabs label="Booking" items={PANELS} />
        </Specimen>
        <Specimen of="armed-interlock">
          <ArmedInterlock
            title="Release the funds"
            consequence="Sends £12,400.00 to the supplier. It cannot be called back."
            fireLabel="Release £12,400.00"
            onFire={() => setReleased((count) => count + 1)}
          />
          <p role="status" className="type-ui text-ink-2">
            Released {released} {released === 1 ? "time" : "times"}
          </p>
        </Specimen>
        <Specimen of="toaster">
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void toast.success("Ticket saved", { description: "It is in your wallet, and works without a signal." })}>
              Save ticket
            </Button>
            <Button
              onClick={() =>
                void toast.error("Payment refused", {
                  description: "Your bank did not say why.",
                  action: { label: "Retry", onAction: () => void toast("Trying again") },
                })
              }
            >
              Pay
            </Button>
          </div>
          <Toaster />
        </Specimen>
      </Specimens>
    </Section>
  );
}

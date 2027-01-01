import {
  Badge,
  Band,
  Banner,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogClose,
  Disclosure,
  Ledger,
  LedgerRow,
  MetricStrip,
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Seal,
  Sheet,
  Status,
  Tooltip,
  TooltipArrow,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@sibylline-labs/ui";
import { Bookmark, Info, ShieldCheck } from "lucide-react";
import { Section, Specimen, Specimens } from "./specimen.tsx";

const TAKINGS = [
  { label: "Taken today", value: "£18,204.50", note: "1,204 tickets" },
  { label: "Refunded, including delay claims still being checked", value: "£312.00", note: "9 claims", tone: "danger" },
  { label: "On time", value: "94.2%", note: "Up 1.1 points", tone: "ok" },
  { label: "Waiting to settle", value: "£2,050.10", note: "By 17:00", tone: "warn" },
] as const;

const SHORT = [
  { label: "Fare", value: "£64.00" },
  { label: "Saved with a railcard", value: "£21.30", tone: "accent" },
  { label: "Changes", value: "1" },
] as const;

export const Surfaces = () => (
  <Section id="surfaces" title="Surfaces and feedback">
    <Specimens>
      <Specimen of="metric-strip" wide>
        <MetricStrip metrics={TAKINGS} />
        <MetricStrip metrics={SHORT} stack className="mt-4" />
      </Specimen>
      <Specimen of="banner" wide>
        <div className="grid gap-4">
          <Banner label="Demonstrator" tag="Demonstrator">
            These tickets are test tickets and do not open a barrier. <a href="#surfaces">Why?</a>
          </Banner>
          <Banner label="Phase" tag="Alpha" tone="phase">
            This is a new service. <a href="#surfaces">Your feedback</a> will help us to improve it.
          </Banner>
        </div>
      </Specimen>
      <Specimen of="card">
        <Card render={<section aria-label="On the panel" />}>
          <p className="type-body">On the panel</p>
          <p className="type-ui text-ink-2">A sheet that lies on the page.</p>
        </Card>
        <Card on="night">
          <p className="type-body">On the night register</p>
          <p className="type-ui text-ink-2">Everything inside it follows.</p>
        </Card>
      </Specimen>
      <Specimen of="ledger-row">
        <Ledger>
          <LedgerRow label="Edinburgh to York" note="4 Mar, 10:30" figure>
            £42.00
          </LedgerRow>
          <LedgerRow label="York to London King's Cross" note="4 Mar, 13:02" figure>
            £22.00
          </LedgerRow>
          <LedgerRow label="Railcard" figure>
            −£21.30
          </LedgerRow>
          <LedgerRow label="Paid" total="settled">
            £42.70
          </LedgerRow>
        </Ledger>
      </Specimen>
      <Specimen of="seal">
        <div className="flex flex-wrap gap-6">
          <Seal of="rcpt_01 £42.70" strike />
          <Seal of="rcpt_02 £42.70" className="w-32">
            Paid
          </Seal>
        </div>
      </Specimen>
      <Specimen of="status">
        <div className="grid gap-2">
          <Status tone="ask">Waiting for you to confirm the fare change before the hold expires</Status>
          <Status tone="busy">Checking with the operator</Status>
          <Status tone="good">Confirmed</Status>
          <Status tone="bad">Refused</Status>
          <Status tone="quiet">Expired</Status>
        </div>
      </Specimen>
      <Specimen of="badge">
        <div className="flex flex-wrap gap-2">
          <Badge>LNER 1E05</Badge>
          <Badge tone="accent">First</Badge>
          <Badge tone="ok">
            <ShieldCheck aria-hidden="true" /> Verified
          </Badge>
          <Badge tone="warn">3 seats left</Badge>
          <Badge tone="danger">Cancelled</Badge>
        </div>
      </Specimen>
      <Specimen of="disclosure">
        <div>
          <Disclosure summary="What if I miss my connection?" defaultOpen>
            Take the next train of the same operator. Your ticket stays valid.
          </Disclosure>
          <Disclosure summary="Can I change the date?" className="border-t-0">
            Up to the evening before, for the difference in fare.
          </Disclosure>
        </div>
      </Specimen>
      <Specimen of="dialog">
        <div>
          <Dialog
            trigger={<Button>Cancel booking</Button>}
            title="Cancel this booking?"
            description="Both tickets stop working at once. We refund £42.70 to your card."
            actions={
              <>
                <DialogClose render={<Button variant="danger">Cancel booking</Button>} />
                <DialogClose render={<Button>Keep it</Button>} />
              </>
            }
          />
        </div>
      </Specimen>
      <Specimen of="sheet">
        <div className="flex flex-wrap gap-3">
          <Sheet trigger={<Button>Open wallet</Button>} title="Wallet" description="Tickets on this device." footer={<Button>Add a ticket</Button>}>
            <p className="type-row text-ink-2">Two tickets for 4 March.</p>
          </Sheet>
          <Sheet trigger={<Button>Share</Button>} title="Share this journey" side="bottom">
            <p className="type-row text-ink-2">Anyone with the link sees the times and not the tickets.</p>
          </Sheet>
          <Sheet
            trigger={<Button>Inspect train</Button>}
            title="LNER 1E05"
            description="Edinburgh to London King's Cross · stays open while you use the page."
            modal={false}
          >
            <div className="grid gap-4">
              <p className="type-row text-ink-2">
                Set <code className="type-code text-ink">modal=&#123;false&#125;</code> for a panel beside the page with no scrim, focus trap or scroll lock.
              </p>
              <Ledger>
                <LedgerRow label="Next stop">York, platform 3</LedgerRow>
                <LedgerRow label="Status">On time</LedgerRow>
                <LedgerRow label="Coaches">9, standard and first</LedgerRow>
              </Ledger>
            </div>
          </Sheet>
        </div>
      </Specimen>
      <Specimen of="popover">
        <div className="flex flex-wrap gap-3">
          <Popover>
            <PopoverTrigger render={<Button>Seat options</Button>} />
            <PopoverContent align="start">
              <PopoverArrow />
              <PopoverHeader>
                <PopoverTitle>Seat preferences</PopoverTitle>
                <PopoverDescription>Applied when the operator allocates your coach.</PopoverDescription>
              </PopoverHeader>
              <div className="grid gap-3">
                <Checkbox label="Quiet coach" defaultChecked />
                <Checkbox label="Window seat" />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <PopoverClose render={<Button variant="primary" size="sm">Save</Button>} />
                <PopoverClose render={<Button variant="ghost" size="sm">Close</Button>} />
              </div>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger render={<Button variant="ghost">Fare rules</Button>} />
            <PopoverContent side="top" align="start">
              <PopoverHeader>
                <PopoverTitle>Off-Peak Return</PopoverTitle>
                <PopoverDescription>Valid on any off-peak service for one month.</PopoverDescription>
              </PopoverHeader>
              <p className="type-ui text-ink-2">Break of journey is permitted on both legs. Refundable up to 28 days after expiry.</p>
              <div>
                <PopoverClose render={<Button size="sm">Done</Button>} />
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </Specimen>
      <Specimen of="tooltip">
        <div className="flex flex-wrap items-center gap-3">
          <Tooltip shortcut="mod+s">
            <TooltipTrigger
              render={
                <Button variant="secondary" size="icon" aria-label="Save journey">
                  <Bookmark aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent>
              <TooltipArrow />
              Save journey
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<Button variant="secondary">Export receipt</Button>} />
            <TooltipContent side="bottom">Downloads a PDF copy of this ticket</TooltipContent>
          </Tooltip>
          <Tooltip toggleable>
            <TooltipTrigger
              render={
                <Button variant="ghost" size="icon" aria-label="About hold time">
                  <Info aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent>
              <TooltipArrow />
              Fares are held for 15 minutes while you pay.
            </TooltipContent>
          </Tooltip>
        </div>
      </Specimen>
    </Specimens>
    <div data-specimen="band" className="-mx-4 min-w-0 sm:-mx-6">
      <Band>
        <h3 className="type-h3">A band on its own register</h3>
        <p className="type-body max-w-copy text-ink-2">The heading, the text and the button below are the same components as above.</p>
        <div>
          <Button variant="primary">Continue</Button>
        </div>
      </Band>
    </div>
  </Section>
);

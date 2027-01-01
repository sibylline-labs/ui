import { Button, Checkbox, Combobox, Field, FieldAction, FieldRow, Input, RadioGroup, Select, Switch, Textarea } from "@sibylline-labs/ui";
import { Section, Specimen, Specimens } from "./specimen.tsx";
import { STATIONS } from "./stations.ts";

const CLASSES = [
  { value: "standard", label: "Standard" },
  { value: "first", label: "First", hint: "+£34.00" },
  { value: "sleeper", label: "Sleeper", hint: "+£80.00" },
  { value: "motorail", label: "Motorail", disabled: true },
] as const;

const DELIVERY = [
  { value: "mobile", label: "Mobile ticket in the app", description: "Saved to your wallet and works offline at the barrier.", hint: "Free" },
  { value: "collect", label: "Collect at the station", description: "Print at any ticket machine with the card you paid with.", hint: "Free" },
  { value: "post", label: "First-class post", description: "Too close to departure for this journey.", hint: "+£3.50", disabled: true },
] as const;

export const Fields = () => (
  <Section id="fields" title="Fields">
    <Specimens>
      <Specimen of="field" wide>
        <FieldRow className="sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Email" description="Where the ticket is sent.">
            <Input type="email" defaultValue="rider@example.com" />
          </Field>
          <Field label="Booking reference" error="A reference is eight letters or numbers.">
            <Input defaultValue="7QX2" />
          </Field>
          <FieldAction>
            <Button variant="secondary">Find booking</Button>
          </FieldAction>
        </FieldRow>
      </Specimen>
      <Specimen of="input">
        <Field label="Name on ticket">
          <Input placeholder="As on your railcard" autoComplete="name" />
        </Field>
        <Field label="Railcard number">
          <Input disabled defaultValue="Add a railcard first" />
        </Field>
      </Specimen>
      <Specimen of="combobox">
        <Field label="From">
          <Combobox options={STATIONS} defaultValue="KGX" emptyLabel="No station matches" toggleLabel="Show stations for From" />
        </Field>
        <Field label="To" description="A station, or its three-letter code.">
          <Combobox options={STATIONS} placeholder="Edinburgh, or EDB" emptyLabel="No station matches" toggleLabel="Show stations for To" />
        </Field>
      </Specimen>
      <Specimen of="select">
        <Field label="Class">
          <Select options={CLASSES} defaultValue="standard" />
        </Field>
        <Field label="Seat">
          <Select options={["Window", "Aisle", "Table"].map((label) => ({ value: label, label }))} placeholder="No preference" />
        </Field>
      </Specimen>
      <Specimen of="textarea">
        <Field label="Assistance" description="Tell station staff what would help.">
          <Textarea placeholder="A ramp at both ends" />
        </Field>
      </Specimen>
      <Specimen of="checkbox">
        <div>
          <Checkbox label="Two people travel together" description="A third off both fares with a Two Together railcard." defaultChecked />
          <Checkbox label="Keep my receipt" />
          <Checkbox label="Some of the seats" checked="indeterminate" />
          <Checkbox label="Bicycle space" description="None left on this train." disabled />
        </div>
      </Specimen>
      <Specimen of="switch">
        <div className="divide-y divide-hairline">
          <Switch label="Delay alerts" description="A message when your train is late." defaultChecked />
          <Switch label="Platform alerts" />
          <Switch label="Seat offers" disabled />
        </div>
      </Specimen>
      <Specimen of="radio-group">
        <Field label="Ticket delivery" description="Choose how you want to travel.">
          <RadioGroup name="delivery" defaultValue="mobile" options={DELIVERY} />
        </Field>
      </Specimen>
    </Specimens>
  </Section>
);

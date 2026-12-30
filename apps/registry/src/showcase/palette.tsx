import {
  CommandPalette,
  CommandPaletteTrigger,
  type PaletteCommand,
  setSkin,
  SKIN_NAMES,
  skins,
  Switch,
  toast,
  useCommandContext,
  useCommands,
} from "@sibylline-labs/ui";
import { Blocks, Clock, FileJson, Hash, Paintbrush, Receipt, TrainFront, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { RegistryItem } from "../../scripts/registry.ts";

const install = (name: string): string => `bunx shadcn add @sibylline-labs/${name}`;

async function copyInstall(name: string): Promise<void> {
  await navigator.clipboard.writeText(install(name));
  toast.success("Copied", { description: install(name) });
}

/** Asked for when the page opens, as an app would ask its own server. */
async function everyItem(): Promise<readonly PaletteCommand[]> {
  const reply = await fetch("/r/registry.json");
  if (!reply.ok) throw new Error(`the registry answered ${reply.status}`);
  const { items } = (await reply.json()) as { readonly items: readonly RegistryItem[] };
  const [components, shared] = [true, false].map((ui) => items.filter(({ type }) => (type === "registry:ui") === ui));
  return [...(components ?? []), ...(shared ?? [])].map(({ name, title, description, type }) => ({
    id: name,
    label: title,
    subtitle: description,
    group: type === "registry:ui" ? "Components" : "Shared files and tokens",
    keywords: [name],
    cliCommand: install(name),
    href: `/r/${name}.json`,
    onSelect: () => copyInstall(name),
    actions: [{ id: "source", label: "Read its source", icon: <FileJson />, shortcut: "mod+shift+e", onSelect: () => location.assign(`/r/${name}.json`) }],
  }));
}

const COMMANDS: readonly PaletteCommand[] = [
  {
    id: "install",
    label: "Install a component",
    subtitle: "Copies its shadcn command",
    group: "Registry",
    icon: <Blocks />,
    keywords: ["add", "shadcn"],
    items: everyItem,
  },
  {
    id: "skin",
    label: "Change the skin",
    group: "Registry",
    icon: <Paintbrush />,
    keywords: ["theme", "colours", ...SKIN_NAMES],
    items: SKIN_NAMES.map((name) => ({ id: name, label: skins[name].label, keepOpen: true, onSelect: () => setSkin(name, { inUrl: true }) })),
  },
];

const wait = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time));

/** The page's own palette, which ⌘K opens. */
export function ShowcasePalette({ parts }: { readonly parts: readonly { readonly href: string; readonly label: string }[] }) {
  const places = useMemo(() => parts.map(({ href, label }) => ({ id: href, label: `Go to ${label.toLowerCase()}`, group: "Sections", icon: <Hash />, href })), [parts]);
  useCommands("places", places);
  useCommands("registry", COMMANDS);
  return <CommandPalette storageKey="sibylline-ui:showcase-palette" />;
}

const BOOKING = { kind: "booking", id: "bk_0412", title: "Edinburgh to York", subtitle: "4 March, 10:30" } as const;

/** A part of a page with commands of its own, and something on it to look at. */
export function PaletteSpecimen() {
  const [looking, setLooking] = useState(false);
  const [last, setLast] = useState("Nothing run yet");
  const commands = useMemo<readonly PaletteCommand[]>(
    () => [
      {
        id: "refund",
        label: "Refund this booking",
        subtitle: "Shift+Enter keeps the seat",
        group: "Booking",
        icon: <Undo2 />,
        scope: "wallet",
        focusMatch: true,
        cliCommand: "trains refund bk_0412",
        onSelect: ({ focus }) => setLast(`Refunded ${focus?.title ?? "the last booking"}`),
        onSecondarySelect: () => setLast("Refunded, and kept the seat"),
        secondaryLabel: "Refund and keep the seat",
        actions: [{ id: "receipt", label: "Send the receipt", icon: <Receipt />, onSelect: () => setLast("Sent the receipt") }],
      },
      { id: "delays", label: "Check for delays", group: "Booking", icon: <Clock />, onSelect: () => wait(900).then(() => setLast("No delays")) },
      {
        id: "seat",
        label: "Hold a seat",
        subtitle: "The operator refuses",
        group: "Booking",
        icon: <TrainFront />,
        onSelect: async () => {
          await wait(300);
          throw new Error("no seats left");
        },
      },
    ],
    [],
  );
  useCommands("booking", commands);
  useCommandContext({ scope: "wallet", focus: looking ? BOOKING : undefined });
  return (
    <>
      <p className="type-ui text-ink-2">Every command on this page, a few keys away. The more you use one the higher it stands.</p>
      <div className="flex flex-wrap items-center gap-3">
        <CommandPaletteTrigger />
        <CommandPaletteTrigger compact label="Search, in a small space" />
      </div>
      <Switch label="Look at a booking" description="Its commands then come first." checked={looking} onCheckedChange={setLooking} />
      <p role="status" className="type-ui text-ink-2">
        {last}
      </p>
    </>
  );
}

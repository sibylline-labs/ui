"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { MoreHorizontal } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { cn } from "../cn.ts";
import { MENU_ITEM, MENU_POPUP } from "../control.ts";

export interface RowAction {
  readonly id: string;
  readonly label: string;
  readonly icon?: ReactNode;
  /** `danger` is for one that removes or revokes. Ask before doing it. */
  readonly tone?: "plain" | "danger";
  readonly disabled?: boolean;
  /** Given the button that opened the menu, so a dialog can hand focus back to it. */
  readonly onSelect: (opener: HTMLElement) => void;
}

/** What can be done to one row. Something that cannot be undone is then one deliberate step away, not beside every record. */
export const RowMenu = ({ label, actions }: { /** Names the row: "Actions for ci-runner". */ readonly label: string; readonly actions: readonly RowAction[] }) => {
  const opener = useRef<HTMLButtonElement>(null);
  if (actions.length === 0) return null;
  return (
    <Menu>
      <MenuTrigger
        ref={opener}
        aria-label={label}
        className="relative z-10 grid size-8 cursor-pointer place-items-center rounded-sm text-ink-2 transition-colors duration-(--time-press) after:absolute after:-inset-1.5 hover:bg-ink/6 hover:text-ink aria-expanded:bg-ink/6"
      >
        <MoreHorizontal aria-hidden="true" className="size-4" />
      </MenuTrigger>
      <MenuContent align="end" sideOffset={4} collisionPadding={16} className={MENU_POPUP}>
        {actions.map(({ id, label: text, icon, tone = "plain", disabled = false, onSelect }) => (
          <MenuItem key={id} value={id} label={text} disabled={disabled} onSelect={() => opener.current && onSelect(opener.current)} className={cn(MENU_ITEM, tone === "danger" && "text-danger")}>
            {icon}
            {text}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};

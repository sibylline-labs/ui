"use client";

import { Menu } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "../cn.ts";
import { Button } from "./button.tsx";
import { Sheet } from "./sheet.tsx";

export interface NavItem {
  readonly href: string;
  readonly label: string;
}

export interface NavHeaderProps {
  readonly brand: ReactNode;
  readonly items: readonly NavItem[];
  /** The `href` of the page it is on. */
  readonly current?: string;
  /** Stays in the bar at every width. */
  readonly actions?: ReactNode;
  /** In the bar on a desktop, and at the foot of the menu below that. */
  readonly preferences?: ReactNode;
  readonly navLabel?: string;
  readonly menuLabel?: string;
  readonly closeLabel?: string;
  readonly className?: string;
}

const LINK = "flex items-center text-ink-2 no-underline hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink";

/** The bar across the top. Below `lg` its links and preferences move into a sheet. */
export function NavHeader({
  brand,
  items,
  current,
  actions,
  preferences,
  navLabel = "Main",
  menuLabel = "Menu",
  closeLabel = "Close menu",
  className,
}: NavHeaderProps) {
  const [open, setOpen] = useState(false);
  const mark = (href: string) => (href === current ? "page" : undefined);
  return (
    <>
      <header className={cn("reg-masthead", className)}>
        <div className="mx-auto flex min-h-16 max-w-site items-center gap-4 px-4 sm:px-6">
          <div className="mr-auto min-w-0 lg:mr-4">{brand}</div>
          <nav aria-label={navLabel} className="mr-auto hidden self-stretch lg:flex">
            {items.map(({ href, label }) => (
              <a
                key={href}
                href={href}
                aria-current={mark(href)}
                className={cn(LINK, "border-y-3 border-transparent px-3 type-ui aria-[current=page]:border-b-accent")}
              >
                {label}
              </a>
            ))}
          </nav>
          {preferences !== undefined && <div className="hidden shrink-0 lg:block">{preferences}</div>}
          {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
          <Button size="icon" aria-label={menuLabel} aria-haspopup="dialog" onClick={() => setOpen(true)} className="lg:hidden">
            <Menu aria-hidden="true" />
          </Button>
        </div>
      </header>
      {/* Beside the header and not in it, so the sheet stands on the page's register and not the masthead's. */}
      <Sheet open={open} onOpenChange={(next) => setOpen(next)} title={menuLabel} closeLabel={closeLabel} footer={preferences}>
        <nav aria-label={navLabel}>
          <ul className="grid list-none divide-y divide-hairline border-y border-hairline p-0">
            {items.map(({ href, label }) => (
              <li key={href}>
                <a
                  href={href}
                  aria-current={mark(href)}
                  onClick={() => setOpen(false)}
                  className={cn(LINK, "min-h-13 border-l-3 border-transparent px-3 type-body aria-[current=page]:border-l-accent")}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Sheet>
    </>
  );
}

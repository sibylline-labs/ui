"use client";

import { Menu } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { cn } from "../cn.ts";
import { Button } from "./button.tsx";
import { Sheet } from "./sheet.tsx";

export interface NavItem<Href extends string = string> {
  readonly href: Href;
  readonly label: string;
  /** Drawn quieter, for links most visitors do not need. */
  readonly quiet?: boolean;
}

/** What the header asks of a link. */
export interface NavLinkProps<Href extends string = string> {
  readonly href: Href;
  readonly className: string;
  readonly children: string;
  readonly "aria-current": "page" | undefined;
  readonly onClick?: () => void;
}

export interface NavHeaderProps<Href extends string = string> {
  readonly brand: ReactNode;
  readonly items: readonly NavItem<Href>[];
  /** Draws each link, for a router's own link component. A plain `<a>` without it. */
  readonly renderLink?: (props: NavLinkProps<Href>) => ReactNode;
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
const defaultLink = ({ children, ...props }: NavLinkProps): ReactNode => <a {...props}>{children}</a>;

/**
 * The bar across the top. Below `lg` its links and preferences move into a sheet. From `lg` to `xl` the links take a row of their
 * own under the brand and preferences, so six links and a pair of switchers fit at 1024px. From `xl` all of it is one row.
 */
export function NavHeader<Href extends string = string>({
  brand,
  items,
  renderLink = defaultLink,
  current,
  actions,
  preferences,
  navLabel = "Main",
  menuLabel = "Menu",
  closeLabel = "Close menu",
  className,
}: NavHeaderProps<Href>) {
  const [open, setOpen] = useState(false);
  const mark = (href: string) => (href === current ? "page" : undefined);
  return (
    <>
      <header className={cn("reg-masthead", className)}>
        <div className="mx-auto flex max-w-site flex-wrap items-center gap-x-4 px-4 sm:px-6">
          <div className="mr-auto flex min-h-16 min-w-0 items-center xl:mr-4">{brand}</div>
          <nav aria-label={navLabel} className="order-last hidden min-h-12 w-full self-stretch border-t border-hairline lg:flex xl:order-none xl:mr-auto xl:min-h-16 xl:w-auto xl:border-t-0">
            {items.map(({ href, label, quiet }) => (
              <Fragment key={href}>
                {renderLink({
                  href,
                  "aria-current": mark(href),
                  className: cn(
                    LINK,
                    "border-y-3 border-transparent px-3 type-ui aria-[current=page]:border-b-accent",
                    quiet && "font-normal text-ink-3",
                  ),
                  children: label,
                })}
              </Fragment>
            ))}
          </nav>
          {preferences !== undefined && <div className="hidden shrink-0 lg:block">{preferences}</div>}
          {actions !== undefined && <div className="flex min-h-16 shrink-0 items-center gap-2">{actions}</div>}
          <Button size="icon" aria-label={menuLabel} aria-haspopup="dialog" onClick={() => setOpen(true)} className="my-3 lg:hidden">
            <Menu aria-hidden="true" />
          </Button>
        </div>
      </header>
      {/* Beside the header and not in it, so the sheet stands on the page's register and not the masthead's. */}
      <Sheet open={open} onOpenChange={(next) => setOpen(next)} title={menuLabel} closeLabel={closeLabel} footer={preferences}>
        <nav aria-label={navLabel}>
          <ul className="grid list-none divide-y divide-hairline border-y border-hairline p-0">
            {items.map(({ href, label, quiet }) => (
              <li key={href}>
                {renderLink({
                  href,
                  "aria-current": mark(href),
                  onClick: () => setOpen(false),
                  className: cn(
                    LINK,
                    "min-h-13 border-l-3 border-transparent px-3 type-body aria-[current=page]:border-l-accent",
                    quiet && "text-ink-3",
                  ),
                  children: label,
                })}
              </li>
            ))}
          </ul>
        </nav>
      </Sheet>
    </>
  );
}

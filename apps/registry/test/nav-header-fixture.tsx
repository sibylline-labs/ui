/**
 * Test-only browser fixture for `apps/registry/test/nav-header.test.ts`.
 * Mounts a single-landmark page with real `NavHeader` and real `@tanstack/react-router` `<Link>`
 * so Chrome tests exercise compiled Tailwind CSS, skin tokens, `renderLink`, `quiet`, and mobile `Sheet` dismissal.
 */
import { Badge, NavHeader, type NavItem, SkinSwitcher } from "@sibylline-labs/ui";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
  useRouterState,
} from "@tanstack/react-router";
import { useState } from "react";
import { createRoot } from "react-dom/client";

type RegisteredPath = "/" | "/graph-lab";

const TANSTACK_ITEMS: readonly NavItem<RegisteredPath>[] = [
  { href: "/", label: "Overview" },
  { href: "/graph-lab", label: "Architecture", quiet: true },
];

const SIX_ITEMS: readonly NavItem[] = [
  { href: "#departures", label: "Departures" },
  { href: "#fares", label: "Fares" },
  { href: "#wallet", label: "Wallet" },
  { href: "#proofs", label: "Proofs", quiet: true },
  { href: "#architecture", label: "Architecture", quiet: true },
  { href: "#docs", label: "Docs", quiet: true },
];

function TanStackShell() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <>
      <NavHeader
        brand={<p className="type-h3 whitespace-nowrap">Rail Service</p>}
        items={TANSTACK_ITEMS}
        current={pathname}
        renderLink={({ href, ...props }) => <Link to={href} data-router-link="tanstack" {...props} />}
        actions={<Badge>Live</Badge>}
        preferences={<SkinSwitcher label="Skin" className="lg:w-88" />}
      />
      <main className="mx-auto max-w-site px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </>
  );
}

function createFixtureRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: TanStackShell });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <section data-route="/">
        <h1 className="type-h2">Overview</h1>
        <p className="type-body text-ink-2">Primary route content.</p>
      </section>
    ),
  });
  const graphLabRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/graph-lab",
    component: () => (
      <section data-route="/graph-lab">
        <h1 className="type-h2">Architecture</h1>
        <p className="type-body text-ink-2">Quiet route content.</p>
      </section>
    ),
  });
  const routeTree = rootRoute.addChildren([indexRoute, graphLabRoute]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

function SixLinkCase({ customLink, initialCurrent }: { readonly customLink: boolean; readonly initialCurrent: string }) {
  const [current, setCurrent] = useState(initialCurrent);
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <NavHeader
        brand={<p className="type-h3 whitespace-nowrap">Rail Service</p>}
        items={SIX_ITEMS}
        current={current}
        {...(customLink
          ? {
              renderLink: ({ href, onClick, children, ...props }) => (
                <a
                  href={href}
                  data-router-link="custom"
                  {...props}
                  onClick={(event) => {
                    event.preventDefault();
                    setCurrent(href);
                    setClicks((count) => count + 1);
                    onClick?.();
                  }}
                >
                  {children}
                </a>
              ),
            }
          : {})}
        actions={<Badge>Live</Badge>}
        preferences={<SkinSwitcher label="Skin" className="lg:w-88" />}
      />
      <main className="mx-auto max-w-site px-4 py-8 sm:px-6">
        <h1 className="type-h2">Active: {current}</h1>
        <p className="type-body text-ink-2" data-click-count={clicks}>
          Navigated {clicks} times.
        </p>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode") ?? "tanstack";
const initial = params.get("current") ?? (mode === "tanstack" ? "/" : "#departures");

if (mode === "tanstack") {
  const router = createFixtureRouter(initial);
  createRoot(root).render(<RouterProvider router={router as never} />);
} else {
  createRoot(root).render(<SixLinkCase customLink={mode === "custom"} initialCurrent={initial} />);
}

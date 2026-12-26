"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAppBase } from "@/components/ActionsProvider";

const links = [
  { href: "/budget", label: "Budget", icon: "M4 7h16v12H4zM4 11h16M8 15h3" },
  { href: "/accounts", label: "Accounts", icon: "M4 10l8-5 8 5M6 10v7M10 10v7M14 10v7M18 10v7M4 19h16" },
  { href: "/transactions", label: "Transactions", icon: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01", badgeKey: "uncategorized" as const },
  { href: "/insights", label: "Insights", icon: "M5 19V11M12 19V5M19 19v-6" },
  { href: "/settings", label: "Settings", icon: "M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4" },
] as const;

function NavIcon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

function navClass(active: boolean) {
  // Hover styles only on real hover pointers — iOS sticky :hover was leaving
  // a “pressed” look when the route never committed.
  return `touch-manipulation relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold tracking-tight ${
    active ? "text-moss-600" : "text-ink-500 active:text-ink-800"
  }`;
}

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function UncategorizedBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  const label = count > 99 ? "99+" : String(count);
  return (
    <span
      className="absolute left-1/2 top-0 ml-1.5 inline-flex min-h-[1.1rem] min-w-[1.1rem] items-center justify-center rounded-md px-1 text-[10px] font-bold leading-none bg-coral-500 text-sand-50"
      aria-label={`${count} uncategorized transaction${count === 1 ? "" : "s"}`}
    >
      {label}
    </span>
  );
}

type PendingNav = { href: string; fromPath: string };

function usePendingTab(pathname: string) {
  const [pending, setPending] = useState<PendingNav | null>(null);

  // Pending only applies while we're still on the path we left from. Once the
  // route commits, pathname changes and this becomes null without an effect.
  const pendingHref =
    pending && pending.fromPath === pathname ? pending.href : null;

  // Sync nav-pending flag for realtime refresh gating (external DOM system).
  useEffect(() => {
    document.documentElement.dataset.alteNavPending = pendingHref ? "1" : "";
  }, [pendingHref]);

  // If a soft nav is cancelled, don't leave refresh gated forever.
  useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => {
      setPending(null);
    }, 8_000);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  function beginPending(href: string) {
    if (isActivePath(pathname, href)) return;
    setPending({ href, fromPath: pathname });
  }

  return { pendingHref, beginPending };
}

const WARM_TABS_DELAY_MS = 1_200;

/**
 * Load the other tabs in advance so switching is instant, but only once the
 * screen the user opened has had the connection to itself.
 */
function useWarmTabs(): boolean {
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWarm(true), WARM_TABS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return warm;
}

const TAP_SLOP_PX = 10;

/**
 * Dragging a tab bar does nothing in a native app. iOS would bounce the whole
 * page instead, and React's own touch listeners can't stop that.
 */
function useNoDrag() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startX = 0;
    let startY = 0;
    function onStart(event: TouchEvent) {
      startX = event.touches[0]!.clientX;
      startY = event.touches[0]!.clientY;
    }
    function onMove(event: TouchEvent) {
      const { clientX, clientY } = event.touches[0]!;
      // A finger always moves a little during a tap; leave that alone.
      if (Math.hypot(clientX - startX, clientY - startY) < TAP_SLOP_PX) return;
      if (event.cancelable) event.preventDefault();
    }
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
    };
  }, []);
  return ref;
}

/**
 * Bottom tab bar — phones / narrow viewports only.
 * Sits in normal document flow at the bottom of the app shell (not `fixed`)
 * so mobile Safari/Chrome can’t leave a gap after long actions like Sync now.
 */
export function MobileBottomNav({
  uncategorizedCount = 0,
}: {
  uncategorizedCount?: number;
}) {
  const pathname = usePathname() || "/budget";
  const base = useAppBase();
  const { pendingHref, beginPending } = usePendingTab(pathname);
  const warmTabs = useWarmTabs();
  const navRef = useNoDrag();

  return (
    <nav
      ref={navRef}
      // No link preview, menu or drag when a tab is held.
      onContextMenu={(event) => event.preventDefault()}
      className="touch-none select-none [-webkit-touch-callout:none] shrink-0 border-t border-ink-900/10 bg-sand-50 lg:hidden"
      aria-label="Primary"
    >
      <ul className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5">
        {links.map((link) => {
          const href = `${base}${link.href}`;
          const active =
            pendingHref != null
              ? pendingHref === href
              : isActivePath(pathname, href);
          return (
            <li key={link.href}>
              <Link
                href={href}
                draggable={false}
                prefetch={warmTabs ? true : null}
                className={navClass(active)}
                onClick={() => beginPending(href)}
                onTouchEnd={(event) => {
                  // Drop iOS sticky :hover/:focus after the tap.
                  event.currentTarget.blur();
                }}
              >
                <NavIcon path={link.icon} />
                {link.label}
                {"badgeKey" in link && link.badgeKey === "uncategorized" ? (
                  <UncategorizedBadge count={uncategorizedCount} />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Left sidebar — desktop / large tablets. */
export function DesktopSideNav({
  uncategorizedCount = 0,
}: {
  uncategorizedCount?: number;
}) {
  const pathname = usePathname() || "/budget";
  const base = useAppBase();
  const { pendingHref, beginPending } = usePendingTab(pathname);
  const warmTabs = useWarmTabs();

  return (
    <nav
      className="hidden w-56 shrink-0 flex-col border-r border-ink-900/10 bg-sand-50/60 px-3 py-6 lg:flex"
      aria-label="Primary"
    >
      <p className="px-3 text-sm font-bold text-ink-900">Alte&apos; Budgeting</p>
      <ul className="mt-5 space-y-1">
        {links.map((link) => {
          const href = `${base}${link.href}`;
          const active =
            pendingHref != null
              ? pendingHref === href
              : isActivePath(pathname, href);
          return (
            <li key={link.href}>
              <Link
                href={href}
                prefetch={warmTabs ? true : null}
                onClick={() => beginPending(href)}
                className={`touch-manipulation relative flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold ${
                  active
                    ? "bg-moss-500/12 text-moss-700"
                    : "text-ink-800 [@media(hover:hover)]:hover:bg-sand-100 active:bg-sand-200"
                }`}
              >
                <NavIcon path={link.icon} />
                <span className="ml-3 flex-1">{link.label}</span>
                {"badgeKey" in link &&
                link.badgeKey === "uncategorized" &&
                uncategorizedCount > 0 ? (
                  <span
                    className={`ml-2 inline-flex min-h-[1.25rem] min-w-[1.25rem] items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${
                      "bg-coral-500 text-sand-50"
                    }`}
                    aria-label={`${uncategorizedCount} uncategorized`}
                  >
                    {uncategorizedCount > 99 ? "99+" : uncategorizedCount}
                  </span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

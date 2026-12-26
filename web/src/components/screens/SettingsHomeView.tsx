"use client";

import Link from "next/link";
import { AppLink, useActions, useIsDemo } from "@/components/ActionsProvider";
import { AppShell } from "@/components/AppShell";
import { RequestBankFollowUp } from "@/components/BankSyncOnOpen";
import { FlashError } from "@/components/FlashError";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import type { Flash } from "@/components/screens/AccountsView";
import { SecureSignOutButton } from "@/components/SecureSignOutButton";
import { Panel, secondaryClass } from "@/components/SettingsUi";
import { ThemeToggle } from "@/components/ThemeToggle";
import { timeAgo } from "@/lib/time-ago";

export type BankRow = {
  id: string;
  institution_name: string | null;
  last_synced_at: string | null;
  last_error: string | null;
};

function Row({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <li>
      <AppLink href={href} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
        <span className="min-w-0">
          <span className="block text-base font-semibold text-ink-900">{title}</span>
          <span className="block truncate text-[13px] text-ink-600">{detail}</span>
        </span>
        <span aria-hidden className="text-xl leading-none text-ink-500">
          ›
        </span>
      </AppLink>
    </li>
  );
}

export function SettingsHomeView({
  banks,
  budgetName,
  email,
  canAdmin,
  canEdit,
  flash,
  synced,
}: {
  banks: BankRow[];
  budgetName: string;
  email: string;
  canAdmin: boolean;
  canEdit: boolean;
  flash?: Flash;
  /** Set after a manual sync that the bank will add to shortly. */
  synced?: string;
}) {
  const { syncPlaidNowAction } = useActions();
  const isDemo = useIsDemo();
  const problem = banks.find((bank) => bank.last_error);
  const oldest = banks.map((bank) => bank.last_synced_at ).sort()[0];

  return (
    <AppShell title="Settings">
      <FlashError message={flash?.error} />
      <FlashError message={flash?.notice} tone="success" />
      {synced ? <RequestBankFollowUp key={synced} /> : null}

      <div className="space-y-4">
        {canAdmin ? (
          <section className="card-surface rounded-2xl">
            <ul>
              <Row
                href="/settings/bank"
                title="Bank"
                detail={
                  banks.length === 0
                    ? "Connect a bank to bring in transactions"
                    : banks.map((bank) => bank.institution_name || "Bank").join(", ")
                }
              />
            </ul>
            {banks.length > 0 ? (
              <form
                action={syncPlaidNowAction}
                className="flex items-center justify-between gap-3 border-t border-ink-900/10 px-4 py-2"
              >
                <p suppressHydrationWarning className={`text-sm ${problem ? "font-semibold text-coral-600" : "text-ink-600"}`}>
                  {problem
                    ? `${problem.institution_name || "Your bank"} needs attention`
                    : oldest
                      ? `Updated ${timeAgo(oldest)}`
                      : "Not synced yet"}
                </p>
                <PendingSubmitButton pendingLabel="Syncing…" className={secondaryClass}>
                  Sync now
                </PendingSubmitButton>
              </form>
            ) : null}
          </section>
        ) : null}

        <ul className="card-surface row-divide rounded-2xl">
          <Row href="/settings/budget" title="Budget" detail={isDemo ? budgetName : `${budgetName} · rename, switch or import`} />
          <Row href="/settings/people" title="People" detail="Who can see and change this budget" />
          {canEdit ? (
            <Row href="/settings/changes" title="Undo a change" detail="Edits and deletes from the last 7 days" />
          ) : null}
          <Row href="/settings/account" title="Your account" detail={email || "Name, password and passkeys"} />
          <Row href="/settings/help" title="Help" detail={isDemo ? "About this demo" : "Install on iPhone, or send feedback"} />
        </ul>

        {/* The choice is remembered by the browser, and the demo keeps nothing. */}
        {isDemo ? null : (
          <Panel title="Appearance">
            <ThemeToggle />
          </Panel>
        )}

        {isDemo ? (
          <Link
            href="/"
            className="card-surface flex min-h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold text-coral-600"
          >
            Leave the demo
          </Link>
        ) : (
          <SecureSignOutButton />
        )}
      </div>
    </AppShell>
  );
}

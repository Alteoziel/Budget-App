"use client";

import { AccountsList } from "@/components/AccountsList";
import { AddAccountSection } from "@/components/AddAccountSection";
import { AppShell } from "@/components/AppShell";
import { FlashError } from "@/components/FlashError";
import { Money } from "@/components/Money";
import type { Account } from "@/lib/types";

export type AccountWithBalance = Account & { balanceCents: number; include_in_total: boolean };
export type Flash = { error?: string; notice?: string };

export function AccountsView({ accounts, flash }: { accounts: AccountWithBalance[]; flash?: Flash }) {
  const included = accounts.filter((account) => account.include_in_total);
  const total = included.reduce((sum, account) => sum + account.balanceCents, 0);
  const excludedCount = accounts.length - included.length;

  return (
    <AppShell title="Accounts">
      <FlashError message={flash?.error} />
      <FlashError message={flash?.notice} tone="success" />
      <section className="hero-panel animate-rise rounded-2xl px-4 py-4">
        <p className="text-sm font-semibold opacity-80">
          Total
        </p>
        <p className="mt-1 font-display text-3xl font-bold">
          <Money cents={total} className="text-inherit" />
        </p>
        <p className="mt-1 text-sm opacity-80">
          {accounts.length === 0
            ? "No accounts yet"
            : excludedCount === 0
              ? `${accounts.length} account${accounts.length === 1 ? "" : "s"}`
              : `${included.length} of ${accounts.length} accounts`}
        </p>
      </section>

      <section className="animate-rise-delay mt-5 card-surface overflow-hidden rounded-2xl">
        <AccountsList accounts={accounts} />
      </section>

      <AddAccountSection />
    </AppShell>
  );
}

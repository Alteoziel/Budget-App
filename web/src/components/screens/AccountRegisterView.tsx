"use client";

import { AppLink } from "@/components/ActionsProvider";
import { AppShell } from "@/components/AppShell";
import { DeleteAccountButton } from "@/components/DeleteAccountButton";
import { FlashError } from "@/components/FlashError";
import { Money } from "@/components/Money";
import { RegisterAccountMenu } from "@/components/RegisterAccountMenu";
import { RegisterTransactions } from "@/components/RegisterTransactions";
import type { Flash } from "@/components/screens/AccountsView";
import { TransactionMatchSuggestions } from "@/components/TransactionMatchSuggestions";
import type { Account, Transaction } from "@/lib/types";

export function AccountRegisterView({
  account,
  transactions,
  balanceCents,
  categories,
  accounts,
  matchSuggestions,
  today,
  flash,
  menuKey,
}: {
  account: Account;
  transactions: Transaction[];
  balanceCents: number;
  categories: Array<{ id: string; name: string; groupName: string }>;
  accounts: Array<{ id: string; name: string }>;
  matchSuggestions: React.ComponentProps<typeof TransactionMatchSuggestions>["suggestions"];
  today: string;
  flash?: Flash;
  /** Changes after a save, so the open form starts fresh. */
  menuKey?: string;
}) {
  return (
    <AppShell title={account.name} subtitle={
        <AppLink href="/accounts" className="inline-flex min-h-9 items-center text-sm font-semibold text-moss-600">
          ← All accounts
        </AppLink>
      }>
      <FlashError message={flash?.error} />
      <FlashError message={flash?.notice} tone="success" />

      <div className="space-y-5">
        <RegisterAccountMenu
          key={menuKey ?? flash?.notice ?? flash?.error ?? "menu"}
          accountId={account.id}
          balanceCents={balanceCents}
          categories={categories}
          today={today}
        />

        <section className="hero-panel animate-rise rounded-2xl px-4 py-4">
          <p className="text-sm font-semibold opacity-80">
            Balance
          </p>
          <p className="mt-1 font-display text-3xl font-bold">
            <Money cents={balanceCents} className="text-inherit" />
          </p>
        </section>

        <TransactionMatchSuggestions
          accountId={account.id}
          suggestions={matchSuggestions}
        />

        <section className="animate-rise-delay card-surface overflow-hidden rounded-2xl">
          <RegisterTransactions
            accountId={account.id}
            transactions={transactions}
            categories={categories}
            accounts={accounts}
          />
        </section>

        <details>
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-coral-600">
            Delete this account
          </summary>
          <DeleteAccountButton accountId={account.id} accountName={account.name} />
        </details>
      </div>
    </AppShell>
  );
}

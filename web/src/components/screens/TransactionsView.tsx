"use client";

import { AddTransactionFab } from "@/components/AddTransactionFab";
import { AppLink } from "@/components/ActionsProvider";
import { AppShell } from "@/components/AppShell";
import { FlashError } from "@/components/FlashError";
import { RegisterTransactions } from "@/components/RegisterTransactions";
import type { Flash } from "@/components/screens/AccountsView";
import type { Transaction } from "@/lib/types";

export function TransactionsView({
  transactions,
  categories,
  accounts,
  hasMore,
  limit,
  category,
  today,
  flash,
  addKey,
}: {
  transactions: Transaction[];
  categories: Array<{ id: string; name: string; groupName: string }>;
  accounts: Array<{ id: string; name: string }>;
  hasMore: boolean;
  limit: number;
  /** Category to start filtered by. */
  category?: string | null;
  today: string;
  flash?: Flash;
  /** Changes after a save, so the add form closes and starts fresh. */
  addKey?: string;
}) {
  const nextLimit = Math.min(limit + 100, 500);
  const initialCategoryFilter =
    category === "uncategorized" || categories.some((c) => c.id === category) ? category! : "all";
  const loadMoreHref =
    initialCategoryFilter !== "all"
      ? `/transactions?limit=${nextLimit}&category=${encodeURIComponent(initialCategoryFilter)}`
      : `/transactions?limit=${nextLimit}`;

  return (
    <AppShell
      title="Transactions"
      actions={
        <AddTransactionFab
          key={addKey ?? flash?.notice ?? flash?.error ?? "add"}
          accounts={accounts}
          categories={categories}
          today={today}
        />
      }
    >
      <FlashError message={flash?.error} />
      <FlashError message={flash?.notice} tone="success" />

      <section className="animate-rise card-surface mt-2 overflow-hidden rounded-2xl">
        <RegisterTransactions
          key={`register:${initialCategoryFilter}`}
          transactions={transactions}
          categories={categories}
          accounts={accounts}
          showAccountName
          returnTo="/transactions"
          initialCategoryFilter={initialCategoryFilter}
        />
        {hasMore ? (
          <div className="border-t border-ink-900/8 px-4 py-3">
            <AppLink
              href={loadMoreHref}
              prefetch={false}
              className="flex min-h-11 touch-manipulation items-center justify-center rounded-lg text-sm font-semibold text-moss-600"
            >
              Show older
            </AppLink>
          </div>
        ) : null}
      </section>
    </AppShell>
  );
}

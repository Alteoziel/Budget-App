import { budgetRowsFor, type DemoData } from "@/lib/demo/data";
import { formatBudgetDate, formatBudgetMonth, isValidIsoDate } from "@/lib/money";
import type { BudgetSnapshot } from "@/lib/types";

/** The read-only view of a past month (“2026-10”) or day (“2026-10-14”). */
export function demoSnapshot(data: DemoData, as: string, liveMonth: string): BudgetSnapshot {
  const isDay = isValidIsoDate(as);
  const month = as.slice(0, 7);
  const through = isDay ? as : `${month}-31`;
  // Later months are left out, as money assigned since then isn't part of the past.
  const past = {
    ...data,
    assigned: Object.fromEntries(Object.entries(data.assigned).filter(([key]) => key.split("|")[1]! <= month)),
  };
  const { rows, readyToAssignCents } = budgetRowsFor(past, month, liveMonth, through);
  const upTo = data.transactions.filter((txn) => txn.occurred_on <= through);
  const during = upTo.filter((txn) => (isDay ? txn.occurred_on === as : txn.occurred_on.startsWith(month)));
  const monthSoFar = upTo.filter((txn) => txn.occurred_on.startsWith(month));
  const sum = (cents: number[]) => cents.reduce((total, value) => total + value, 0);
  const amounts = monthSoFar.map((txn) => txn.amount_cents);
  const categories = new Map(data.categories.map((category) => [category.id, category.name]));
  const accounts = new Map(data.accounts.map((account) => [account.id, account.name]));

  return {
    kind: isDay ? "day" : "month",
    month,
    date: isDay ? as : null,
    label: isDay ? formatBudgetDate(as) : formatBudgetMonth(month),
    readyToAssignCents,
    totalMoneyCents: sum(upTo.map((txn) => txn.amount_cents)),
    activityCents: sum(amounts),
    incomeCents: sum(amounts.filter((cents) => cents > 0)),
    spendingCents: -sum(amounts.filter((cents) => cents < 0)),
    rows,
    transactions: during
      .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on))
      .map((txn) => ({
        id: txn.id,
        occurredOn: txn.occurred_on,
        payee: txn.payee || "Transaction",
        memo: txn.memo,
        amountCents: txn.amount_cents,
        categoryName: txn.category_id ? (categories.get(txn.category_id) ?? "Category") : null,
        accountName: accounts.get(txn.account_id) ?? "Account",
      })),
  };
}

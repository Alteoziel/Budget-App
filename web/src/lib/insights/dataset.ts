import { cache } from "react";
import { requireBudget } from "@/lib/budget-context";
import { cleanLedger, type LedgerAccount, type LedgerRow } from "@/lib/insights/clean";
import type { InsightsDataset } from "@/lib/insights/month";
import { currentBudgetMonth } from "@/lib/money";
import { fetchAllRows } from "@/lib/supabase/batch";
import { isIgnoredColumnMissing } from "@/lib/transactions-ignored";

const COLUMNS =
  "id,account_id,category_id,amount_cents,occurred_on,payee,memo,external_id,import_batch_id,created_at";

function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  const cursor = new Date(`${first}-01T00:00:00Z`);
  for (;;) {
    const month = cursor.toISOString().slice(0, 7);
    if (month > last) return months;
    months.push(month);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
}

/** Turn cleaned transactions into the compact form the screen works from. */
export function buildInsightsDataset(
  ledger: LedgerRow[],
  accounts: LedgerAccount[],
  categories: Array<{ id: string; name: string }>,
  currentMonth: string,
): InsightsDataset {
  const { counted, leftOut, partialFrom } = cleanLedger(
    ledger.filter((row) => row.occurred_on.slice(0, 7) <= currentMonth),
    accounts,
  );
  const first = counted.reduce(
    (min, row) => (row.occurred_on.slice(0, 7) < min ? row.occurred_on.slice(0, 7) : min),
    currentMonth,
  );
  const months = monthsBetween(first, currentMonth);
  const monthIndex = new Map(months.map((month, i) => [month, i]));
  const accountIndex = new Map(accounts.map((a, i) => [a.id, i]));
  const isCard = new Set(accounts.filter((a) => a.account_type === "credit").map((a) => a.id));
  const categoryIndex = new Map(categories.map((c, i) => [c.id, i]));

  // A category that mostly brings money in (“Paycheck”) is income. In any other
  // category, money coming back is a refund, however large.
  const lifetime = categories.map(() => ({ cents: 0, inflows: 0, outflows: 0 }));
  for (const row of counted) {
    const c = row.category_id == null ? undefined : categoryIndex.get(row.category_id);
    if (c == null) continue;
    lifetime[c]!.cents += row.amount_cents;
    if (row.amount_cents > 0) lifetime[c]!.inflows += 1;
    else lifetime[c]!.outflows += 1;
  }

  const payees: string[] = [];
  const payeeIndex = new Map<string, number>();
  const payeeOf = (row: LedgerRow) => {
    const name =
      (row.payee ?? "").trim() || (row.memo?.startsWith("YNAB Reflect") ? "YNAB total" : "Unknown");
    let index = payeeIndex.get(name);
    if (index == null) {
      index = payees.push(name) - 1;
      payeeIndex.set(name, index);
    }
    return index;
  };
  const dayOf = (row: LedgerRow) => Number(row.occurred_on.slice(8, 10)) || 1;

  const data: InsightsDataset = {
    months,
    partialFrom,
    accounts: accounts.map((a) => a.name),
    categories: categories.map((c, i) => {
      const { cents, inflows, outflows } = lifetime[i]!;
      return { name: c.name, income: cents > 0 && inflows > outflows };
    }),
    payees,
    rows: [],
    leftOut: [],
  };
  for (const row of counted) {
    const m = monthIndex.get(row.occurred_on.slice(0, 7));
    const a = accountIndex.get(row.account_id);
    if (m == null || a == null) continue;
    const c = row.category_id == null ? -1 : (categoryIndex.get(row.category_id) ?? -1);
    const income =
      c >= 0 ? data.categories[c]!.income : row.amount_cents > 0 && !isCard.has(row.account_id);
    data.rows.push([m, a, c, row.amount_cents, dayOf(row), payeeOf(row), income ? 1 : 0]);
  }
  for (const { row, reason } of leftOut) {
    const m = monthIndex.get(row.occurred_on.slice(0, 7));
    const a = accountIndex.get(row.account_id);
    if (m == null || a == null) continue;
    data.leftOut.push([m, a, row.amount_cents, dayOf(row), payeeOf(row), reason]);
  }
  return data;
}

export const getInsightsDataset = cache(async (): Promise<InsightsDataset> => {
  const { supabase, budget } = await requireBudget("viewer");
  const load = (columns: string) =>
    fetchAllRows<LedgerRow>((options) =>
      supabase
        .from("transactions")
        .select(columns, options)
        .eq("budget_id", budget.id)
        .returns<LedgerRow[]>(),
    );

  const [withIgnored, accounts, categories] = await Promise.all([
    load(`${COLUMNS},ignored`),
    supabase.from("accounts").select("id,name,account_type").eq("budget_id", budget.id).order("name"),
    supabase.from("categories").select("id,name").eq("budget_id", budget.id).order("name"),
  ]);
  const ledger =
    withIgnored.error && isIgnoredColumnMissing(withIgnored.error.message)
      ? await load(COLUMNS)
      : withIgnored;
  for (const result of [ledger, accounts, categories]) {
    if (result.error) throw new Error(result.error.message);
  }

  return buildInsightsDataset(
    ledger.data ?? [],
    (accounts.data ?? []) as LedgerAccount[],
    (categories.data ?? []) as Array<{ id: string; name: string }>,
    currentBudgetMonth(),
  );
});

import { cleanLedger, type LedgerAccount, type LedgerRow } from "@/lib/insights/clean";
import { isRetirementAccount } from "@/lib/insights/retirement";
import type { InsightsDataset } from "@/lib/insights/month";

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
  accounts: Array<LedgerAccount & { include_in_total?: boolean | null }>,
  categories: Array<{ id: string; name: string }>,
  /** Today as YYYY-MM-DD. */
  today: string,
): InsightsDataset {
  const currentMonth = today.slice(0, 7);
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
  const inCushion = new Set(
    accounts.filter((a) => a.include_in_total !== false && !isRetirementAccount(a)).map((a) => a.id),
  );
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
    today,
    cashCents: ledger.reduce((sum, row) => (inCushion.has(row.account_id) ? sum + row.amount_cents : sum), 0),
    retirement: accounts.flatMap((a, i) => (isRetirementAccount(a) ? [i] : [])),
    totalsOnly: [
      ...new Set(
        counted.flatMap((row) =>
          row.memo?.startsWith("YNAB Reflect") ? [monthIndex.get(row.occurred_on.slice(0, 7))!] : [],
        ),
      ),
    ],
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

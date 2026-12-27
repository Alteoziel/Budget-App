import type { LeftOutReason } from "@/lib/insights/clean";

/** Everything the Insights screen needs, ready to filter in the browser. */
export type InsightsDataset = {
  /** Every month from the first with history to this one, oldest first. */
  months: string[];
  partialFrom: string | null;
  /** The day this was put together, for “so far” and “due soon”. */
  today: string;
  /** What the accounts in the total add up to now, less card debt and retirement. */
  cashCents: number;
  /** Which accounts are retirement money. */
  retirement: number[];
  /** Months known only as YNAB totals: no days, shops or single purchases. */
  totalsOnly: number[];
  accounts: string[];
  categories: Array<{ name: string; income: boolean }>;
  payees: string[];
  /** [month, account, category (-1 = none), cents, day, payee, 1 = income] */
  rows: Array<[number, number, number, number, number, number, 0 | 1]>;
  /** [month, account, cents, day, payee, reason] */
  leftOut: Array<[number, number, number, number, number, LeftOutReason]>;
};

export type MonthTotal = { month: string; spentCents: number; incomeCents: number };
export type CategoryTotal = {
  category: number;
  name: string;
  cents: number;
  share: number;
};
export type InsightsTxn = {
  occurredOn: string;
  payee: string;
  accountName: string;
  amountCents: number;
  reason?: LeftOutReason;
};

export function monthTotals(data: InsightsDataset): MonthTotal[] {
  const totals = data.months.map((month) => ({ month, spentCents: 0, incomeCents: 0 }));
  for (const [m, , , cents, , , income] of data.rows) {
    const total = totals[m]!;
    if (income) total.incomeCents += cents;
    else total.spentCents -= cents;
  }
  return totals;
}

/** Where a month's money went, largest first. Refunds reduce their category. */
export function categoryTotals(
  data: InsightsDataset,
  month: number,
  kind: "spent" | "income" = "spent",
): CategoryTotal[] {
  const wanted = kind === "income" ? 1 : 0;
  const sums = new Map<number, number>();
  for (const [m, , c, cents, , , income] of data.rows) {
    if (m !== month || income !== wanted) continue;
    sums.set(c, (sums.get(c) ?? 0) + (income ? cents : -cents));
  }
  const list = [...sums].filter(([, cents]) => cents !== 0);
  const largest = Math.max(1, ...list.map(([, cents]) => cents));
  return list
    .map(([category, cents]) => ({
      category,
      name: category < 0 ? "No category" : data.categories[category]!.name,
      cents,
      share: Math.max(0, cents / largest),
    }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

export const isoDay = (month: string, day: number) => `${month}-${String(day).padStart(2, "0")}`;
/** Complete months before this one, newest last, to compare it with. */
export function monthsToCompare(data: InsightsDataset, month: number, itemisedOnly = false): number[] {
  const partial = data.partialFrom?.slice(0, 7);
  const spent = monthTotals(data);
  return spent
    .flatMap((total, m) =>
      m < month && total.month !== partial && total.spentCents > 0 && !(itemisedOnly && data.totalsOnly.includes(m))
        ? [m]
        : [],
    )
    .slice(-6);
}

export const newestFirst = (a: InsightsTxn, b: InsightsTxn) =>
  b.occurredOn.localeCompare(a.occurredOn) || Math.abs(b.amountCents) - Math.abs(a.amountCents);

export function categoryTransactions(
  data: InsightsDataset,
  month: number,
  category: number,
  kind: "spent" | "income" = "spent",
): InsightsTxn[] {
  const wanted = kind === "income" ? 1 : 0;
  return data.rows
    .filter((row) => row[0] === month && row[2] === category && row[6] === wanted)
    .map(([m, a, , cents, d, p]) => ({
      occurredOn: isoDay(data.months[m]!, d),
      payee: data.payees[p]!,
      accountName: data.accounts[a]!,
      amountCents: cents,
    }))
    .sort(newestFirst);
}

export function leftOutTransactions(data: InsightsDataset, month: number): InsightsTxn[] {
  return data.leftOut
    .filter((row) => row[0] === month)
    .map(([m, a, cents, d, p, reason]) => ({
      occurredOn: isoDay(data.months[m]!, d),
      payee: data.payees[p]!,
      accountName: data.accounts[a]!,
      amountCents: cents,
      reason,
    }))
    .sort(newestFirst);
}

/** Average spending over up to six complete months before this one. */
export function usualSpending(data: InsightsDataset, month: number): number | null {
  const before = monthsToCompare(data, month);
  if (before.length < 2) return null;
  const totals = monthTotals(data);
  return Math.round(before.reduce((sum, m) => sum + totals[m]!.spentCents, 0) / before.length);
}

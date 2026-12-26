import {
  isoDay,
  monthsToCompare,
  monthTotals,
  newestFirst,
  type InsightsDataset,
  type InsightsTxn,
} from "@/lib/insights/month";

/** The parts of Insights that compare, spot patterns and look ahead. */

type Row = InsightsDataset["rows"][number];
const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
const isSpending = (row: Row) => row[6] === 0;

/** The same calendar day some months later, or that month's last day. */
function addMonths(iso: string, count: number): string {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - 1 + count + 1, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

function toTxn(data: InsightsDataset, [m, a, , cents, d, p]: Row): InsightsTxn {
  return {
    occurredOn: isoDay(data.months[m]!, d),
    payee: data.payees[p]!,
    accountName: data.accounts[a]!,
    amountCents: cents,
  };
}

/** Today's day of the month; the last day also stands for the 29th to 31st. */
function dayReached(data: InsightsDataset): number {
  const [year, month, day] = data.today.split("-").map(Number) as [number, number, number];
  return day === new Date(Date.UTC(year, month, 0)).getUTCDate() ? 31 : day;
}

// --- Pace -------------------------------------------------------------------

export type Pace = { spentCents: number; usualByNowCents: number; expectedCents: number };

/** Before this day, one bill posting late says more than the spending does. */
const PACE_FROM_DAY = 5;

/** This month so far against the same days of recent months. */
export function spendingPace(data: InsightsDataset): Pace | null {
  const now = data.months.length - 1;
  const compare = monthsToCompare(data, now, true);
  const today = dayReached(data);
  if (compare.length < 2 || today < PACE_FROM_DAY) return null;
  let spent = 0;
  let before = 0;
  let after = 0;
  for (const row of data.rows) {
    if (!isSpending(row)) continue;
    if (row[0] === now) spent -= row[3];
    else if (compare.includes(row[0])) {
      if (row[4] <= today) before -= row[3];
      else after -= row[3];
    }
  }
  return {
    spentCents: spent,
    usualByNowCents: Math.round(before / compare.length),
    // What usually still comes, on top of what has been spent.
    expectedCents: spent + Math.round(after / compare.length),
  };
}

// --- What changed -----------------------------------------------------------

export type Change = { category: number; name: string; cents: number; usualCents: number; diffCents: number };

const CHANGE_MIN_CENTS = 2_500;
const CHANGE_MIN_SHARE = 0.15;
/** Bills don't always post on the same day, so allow for a few either way. */
const POSTING_DAYS = 3;

/** Categories well above or below their recent average, biggest change first. */
export function categoryChanges(data: InsightsDataset, month: number, limit = 4): Change[] {
  const isNow = month === data.months.length - 1;
  if (data.partialFrom?.slice(0, 7) === data.months[month]) return [];
  const compare = monthsToCompare(data, month, isNow);
  if (compare.length < 2) return [];
  // A month in progress is compared with the same days of other months.
  const through = isNow ? dayReached(data) : 31;
  const slack = isNow ? POSTING_DAYS : 0;
  const sums = new Map<number, { cents: number; usual: number; early: number; late: number }>();
  for (const [m, , category, amount, day, , income] of data.rows) {
    if (income || category < 0 || (m !== month && !compare.includes(m))) continue;
    const sum = sums.get(category) ?? { cents: 0, usual: 0, early: 0, late: 0 };
    sums.set(category, sum);
    if (m === month) {
      sum.cents -= amount;
      continue;
    }
    const share = -amount / compare.length;
    if (day <= through - slack) sum.early += share;
    if (day <= through) sum.usual += share;
    if (day <= through + slack) sum.late += share;
  }
  return [...sums]
    .filter(([, { cents, usual, early, late }]) => {
      const enough = Math.max(CHANGE_MIN_CENTS, Math.abs(usual) * CHANGE_MIN_SHARE);
      const more = cents - Math.max(usual, late);
      const less = Math.min(usual, early) - cents;
      return more >= enough || less >= enough;
    })
    .map(([category, { cents, usual }]) => {
      const usualCents = Math.round(usual);
      return { category, name: data.categories[category]!.name, cents, usualCents, diffCents: cents - usualCents };
    })
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))
    .slice(0, limit);
}

// --- Places -----------------------------------------------------------------

/** One name for “HARVEST MKT #0412” and “Harvest Mkt 0398”. */
export function placeKey(payee: string): string {
  const words = payee
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((word) => word && !/\d/.test(word));
  return words.join(" ") || payee.toLowerCase().trim();
}

export type Place = { key: string; name: string; cents: number; visits: number; share: number };

export function placeTotals(data: InsightsDataset, month: number): Place[] {
  const places = new Map<string, { name: string; cents: number; visits: number }>();
  for (const row of data.rows) {
    if (row[0] !== month || !isSpending(row)) continue;
    const name = data.payees[row[5]]!;
    const key = placeKey(name);
    const place = places.get(key) ?? { name, cents: 0, visits: 0 };
    place.cents -= row[3];
    if (row[3] < 0) place.visits += 1;
    places.set(key, place);
  }
  const list = [...places].filter(([, place]) => place.cents !== 0);
  const largest = Math.max(1, ...list.map(([, place]) => place.cents));
  return list
    .map(([key, place]) => ({ key, ...place, share: Math.max(0, place.cents / largest) }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

export function placeTransactions(data: InsightsDataset, month: number, key: string): InsightsTxn[] {
  return data.rows
    .filter((row) => row[0] === month && isSpending(row) && placeKey(data.payees[row[5]]!) === key)
    .map((row) => toTxn(data, row))
    .sort(newestFirst);
}

// --- Regular payments ---------------------------------------------------------

export type RegularPayment = {
  key: string;
  name: string;
  every: "month" | "year";
  /** The latest charge, or the average when it changes each time. */
  cents: number;
  varies: boolean;
  /** When the next one is likely. Can be a few days ago if it is late. */
  nextOn: string;
  /** How much a fixed price went up lately. */
  upCents: number;
  txns: InsightsTxn[];
};

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= Math.abs(b) * share;
const mostly = (values: number[], test: (value: number) => boolean) =>
  values.filter(test).length >= values.length * 0.7;

/** Whether these charges, oldest first, come round every month or year. */
function rhythm(txns: InsightsTxn[]): "month" | "year" | null {
  const gaps = txns
    .slice(1)
    .map((txn, i) => dayNumber(txn.occurredOn) - dayNumber(txns[i]!.occurredOn))
    .filter((gap) => gap > 0);
  if (gaps.length === 0) return null;
  const amounts = txns.map((txn) => -txn.amountCents);
  const usual = median(amounts);
  if (
    gaps.length >= 2 &&
    mostly(gaps, (gap) => gap >= 25 && gap <= 37) &&
    mostly(amounts, (amount) => near(amount, usual, 0.45))
  ) {
    return "month";
  }
  if (
    gaps.every((gap) => gap >= 350 && gap <= 380) &&
    amounts.every((amount) => near(amount, usual, 0.25))
  ) {
    return "year";
  }
  return null;
}

/**
 * Charges of the same size, for a shop that bills several things. Stricter than
 * a shop with one charge a month, so ordinary shopping isn’t taken for a bill.
 */
function bySize(txns: InsightsTxn[]): InsightsTxn[][] {
  const groups: InsightsTxn[][] = [];
  for (const txn of [...txns].sort((a, b) => b.amountCents - a.amountCents)) {
    const group = groups.at(-1);
    if (group && near(txn.amountCents, group[0]!.amountCents, 0.02)) group.push(txn);
    else groups.push([txn]);
  }
  return groups.map((group) => group.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn)));
}

/** A fixed price, any recent rise in it, or the average when it changes a lot. */
function price(amounts: number[], every: "month" | "year") {
  const now = amounts.at(-1)!;
  const same = (a: number, b: number) => near(a, b, 0.02);
  let since = amounts.length - 1;
  while (since > 0 && same(amounts[since - 1]!, now)) since -= 1;
  if (since === 0) return { cents: now, varies: false, upCents: 0 };
  const before = amounts[since - 1]!;
  const wasFixed = every === "year" || (since >= 2 && same(amounts[since - 2]!, before));
  if (!wasFixed && amounts.length - since < 2) {
    return { cents: Math.round(average(amounts)), varies: true, upCents: 0 };
  }
  const recent = amounts.length - since <= (every === "year" ? 1 : 3);
  return { cents: now, varies: false, upCents: wasFixed && recent && now - before >= 50 ? now - before : 0 };
}

/** Bills and subscriptions that are still going, soonest first. */
export function regularPayments(data: InsightsDataset): RegularPayment[] {
  const byPlace = new Map<string, InsightsTxn[]>();
  for (const row of data.rows) {
    if (!isSpending(row) || row[3] >= 0 || data.totalsOnly.includes(row[0])) continue;
    const txn = toTxn(data, row);
    if (txn.payee === "Unknown") continue;
    const key = placeKey(txn.payee);
    const list = byPlace.get(key);
    if (list) list.push(txn);
    else byPlace.set(key, [txn]);
  }

  const today = dayNumber(data.today);
  const found: RegularPayment[] = [];
  for (const [place, all] of byPlace) {
    all.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));
    const whole = rhythm(all);
    const groups = whole ? [all] : bySize(all);
    groups.forEach((txns, i) => {
      const every = whole ?? rhythm(txns);
      // Two similar visits a year apart are a coincidence at a shop you often use.
      if (!every || (!whole && every === "year")) return;
      const latest = txns.at(-1)!;
      const nextOn = addMonths(latest.occurredOn, every === "month" ? 1 : 12);
      // More than ten days late: it has probably been cancelled.
      if (dayNumber(nextOn) < today - 10) return;
      found.push({
        key: `${place}|${i}`,
        name: latest.payee,
        every,
        ...price(txns.slice(-6).map((txn) => -txn.amountCents), every),
        nextOn,
        txns: [...txns].reverse(),
      });
    });
  }
  return found.sort((a, b) => a.nextOn.localeCompare(b.nextOn) || b.cents - a.cents);
}

export const monthlyCost = (payments: RegularPayment[]) =>
  Math.round(payments.reduce((sum, item) => sum + (item.every === "year" ? item.cents / 12 : item.cents), 0));

export const DUE_SOON_DAYS = 14;
export function dueSoon(data: InsightsDataset, payments: RegularPayment[]): RegularPayment[] {
  const until = dayNumber(data.today) + DUE_SOON_DAYS;
  return payments.filter((item) => dayNumber(item.nextOn) <= until);
}

// --- Cushion ------------------------------------------------------------------

export type Cushion = {
  cashCents: number;
  /** Months of usual spending the money would cover. */
  months: number;
  /** What is usually left at the end of a month; negative when overspending. */
  keptCents: number;
};

export function cushion(data: InsightsDataset): Cushion | null {
  const compare = monthsToCompare(data, data.months.length - 1);
  if (compare.length < 2 || data.cashCents <= 0) return null;
  const totals = monthTotals(data);
  const spent = average(compare.map((m) => totals[m]!.spentCents));
  const income = average(compare.map((m) => totals[m]!.incomeCents));
  return { cashCents: data.cashCents, months: data.cashCents / spent, keptCents: Math.round(income - spent) };
}

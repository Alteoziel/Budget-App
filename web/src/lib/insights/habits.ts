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

const PACE_FROM_DAY = 5;

/**
 * This month so far against the same days of recent months. Regular payments
 * are counted by whether they have come out, not by their day, so rent posting
 * a little early or late doesn't look like overspending or saving.
 */
export function spendingPace(data: InsightsDataset, regular: RegularPayment[]): Pace | null {
  const now = data.months.length - 1;
  const compare = monthsToCompare(data, now, true);
  const today = dayReached(data);
  if (compare.length < 2 || today < PACE_FROM_DAY) return null;
  const isRegular = new Set(regular.flatMap((item) => item.rows));
  let spent = 0;
  let datedLater = 0;
  let regularSoFar = 0;
  let before = 0;
  let after = 0;
  data.rows.forEach((row, i) => {
    if (!isSpending(row)) return;
    const [m, , , cents, day] = row;
    if (m === now) {
      if (day > today) datedLater -= cents;
      else {
        spent -= cents;
        if (isRegular.has(i)) regularSoFar -= cents;
      }
    } else if (compare.includes(m) && !isRegular.has(i)) {
      if (day <= today) before -= cents;
      else after -= cents;
    }
  });
  const lastDay = `${data.months[now]!}-31`;
  let stillDue = 0;
  for (const item of regular) {
    for (let on = item.nextOn; on <= lastDay; on = item.after(on)) stillDue += item.cents;
  }
  return {
    spentCents: spent,
    usualByNowCents: Math.round(before / compare.length) + regularSoFar,
    expectedCents: spent + Math.max(datedLater, stillDue + Math.round(after / compare.length)),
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
  // Category -1 is money not sorted yet.
  for (const [m, , category, amount, day, , income] of data.rows) {
    if (income || (m !== month && !compare.includes(m))) continue;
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
  // Sorting transactions moves money between categories without anyone spending
  // more or less, so only a change bigger than that could explain counts.
  const unsorted = sums.get(-1);
  sums.delete(-1);
  const sorted = Math.max(0, (unsorted?.late ?? 0) - (unsorted?.cents ?? 0));
  const waiting = Math.max(0, (unsorted?.cents ?? 0) - (unsorted?.early ?? 0));
  return [...sums]
    .filter(([, { cents, usual, early, late }]) => {
      const enough = Math.max(CHANGE_MIN_CENTS, Math.abs(usual) * CHANGE_MIN_SHARE);
      const more = cents - Math.max(usual, late) - sorted;
      const less = Math.min(usual, early) - cents - waiting;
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

const MONTH_WORD =
  /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/;

/** One name for “HARVEST MKT #0412” and “Harvest Mkt 0398”. */
export function placeKey(payee: string): string {
  const words = payee
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((word) => word && !/\d/.test(word) && !MONTH_WORD.test(word));
  return words.join(" ") || payee.toLowerCase().trim();
}

export type Place = { key: string; name: string; cents: number; visits: number; share: number };

export function placeTotals(data: InsightsDataset, month: number): Place[] {
  const places = new Map<string, { name: string; cents: number; visits: number }>();
  for (const row of data.rows) {
    if (row[0] !== month || !isSpending(row)) continue;
    const payee = data.payees[row[5]]!;
    const key = placeKey(payee);
    const name = key === "check" ? "Checks" : payee;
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

type Every = "week" | "two weeks" | "month" | "three months" | "six months" | "year";
export type RegularPayment = {
  key: string;
  name: string;
  every: Every;
  /** The current price, or the average when it changes each time. */
  cents: number;
  varies: boolean;
  /** How much a fixed price went up lately. */
  upCents: number;
  /** When the next one is likely. Can be a few days ago if it is late. */
  nextOn: string;
  /** The one after a given date. */
  after: (iso: string) => string;
  perYear: number;
  txns: InsightsTxn[];
  /** Which dataset rows these are. */
  rows: number[];
};

/** Everything one place charged on one day. */
type Charge = { on: string; cents: number; rows: number[] };
type Pattern = Pick<RegularPayment, "every" | "nextOn" | "after" | "perYear"> & {
  charges: Charge[];
  /** Comes on nearly the same day each time, as bills do and shopping doesn’t. */
  steady: boolean;
};

const near = (a: number, b: number, share: number) => Math.abs(a - b) <= Math.abs(b) * share;
const mostly = <T,>(values: T[], test: (value: T) => boolean, share = 0.7) =>
  values.filter(test).length >= values.length * share;
/** These say how money moved, not who it went to, so only a fixed price means anything. */
const NOT_A_PLACE = /^(check|cheque|atm|cash|withdrawal|zelle|venmo|paypal|transfer|bank transaction|debit)\b/;

const LOOK_BACK_DAYS = 400;
const DRIFT_DAYS = 4;

/** Finds the day of the month a payment keeps coming back to. */
function monthly(all: Charge[], today: number): Pattern | null {
  const charges = all.filter((charge) => dayNumber(charge.on) > today - LOOK_BACK_DAYS);
  // Anything that charges much more often than monthly is ordinary shopping.
  if (charges.length < 3 || charges.length > 18) return null;
  const usual = median(charges.map((charge) => charge.cents));
  let best: { found: Map<number, Charge>; drift: number; day: number } | null = null;
  for (const day of new Set(charges.map((charge) => Number(charge.on.slice(8, 10))))) {
    const found = new Map<number, Charge>();
    let drift = 0;
    for (const charge of charges) {
      const month = Number(charge.on.slice(0, 4)) * 12 + Number(charge.on.slice(5, 7)) - 1;
      for (const m of [month - 1, month, month + 1]) {
        const off = Math.abs(dayNumber(charge.on) - dayNumber(dateIn(m, day)));
        if (off > DRIFT_DAYS) continue;
        const already = found.get(m);
        if (!already || Math.abs(charge.cents - usual) < Math.abs(already.cents - usual)) found.set(m, charge);
        drift += off;
      }
    }
    if (!best || found.size > best.found.size || (found.size === best.found.size && drift < best.drift)) {
      best = { found, drift, day };
    }
  }
  const { found, day } = best!;
  const months = [...found.keys()].sort((a, b) => a - b);
  const span = months.at(-1)! - months[0]! + 1;
  if (months.length < 3 || months.length < span * 0.75 || months.length < charges.length * 0.75) return null;
  const list = months.map((m) => found.get(m)!);
  if (!mostly(list, (charge) => near(charge.cents, usual, 0.45))) return null;
  return {
    every: "month",
    perYear: 12,
    charges: list,
    steady: mostly(months, (m) => Math.abs(dayNumber(found.get(m)!.on) - dayNumber(dateIn(m, day))) <= 2, 0.8),
    nextOn: dateIn(months.at(-1)! + 1, day),
    after: (iso) => dateIn(Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)), day),
  };
}

/** A day in a month counted from year 0, or that month's last day. */
function dateIn(month: number, day: number): string {
  const last = new Date(Date.UTC(Math.floor(month / 12), (month % 12) + 1, 0));
  last.setUTCDate(Math.min(day, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

const addDays = (iso: string, days: number) =>
  new Date((dayNumber(iso) + days) * DAY_MS).toISOString().slice(0, 10);

/** every, fewest charges, gap from, gap to, how alike the amounts must be */
const RHYTHMS: Array<[Every, number, number, number, number]> = [
  ["week", 6, 6, 8, 0.02],
  ["two weeks", 5, 12, 18, 0.02],
  ["three months", 3, 84, 98, 0.45],
  ["six months", 2, 175, 190, 0.1],
  ["year", 2, 350, 380, 0.1],
];

function otherRhythm(charges: Charge[]): Pattern | null {
  const gaps = charges.slice(1).map((charge, i) => dayNumber(charge.on) - dayNumber(charges[i]!.on));
  for (const [every, fewest, from, to, alike] of RHYTHMS) {
    // A long history can start with something else, so judge the latest charges.
    const recent = every === "week" || every === "two weeks" ? charges.slice(-12) : charges;
    const usual = median(recent.map((charge) => charge.cents));
    if (recent.length < fewest) continue;
    if (!mostly(gaps.slice(-(recent.length - 1)), (gap) => gap >= from && gap <= to, 0.85)) continue;
    if (!mostly(recent, (charge) => near(charge.cents, usual, alike), 0.85)) continue;
    const latest = charges.at(-1)!.on;
    const apart = (dayNumber(latest) - dayNumber(recent[0]!.on)) / (recent.length - 1);
    const twiceAMonth = every === "two weeks" && apart > 14.6;
    const step: Record<Every, (iso: string) => string> = {
      week: (iso) => addDays(iso, 7),
      "two weeks": (iso) => addDays(iso, twiceAMonth ? 15 : 14),
      month: (iso) => addMonths(iso, 1),
      "three months": (iso) => addMonths(iso, 3),
      "six months": (iso) => addMonths(iso, 6),
      year: (iso) => addMonths(iso, 12),
    };
    const perYear = { week: 52, "two weeks": twiceAMonth ? 24 : 26, month: 12, "three months": 4, "six months": 2, year: 1 };
    return { every, perYear: perYear[every], charges, steady: true, nextOn: step[every](latest), after: step[every] };
  }
  return null;
}

/** Charges of the same size, for a shop that bills several things. */
function bySize(charges: Charge[]): Charge[][] {
  const groups: Charge[][] = [];
  for (const charge of [...charges].sort((a, b) => a.cents - b.cents)) {
    const group = groups.at(-1);
    if (group && near(charge.cents, group[0]!.cents, 0.02)) group.push(charge);
    else groups.push([charge]);
  }
  return groups.map((group) => group.sort((a, b) => a.on.localeCompare(b.on)));
}

/** A fixed price, any recent rise in it, or the average when it changes a lot. */
function price(amounts: number[], every: Every) {
  const now = amounts.at(-1)!;
  const same = (a: number, b: number) => near(a, b, 0.02);
  if (every === "year" || every === "six months") {
    const before = amounts.at(-2)!;
    return { cents: now, varies: false, upCents: !same(now, before) && now > before ? now - before : 0 };
  }
  let since = amounts.length - 1;
  while (since > 0 && same(amounts[since - 1]!, now)) since -= 1;
  if (since === 0) return { cents: now, varies: false, upCents: 0 };
  const before = amounts[since - 1]!;
  if (!mostly(amounts, (cents) => same(cents, now) || same(cents, before))) {
    return { cents: Math.round(average(amounts)), varies: true, upCents: 0 };
  }
  const recent = amounts.length - since <= 3;
  return { cents: now, varies: false, upCents: recent && now - before >= 50 ? now - before : 0 };
}

/** Payments that keep coming back and are still going, soonest first. */
export function regularPayments(data: InsightsDataset): RegularPayment[] {
  const byPlace = new Map<string, number[]>();
  data.rows.forEach((row, i) => {
    if (!isSpending(row) || row[3] >= 0 || data.totalsOnly.includes(row[0])) return;
    const payee = data.payees[row[5]]!;
    if (payee === "Unknown") return;
    const key = placeKey(payee);
    const list = byPlace.get(key);
    if (list) list.push(i);
    else byPlace.set(key, [i]);
  });

  const today = dayNumber(data.today);
  const dateOf = (i: number) => isoDay(data.months[data.rows[i]![0]]!, data.rows[i]![4]);
  const found: RegularPayment[] = [];

  for (const [place, rows] of byPlace) {
    if (rows.length < 2) continue;
    // A bill split in two on the same day is still one bill.
    const days = new Map<string, Charge>();
    const singles: Charge[] = [];
    for (const i of rows) {
      const on = dateOf(i);
      const cents = -data.rows[i]![3];
      singles.push({ on, cents, rows: [i] });
      const day = days.get(on);
      if (day) {
        day.cents += cents;
        day.rows.push(i);
      } else days.set(on, { on, cents, rows: [i] });
    }
    const whole = [...days.values()].sort((a, b) => a.on.localeCompare(b.on));

    const patterns: Pattern[] = [];
    const all = monthly(whole, today) ?? otherRhythm(whole);
    if (all) patterns.push(all);
    else {
      for (const group of bySize(singles)) {
        const pattern = monthly(group, today) ?? otherRhythm(group);
        // Two similar visits months apart are a coincidence at a shop you often use.
        if (pattern && pattern.perYear >= 12) patterns.push(pattern);
      }
    }

    patterns.forEach((pattern, n) => {
      const { every, nextOn, after, perYear, charges } = pattern;
      if (dayNumber(nextOn) < today - (perYear > 12 ? 5 : 10)) return; // probably cancelled
      const cost = price(charges.slice(-6).map((charge) => charge.cents), every);
      if (cost.varies && (charges.length < 4 || !pattern.steady || NOT_A_PLACE.test(place))) return;
      const used = charges.flatMap((charge) => charge.rows);
      found.push({
        key: `${place}|${n}`,
        name: data.payees[data.rows[used.at(-1)!]![5]]!,
        every,
        perYear,
        nextOn,
        after,
        ...cost,
        rows: used,
        txns: used.map((i) => toTxn(data, data.rows[i]!)).sort(newestFirst),
      });
    });
  }
  return found.sort((a, b) => a.nextOn.localeCompare(b.nextOn) || b.cents - a.cents);
}

export const monthlyCost = (payments: RegularPayment[]) =>
  Math.round(payments.reduce((sum, item) => sum + (item.cents * item.perYear) / 12, 0));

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
  /** Retirement accounts, by name, that aren't part of it. */
  leftOut: string[];
};

const CONTRIBUTION_DAYS = 5;

/** Unsorted money that left one account and arrived in a retirement one: saved, not spent. */
function contributions(data: InsightsDataset): Set<number> {
  const dateOf = (row: Row) => dayNumber(isoDay(data.months[row[0]]!, row[4]));
  const isRetirement = new Set(data.retirement);
  const deposits = data.rows
    .filter((row) => isRetirement.has(row[1]) && row[3] > 0)
    .map((row) => ({ cents: row[3], on: dateOf(row) }));
  const found = new Set<number>();
  if (deposits.length === 0) return found;
  data.rows.forEach((row, i) => {
    if (row[3] >= 0 || row[2] >= 0 || isRetirement.has(row[1])) return;
    const on = dateOf(row);
    const match = deposits.findIndex((d) => d.cents === -row[3] && Math.abs(d.on - on) <= CONTRIBUTION_DAYS);
    if (match < 0) return;
    deposits.splice(match, 1);
    found.add(i);
  });
  return found;
}

/** Retirement money can't be lived on, so neither it nor its earnings count. */
export function cushion(data: InsightsDataset): Cushion | null {
  const saved = contributions(data);
  const everyday = {
    ...data,
    rows: data.rows.filter((row, i) => !data.retirement.includes(row[1]) && !saved.has(i)),
  };
  const compare = monthsToCompare(everyday, data.months.length - 1);
  if (compare.length < 2 || data.cashCents <= 0) return null;
  const totals = monthTotals(everyday);
  const spent = average(compare.map((m) => totals[m]!.spentCents));
  const income = average(compare.map((m) => totals[m]!.incomeCents));
  return {
    cashCents: data.cashCents,
    months: data.cashCents / spent,
    keptCents: Math.round(income - spent),
    leftOut: data.retirement.map((account) => data.accounts[account]!),
  };
}

import { buildBudgetRows, type BudgetRows, type CategoryRecord } from "@/lib/budget-rows";
import { budgetMonthFromDate } from "@/lib/money";
import type { Account, BudgetRole, CategoryGroup, Transaction } from "@/lib/types";

/** A made-up household. Nothing here is real, saved, or sent anywhere. */

export type DemoTransaction = Transaction & { created_at: string };
export type DemoChange = {
  id: string;
  summary: string;
  created_at: string;
  restored_at: string | null;
  before: DemoData;
  after: DemoData;
};
/** The parts an undo can bring back. */
export type DemoData = {
  groups: CategoryGroup[];
  categories: CategoryRecord[];
  accounts: Array<Account & { include_in_total: boolean }>;
  transactions: DemoTransaction[];
  /** Cents by `categoryId|month`. */
  assigned: Record<string, number>;
};
export type DemoState = DemoData & {
  budgetName: string;
  displayName: string;
  members: Array<{ id: string; user_id: string; role: BudgetRole; name: string }>;
  bank: { connected: boolean; syncedAt: string; hasNew: boolean };
  changes: DemoChange[];
};

export const DEMO_BUDGET_ID = "demo";
export const DEMO_USER_ID = "demo-you";
const HISTORY_MONTHS = 14;
const READY_TO_ASSIGN_CENTS = 34_000;

const GROUPS: Record<string, string[]> = {
  Bills: ["Rent", "Utilities", "Phone", "Insurance"],
  Everyday: ["Groceries", "Eating out", "Gas", "Health"],
  "Saving for": ["Emergency fund", "Summer trip", "Gifts"],
  Extras: ["Fun", "Car repairs"],
};
/** Put aside each month, in dollars. */
const MONTHLY: Record<string, number> = {
  Rent: 1150, Utilities: 185, Phone: 70, Insurance: 96, Groceries: 480, "Eating out": 0, Gas: 130,
  Health: 40, "Summer trip": 150, Gifts: 25, Fun: 90, "Car repairs": 45,
};
/** payee, category, day, lowest, highest */
const REGULAR: Array<[string, string, number, number, number]> = [
  ["Maple Court Apartments", "Rent", 1, 1150, 1150],
  ["Reel Stream", "Fun", 3, 15.99, 15.99],
  ["Harbor Insurance", "Insurance", 5, 96, 96],
  ["Fiberline Internet", "Utilities", 8, 60, 60],
  ["City Power", "Utilities", 12, 78, 142],
  ["Signal Mobile", "Phone", 15, 70, 70],
];
/** payee, category, about how many a month, lowest, highest */
const VARIED: Array<[string, string, number, number, number]> = [
  ["Harvest Market", "Groceries", 4, 58, 124],
  ["Green Basket", "Groceries", 2, 18, 46],
  ["Taco Stand", "Eating out", 2, 11, 29],
  ["Corner Bakery", "Eating out", 3, 6, 19],
  ["Noodle House", "Eating out", 1, 24, 48],
  ["Fuel Stop", "Gas", 3, 31, 47],
  ["Pharmacy Plus", "Health", 0.6, 9, 42],
  ["Movie House", "Fun", 0.8, 14, 38],
  ["Trail Outfitters", "Fun", 0.5, 24, 79],
  ["Paper & Ribbon", "Gifts", 0.4, 16, 48],
  ["Garage Works", "Car repairs", 0.2, 95, 260],
];

function randomFrom(seed: number) {
  let s = seed;
  return () => (s = (s * 1_103_515_245 + 12_345) & 0x7fffffff) / 0x7fffffff;
}
const slug = (name: string) => name.toLowerCase().replaceAll(" ", "-");
export const demoCategoryId = (name: string) => `cat-${slug(name)}`;
const shiftDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export function budgetRowsFor(data: DemoData, month: string, liveMonth: string, through?: string): BudgetRows {
  const seen = through ? data.transactions.filter((txn) => txn.occurred_on <= through) : data.transactions;
  const assigned = Object.entries(data.assigned).map(([key, cents]) => {
    const [category_id, when] = key.split("|");
    return { category_id: category_id!, month: when!, assigned_cents: cents };
  });
  return buildBudgetRows({
    month,
    groups: data.groups,
    categories: data.categories,
    assignments: assigned.filter((row) => row.month === month),
    priorAssignments: assigned.filter((row) => row.month < month),
    futureAssignments: month >= liveMonth ? assigned.filter((row) => row.month > month) : [],
    txns: seen.filter((txn) => budgetMonthFromDate(txn.occurred_on) === month),
    priorTxns: seen.filter((txn) => txn.occurred_on < `${month}-01`),
  });
}

/** Fourteen months ending today, so the demo never looks out of date. */
export function createDemoState(today: string, now: string): DemoState {
  const random = randomFrom(20_260_101);
  const between = (low: number, high: number) => Math.round((low + random() * (high - low)) * 100);
  const liveMonth = today.slice(0, 7);
  const months = Array.from({ length: HISTORY_MONTHS }, (_, i) => {
    const [year, month] = liveMonth.split("-").map(Number);
    return new Date(Date.UTC(year!, month! - HISTORY_MONTHS + i, 1)).toISOString().slice(0, 7);
  });

  const groups: CategoryGroup[] = Object.keys(GROUPS).map((name, sort_order) => ({
    id: `group-${slug(name)}`, budget_id: DEMO_BUDGET_ID, name, sort_order, hidden: false,
  }));
  const tripMonth = `${Number(liveMonth.slice(0, 4)) + 1}-06-01`;
  const extras: Record<string, Partial<CategoryRecord>> = {
    Groceries: { assign_mode: "fixed", assign_fixed_cents: 10_000 },
    "Emergency fund": { goal_cents: 1_000_000, goal_frequency: "monthly", assign_percent: 20, exclude_from_overspend_cover: true },
    "Summer trip": { goal_cents: 300_000, goal_frequency: "monthly", goal_due_on: tripMonth, goal_note: "Flights and a cabin", assign_priority: 1 },
  };
  const categories: CategoryRecord[] = Object.entries(GROUPS).flatMap(([group, names]) =>
    names.map((name, sort_order) => ({
      id: demoCategoryId(name), budget_id: DEMO_BUDGET_ID, group_id: `group-${slug(group)}`, name, sort_order,
      hidden: false, assign_mode: "percent", assign_percent: 0, assign_fixed_cents: 0, assign_priority: 0,
      ...extras[name],
    })),
  );
  const accounts = (
    [["checking", "Everyday Checking", "checking"], ["savings", "Rainy Day Savings", "savings"], ["card", "Summit Card", "credit"]] as const
  ).map(([id, name, account_type], sort_order) => ({
    id: `acct-${id}`, budget_id: DEMO_BUDGET_ID, name, account_type, currency: "USD", include_in_total: true, sort_order,
  }));

  const transactions: DemoTransaction[] = [];
  const add = (account: string, occurred_on: string, payee: string, cents: number, category: string | null, external = true) => {
    const id = `demo-${transactions.length + 1}`;
    transactions.push({
      id, budget_id: DEMO_BUDGET_ID, account_id: `acct-${account}`, occurred_on, payee, memo: "",
      category_id: category ? demoCategoryId(category) : null, amount_cents: cents, cleared: true, ignored: false,
      external_id: external ? `plaid:${id}` : null, created_at: `${occurred_on}T12:00:00.000Z`,
    });
  };

  const start = `${months[0]}-01`;
  add("checking", start, "Starting balance", 186_000, null, false);
  add("savings", start, "Starting balance", 320_000, null, false);
  const cardSince = shiftDays(today, -45);
  for (const month of months) {
    const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
    const when = (day: number) => `${month}-${String(Math.min(day, length)).padStart(2, "0")}`;
    const spend = (day: number, payee: string, category: string, cents: number, onCard: boolean) => {
      if (when(day) > today) return;
      add(onCard && when(day) >= cardSince ? "card" : "checking", when(day), payee, -cents, category);
    };
    add("checking", when(1), "Northwind Payroll", 282_000, null);
    for (const [payee, category, day, low, high] of REGULAR) spend(day, payee, category, between(low, high) + (payee === "Reel Stream" && month >= months.at(-2)! ? 200 : 0), false);
    for (const [payee, category, often, low, high] of VARIED) {
      const count = Math.floor(often) + (random() < often % 1 ? 1 : 0);
      for (let i = 0; i < count; i += 1) {
        const day = 1 + Math.floor(((i + random()) / count) * length);
        spend(day, payee, category, between(low, high), true);
      }
    }
  }
  const paidOn = shiftDays(today, -18);
  add("checking", paidOn, "Summit Card Autopay", -24_000, null);
  add("card", paidOn, "Payment Thank You", 24_000, null);
  add("card", today, "Taco Stand", -3_140, "Eating out");
  add("card", shiftDays(today, -1), "Lakeside Books", -2_785, null);
  add("card", shiftDays(today, -2), "Green Basket", -3_412, null);

  const spent = (name: string, month: string) =>
    transactions.reduce(
      (sum, txn) =>
        txn.category_id === demoCategoryId(name) && txn.occurred_on.startsWith(month) ? sum - txn.amount_cents : sum,
      0,
    );
  const assigned: Record<string, number> = {};
  const set = (name: string, month: string, cents: number) => {
    if (cents !== 0) assigned[`${demoCategoryId(name)}|${month}`] = cents;
  };
  for (const month of months) {
    for (const [name, dollars] of Object.entries(MONTHLY)) {
      const used = spent(name, month);
      if (month === liveMonth) {
        // One category is left short, so there is something to cover.
        set(name, month, name === "Eating out" ? Math.max(0, used - 2_350) : Math.max(dollars * 100, used));
      } else {
        set(name, month, ["Summer trip", "Gifts", "Car repairs"].includes(name) ? Math.max(dollars * 100, used) : used);
      }
    }
  }
  const state: DemoState = {
    groups, categories, accounts, transactions, assigned,
    budgetName: "Demo household",
    displayName: "You",
    members: [
      { id: "member-1", user_id: DEMO_USER_ID, role: "owner", name: "You" },
      { id: "member-2", user_id: "demo-jordan", role: "editor", name: "Jordan" },
    ],
    bank: { connected: true, syncedAt: new Date(Date.parse(now) - 25 * 60_000).toISOString(), hasNew: true },
    changes: [],
  };
  // What is left at the end of each month goes to the emergency fund.
  const emergency = `${demoCategoryId("Emergency fund")}|`;
  const leftAfter = (month: string) => {
    const until = Object.fromEntries(Object.entries(assigned).filter(([key]) => key.slice(-7) <= month));
    return budgetRowsFor({ ...state, assigned: until }, month, month).readyToAssignCents - READY_TO_ASSIGN_CENTS;
  };
  for (const month of months.slice(0, -1)) {
    const left = leftAfter(month);
    if (left > 0) assigned[`${emergency}${month}`] = left;
  }
  // This month's plan can cost more than the paycheck; the opening savings cover it.
  const rest = leftAfter(liveMonth);
  if (rest > 0) assigned[`${emergency}${liveMonth}`] = rest;
  else assigned[`${emergency}${months[0]}`]! += rest;
  return state;
}

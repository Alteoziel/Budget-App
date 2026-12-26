import assert from "node:assert/strict";
import { cleanLedger, type LedgerRow } from "@/lib/insights/clean";
import { buildInsightsDataset } from "@/lib/insights/build";
import {
  categoryTotals,
  categoryTransactions,
  leftOutTransactions,
  monthTotals,
  usualSpending,
} from "@/lib/insights/month";

const accounts = [
  { id: "chk", name: "Checking", account_type: "checking" },
  { id: "sav", name: "Savings", account_type: "savings" },
  { id: "card", name: "Card", account_type: "credit" },
  { id: "imp", name: "Imported", account_type: "checking" },
  { id: "moves", name: "Money Exchanges", account_type: "other" },
];
const categories = [
  { id: "food", name: "Groceries" },
  { id: "pay", name: "Paycheck" },
];
let n = 0;
const row = (account: string, date: string, dollars: number, extra: Partial<LedgerRow> = {}): LedgerRow => ({
  id: `t${(n += 1)}`,
  account_id: account,
  category_id: null,
  amount_cents: Math.round(dollars * 100),
  occurred_on: date,
  payee: "Shop",
  memo: "",
  external_id: `plaid:${n}`,
  import_batch_id: null,
  created_at: "2026-07-24T10:00:00Z",
  ...extra,
});
const ynab = (date: string, dollars: number, category: string | null) =>
  row("imp", date, dollars, {
    category_id: category, payee: "", external_id: null, import_batch_id: "b",
    memo: dollars > 0 ? "YNAB Reflect income" : "YNAB Reflect expense",
  });
const build = (rows: LedgerRow[], now = "2026-09") => buildInsightsDataset(rows, accounts, categories, `${now}-28`);
const month = (rows: LedgerRow[], key: string, now?: string) =>
  monthTotals(build(rows, now)).find((m) => m.month === key)!;

// Card purchases count once; paying the card and moving to savings don't count.
{
  const data = build([
    row("chk", "2026-09-01", 2000, { payee: "Payroll" }),
    row("card", "2026-09-03", -80, { category_id: "food" }),
    row("chk", "2026-09-20", -80, { payee: "SUMMIT CARD ONLINE" }),
    row("card", "2026-09-21", 80, { payee: "Payment thank you" }),
    row("chk", "2026-09-05", -300, { payee: "Transfer to savings" }),
    row("sav", "2026-09-06", 300, { payee: "Deposit" }),
  ]);
  assert.deepEqual(monthTotals(data), [{ month: "2026-09", spentCents: 8000, incomeCents: 200000 }]);
  assert.equal(leftOutTransactions(data, 0).length, 4);
}

// Same amount by chance: a purchase and an unrelated deposit both count.
assert.deepEqual(
  month([row("chk", "2026-09-02", -40, { category_id: "food" }), row("sav", "2026-09-03", 40, { payee: "Interest" })], "2026-09"),
  { month: "2026-09", spentCents: 4000, incomeCents: 4000 },
);
// One arrival can only settle one departure.
assert.equal(
  month([
    row("chk", "2026-09-02", -50, { payee: "Transfer out" }),
    row("chk", "2026-09-02", -50, { payee: "Autopay gym" }),
    row("sav", "2026-09-02", 50, { payee: "Transfer in" }),
  ], "2026-09").spentCents,
  5000,
);
// A bare transfer is left out until someone gives it a category.
assert.equal(month([row("chk", "2026-09-02", -50, { payee: "Transfer" }), row("chk", "2026-09-02", -1)], "2026-09").spentCents, 100);
assert.equal(month([row("chk", "2026-09-02", -50, { payee: "Transfer", category_id: "food" })], "2026-09").spentCents, 5000);

// A categorised purchase isn't cancelled by a friend paying the same amount back.
assert.deepEqual(
  month([row("card", "2026-09-02", -60, { category_id: "food", payee: "Olive Garden" }), row("chk", "2026-09-04", 60, { payee: "Venmo transfer" })], "2026-09"),
  { month: "2026-09", spentCents: 6000, incomeCents: 6000 },
);
// A categorised transfer counts as spending, and its other half isn't income.
assert.deepEqual(
  month([row("chk", "2026-09-02", -500, { category_id: "food", payee: "Transfer to savings" }), row("sav", "2026-09-02", 500, { payee: "Transfer from checking" })], "2026-09"),
  { month: "2026-09", spentCents: 50000, incomeCents: 0 },
);
// Paying a linked card never counts, even when someone filed it.
assert.equal(
  month([row("chk", "2026-09-02", -500, { category_id: "food", payee: "CARD AUTOPAY" }), row("card", "2026-09-02", 500, { payee: "Payment" })], "2026-09").spentCents,
  0,
);
// One big reimbursement doesn't turn a spending category into income.
assert.deepEqual(
  monthTotals(build([
    row("chk", "2026-07-02", -300, { category_id: "food" }), row("chk", "2026-08-02", -150, { category_id: "food" }),
    row("chk", "2026-09-02", 460, { category_id: "food", payee: "Insurance" }),
  ])).map((m) => [m.spentCents, m.incomeCents]),
  [[30000, 0], [15000, 0], [-46000, 0]],
);

// Refunds reduce spending; a paycheck category is income.
{
  const data = build([
    row("card", "2026-09-03", -100, { category_id: "food" }),
    row("card", "2026-09-04", 30, { category_id: "food" }),
    row("card", "2026-09-04", 5, { payee: "Store credit" }),
    row("chk", "2026-09-05", 1500, { category_id: "pay" }),
  ]);
  assert.deepEqual(monthTotals(data), [{ month: "2026-09", spentCents: 6500, incomeCents: 150000 }]);
  assert.deepEqual(categoryTotals(data, 0).map((c) => [c.name, c.cents]), [["Groceries", 7000], ["No category", -500]]);
  assert.equal(categoryTransactions(data, 0, 0).length, 2);
}

// Corrections, ignored rows and old “Cover it” moves are not spending.
assert.deepEqual(
  month([
    row("chk", "2026-09-01", -10),
    row("chk", "2026-09-01", 900, { external_id: "balance-anchor:chk", payee: "Balance adjustment" }),
    row("chk", "2026-09-01", -7, { ignored: true }),
    row("moves", "2026-09-01", -25, { category_id: "food", external_id: null }),
    row("moves", "2026-09-01", 25, { category_id: "pay", external_id: null }),
  ], "2026-09"),
  { month: "2026-09", spentCents: 1000, incomeCents: 0 },
);

// YNAB monthly totals are used until the bank covers a whole month.
{
  const rows = [
    ynab("2026-05-01", -400, "food"), ynab("2026-06-01", -500, "food"), ynab("2026-07-01", -600, "food"),
    row("chk", "2026-06-18", -90), row("chk", "2026-07-02", -610, { category_id: "food" }),
  ];
  assert.deepEqual(monthTotals(build(rows, "2026-07")).map((m) => m.spentCents), [40000, 50000, 61000]);
  assert.equal(cleanLedger(rows, accounts).partialFrom, null);
}
// One stray early row doesn't wipe out months of YNAB totals.
{
  const rows = [
    ...["01", "02", "03"].map((m) => ynab(`2026-${m}-01`, -4000, "food")),
    row("sav", "2026-01-02", 1, { payee: "Interest" }), row("chk", "2026-01-05", -3),
    row("chk", "2026-04-01", -3900, { category_id: "food" }),
  ];
  assert.deepEqual(monthTotals(build(rows, "2026-04")).map((m) => m.spentCents), [400000, 400000, 400000, 390000]);
}
// Without YNAB totals the first month is flagged as incomplete.
{
  const data = build([row("chk", "2026-06-18", -90), row("chk", "2026-07-02", -610), row("chk", "2026-08-02", -590)], "2026-09");
  assert.equal(data.partialFrom, "2026-06-18");
  assert.deepEqual(data.months, ["2026-06", "2026-07", "2026-08", "2026-09"]);
  assert.equal(usualSpending(data, 3), 60000);
  assert.equal(usualSpending(data, 2), null);
}

// Connecting the bank twice doesn't double a month, and keeps the sorted copy.
{
  const first = Array.from({ length: 8 }, (_, i) =>
    row("chk", `2026-07-0${i + 1}`, -(i + 1), { category_id: i === 0 ? "food" : null }));
  const second = first.map((r, i) => ({
    ...r, id: `again${i}`, external_id: `plaid:again${i}`, category_id: null, created_at: "2026-07-27T21:00:00Z",
  }));
  const clean = cleanLedger([...first, ...second], accounts);
  assert.equal(clean.counted.length, 8);
  assert.ok(clean.counted.some((r) => r.category_id === "food"));
  // Two identical coffees on one day, synced separately, are both real.
  const coffee = [
    row("chk", "2026-07-02", -4, { payee: "Cafe" }),
    row("chk", "2026-07-02", -4, { payee: "Cafe", created_at: "2026-07-25T10:00:00Z" }),
  ];
  assert.equal(cleanLedger(coffee, accounts).counted.length, 2);
}
assert.deepEqual(monthTotals(build([])), [{ month: "2026-09", spentCents: 0, incomeCents: 0 }]);
console.log("insights.test.ts: ok");

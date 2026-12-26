import assert from "node:assert/strict";
import { buildInsightsDataset } from "@/lib/insights/build";
import type { LedgerRow } from "@/lib/insights/clean";
import {
  categoryChanges,
  cushion,
  dueSoon,
  monthlyCost,
  placeKey,
  placeTotals,
  placeTransactions,
  regularPayments,
  spendingPace,
} from "@/lib/insights/habits";

const accounts = [
  { id: "chk", name: "Checking", account_type: "checking" },
  { id: "card", name: "Card", account_type: "credit" },
  { id: "old", name: "Hidden", account_type: "savings", include_in_total: false },
];
const categories = [{ id: "food", name: "Groceries" }, { id: "fun", name: "Fun" }];
let n = 0;
const row = (date: string, dollars: number, payee = "Shop", extra: Partial<LedgerRow> = {}): LedgerRow => ({
  id: `t${(n += 1)}`, account_id: "chk", category_id: null, amount_cents: Math.round(dollars * 100),
  occurred_on: date, payee, memo: "", external_id: `plaid:${n}`, import_batch_id: null,
  created_at: "2026-01-01T00:00:00Z", ...extra,
});
const build = (rows: LedgerRow[], today = "2026-09-15") => buildInsightsDataset(rows, accounts, categories, today);
const months = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `2026-${String(from + i).padStart(2, "0")}`);
const food = { category_id: "food" };

// Pace compares the same days, and adds only what usually still comes.
{
  const past = months(5, 8).flatMap((m) => [row(`${m}-02`, -100, "Shop", food), row(`${m}-20`, -60, "Shop", food)]);
  assert.deepEqual(spendingPace(build([...past, row("2026-09-03", -130, "Shop", food)])), {
    spentCents: 13000, usualByNowCents: 10000, expectedCents: 19000,
  });
  assert.equal(spendingPace(build([row("2026-08-01", -5), row("2026-09-03", -1)])), null);
  // YNAB months have no days, so they can't say what is usual by the 15th.
  const ynab = months(1, 4).map((m) => row(`${m}-01`, -999, "", { memo: "YNAB Reflect expense", external_id: null, import_batch_id: "b" }));
  const data = build([...ynab, ...past, row("2026-09-03", -130)]);
  assert.deepEqual(data.totalsOnly, [0, 1, 2, 3]);
  assert.equal(spendingPace(data)!.usualByNowCents, 10000);
}

// Changes: only clear ones; an unfinished month is held to the same days.
{
  const past = months(5, 8).flatMap((m) => [
    row(`${m}-02`, -200, "Shop", food), row(`${m}-25`, -200, "Shop", food), row(`${m}-05`, -50, "Cinema", { category_id: "fun" }),
  ]);
  const now = build([...past, row("2026-09-04", -290, "Shop", food), row("2026-09-05", -40, "Cinema", { category_id: "fun" })]);
  assert.deepEqual(categoryChanges(now, 4), [{ category: 0, name: "Groceries", cents: 29000, usualCents: 20000, diffCents: 9000 }]);
  assert.deepEqual(categoryChanges(now, 3), []);
  // Spending nothing where there is usually something is a change too.
  assert.deepEqual(categoryChanges(build([...past, row("2026-09-04", -200, "Shop", food)]), 4).map((c) => [c.name, c.diffCents]), [["Fun", -5000]]);
}

// A bill that posts a few days early or late isn't a change, and says nothing about pace.
{
  const rent = months(5, 8).map((m) => row(`${m}-03`, -1000, "Rent", food));
  assert.deepEqual(categoryChanges(build([...rent, row("2026-09-01", -1000, "Rent", food)], "2026-09-02"), 4), []);
  assert.deepEqual(categoryChanges(build([...rent, row("2026-09-02", -1, "Bus")], "2026-09-04"), 4), []);
  assert.equal(categoryChanges(build([...rent, row("2026-09-02", -1, "Bus")], "2026-09-08"), 4)[0]!.diffCents, -100000);
  assert.equal(spendingPace(build(rent, "2026-09-04")), null);
}
// On the last day of a short month nothing more is expected.
{
  const past = months(5, 8).map((m) => row(`${m}-31`.replace("06-31", "06-30"), -50));
  assert.equal(spendingPace(build([...past, row("2026-09-03", -10)], "2026-09-30"))!.expectedCents, 1000);
}

assert.equal(placeKey("HARVEST MKT #0412"), placeKey("Harvest Mkt 0398"));
assert.equal(placeKey("7-Eleven"), "eleven");
assert.equal(placeKey("1234"), "1234");
{
  const data = build([row("2026-09-01", -10, "Cafe #1"), row("2026-09-02", -15, "CAFE #22"), row("2026-09-03", 5, "Cafe", { account_id: "card" }), row("2026-09-03", -8, "Bus")]);
  assert.deepEqual(placeTotals(data, 0).map((p) => [p.name, p.cents, p.visits]), [["Cafe #1", 2000, 2], ["Bus", 800, 1]]);
  assert.equal(placeTransactions(data, 0, "cafe").length, 3);
}

// Regular payments.
{
  const each = (day: string, dollars: number | number[], payee: string, list = months(4, 9)) =>
    list.map((m, i) => row(`${m}-${day}`, -(Array.isArray(dollars) ? dollars[i]! : dollars), payee));
  const rows = [
    ...each("01", 1150, "Maple Rent"),
    ...each("12", [90, 130, 78, 101, 140, 96], "City Power 0412"),
    ...each("05", [15.99, 15.99, 15.99, 15.99, 15.99, 17.99], "Reel Stream"),
    // One shop billing two things, plus one-off purchases.
    ...each("03", 2.99, "Orchard.com/bill"), ...each("09", 9.99, "Orchard.com/bill"), row("2026-06-20", -64, "Orchard.com/bill"),
    // Cancelled in June; weekly shopping; two visits by chance.
    ...each("08", 40, "Old Gym", months(3, 6)),
    ...months(5, 9).flatMap((m) => ["02", "06", "11", "14"].map((d, i) => row(`${m}-${d}`, -(40 + ((Number(m.slice(5)) * 37 + i * 53) % 71)), "Harvest Market"))),
    row("2026-07-04", -30, "Book Nook"), row("2026-08-04", -30, "Book Nook"),
    row("2025-10-01", -96, "Domain Co"), row("2024-10-01", -90, "Domain Co"),
  ];
  const data = build(rows);
  const found = regularPayments(data);
  assert.deepEqual(
    found.map((p) => [p.name, p.every, p.cents, p.varies, p.nextOn, p.upCents]),
    [
      ["Maple Rent", "month", 115000, false, "2026-10-01", 0],
      ["Domain Co", "year", 9600, false, "2026-10-01", 600],
      ["Orchard.com/bill", "month", 299, false, "2026-10-03", 0],
      ["Reel Stream", "month", 1799, false, "2026-10-05", 200],
      ["Orchard.com/bill", "month", 999, false, "2026-10-09", 0],
      ["City Power 0412", "month", 10583, true, "2026-10-12", 0],
    ],
  );
  assert.equal(monthlyCost(found), 115000 + 800 + 299 + 1799 + 999 + 10583);
  assert.equal(dueSoon(data, found).length, 0);
  assert.deepEqual(dueSoon(build(rows, "2026-09-20"), found).map((p) => p.name), ["Maple Rent", "Domain Co", "Orchard.com/bill"]);
  const only = (list: LedgerRow[]) => regularPayments(build(list)).map((p) => [p.cents, p.varies, p.upCents]);
  // A rise is still news for a few charges, then it's just the price.
  assert.deepEqual(only(each("05", [16, 16, 16, 16, 18, 18], "Reel")), [[1800, false, 200]]);
  assert.deepEqual(only(each("05", [16, 16, 18, 18, 18, 18], "Reel")), [[1800, false, 0]]);
  // Two like purchases a year apart at a shop you use anyway aren't a yearly bill.
  assert.deepEqual(only([row("2025-10-01", -28, "Pharmacy"), row("2026-01-09", -51, "Pharmacy"), row("2026-02-20", -9, "Pharmacy"), row("2024-10-01", -28, "Pharmacy")]), []);
  // The 31st rolls to the end of shorter months.
  const late = build(["2026-06-30", "2026-07-31", "2026-08-31"].map((d) => row(d, -20, "Storage")));
  assert.equal(regularPayments(late)[0]!.nextOn, "2026-09-30");
}

// Cushion counts what the Accounts total counts.
{
  const rows = months(6, 8).flatMap((m) => [row(`${m}-01`, 3000, "Payroll"), row(`${m}-02`, -2000, "Shop", food)]);
  const data = build([...rows, row("2026-06-01", 500, "Gift", { account_id: "old" }), row("2026-08-02", -1000, "Shop", { ...food, account_id: "card" })]);
  assert.equal(data.cashCents, 200000);
  const result = cushion(data)!;
  assert.equal(result.keptCents, Math.round((900000 + 50000 - 700000) / 3));
  assert.ok(Math.abs(result.months - 200000 / (700000 / 3)) < 1e-9);
  assert.equal(cushion(build([row("2026-07-01", -5), row("2026-08-01", -5)])), null);
}
console.log("habits.test.ts: ok");

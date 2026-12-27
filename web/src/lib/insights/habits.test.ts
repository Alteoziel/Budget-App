import assert from "node:assert/strict";
import { buildInsightsDataset } from "@/lib/insights/build";
import type { LedgerRow } from "@/lib/insights/clean";
import { isRetirementAccount } from "@/lib/insights/retirement";
import {
  categoryChanges,
  cushion,
  dueSoon,
  monthlyCost,
  placeKey,
  placeTotals,
  placeTransactions,
  regularPayments,
  spendingPace as paceOf,
} from "@/lib/insights/habits";

const accounts = [
  { id: "chk", name: "Checking", account_type: "checking" },
  { id: "card", name: "Card", account_type: "credit" },
  { id: "old", name: "Hidden", account_type: "savings", include_in_total: false },
];
const categories = [{ id: "food", name: "Groceries" }, { id: "fun", name: "Fun" }];
const spendingPace = (data: ReturnType<typeof build>) => paceOf(data, regularPayments(data));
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
// Late, early and already-entered bills don't bend the forecast.
{
  const usual = (day: string) => months(4, 8).flatMap((m) => [row(`${m}-${day}`, -1200, "Maple Rent"), row(`${m}-03`, -200, "Shop", food), row(`${m}-29`, -600, "Shop", food)]);
  const late = spendingPace(build([...usual("05"), row("2026-09-03", -200, "Shop", food)], "2026-09-07"))!;
  assert.deepEqual(late, { spentCents: 20000, usualByNowCents: 20000, expectedCents: 200000 });
  const early = spendingPace(build([...usual("28"), row("2026-09-03", -200, "Shop", food), row("2026-09-25", -1200, "Maple Rent")], "2026-09-26"))!;
  assert.deepEqual(early, { spentCents: 140000, usualByNowCents: 140000, expectedCents: 200000 });
  const ahead = spendingPace(build([...usual("05"), row("2026-09-05", -1200, "Maple Rent"), row("2026-09-28", -500, "Shop", food)], "2026-09-10"))!;
  assert.deepEqual([ahead.spentCents, ahead.expectedCents], [120000, 200000]); // the $200 shop hasn’t come yet
}
// Sorting transactions isn't spending more, and not having sorted isn't spending less.
{
  const none = months(5, 8).map((m) => row(`${m}-04`, -600, "Market"));
  assert.deepEqual(categoryChanges(build([...none, row("2026-09-04", -600, "Market", food)]), 4), []);
  const sorted = months(5, 8).map((m) => row(`${m}-04`, -600, "Market", food));
  assert.deepEqual(categoryChanges(build([...sorted, row("2026-09-04", -600, "Market")]), 4), []);
}
// On the last day of a short month nothing more is expected.
{
  const past = months(5, 8).map((m, i) => row(`${m}-31`.replace("06-31", "06-30"), -[20, 90, 45, 160][i]!));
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
  // Not bills: meals out, a monthly big shop, cash, checks to different people.
  const dated = (payee: string, list: Array<[string, number]>) => only(list.map(([on, dollars]) => row(on, -dollars, payee)));
  assert.deepEqual(dated("Olive Garden", [["2026-06-20", 42], ["2026-07-19", 55], ["2026-08-22", 38]]), []);
  assert.deepEqual(dated("Costco", [["2026-04-04", 160], ["2026-05-09", 250], ["2026-06-13", 190], ["2026-07-11", 240], ["2026-08-15", 205], ["2026-09-12", 180]]), []);
  assert.deepEqual(only(months(4, 9).map((m, i) => row(`${m}-02`, -(800 + i * 80), `CHECK #${1001 + i}`))), []);
  assert.deepEqual(dated("Flowers", [["2025-09-10", 80], ["2026-09-08", 95]]), []);
  // Rent paid by check at a fixed price is.
  assert.deepEqual(only(months(4, 9).map((m, i) => row(`${m}-02`, -800, `CHECK #${1001 + i}`))), [[80000, false, 0]]);
  // Split on one day, an extra small charge, an extra equal payment.
  assert.deepEqual(only([...each("01", 1200, "Rent"), ...each("01", 900, "Rent")]), [[210000, false, 0]]);
  assert.deepEqual(only([...each("10", 15, "Netflix"), row("2026-09-11", -8, "Netflix")]), [[1500, false, 0]]);
  assert.deepEqual(only([...each("01", 700, "Rent"), row("2026-07-15", -700, "Rent")]), [[70000, false, 0]]);
  // Bills that vary show their average, never “went up”.
  assert.deepEqual(only(each("12", [90, 130, 78, 100, 101, 140], "Power")), [[10650, true, 0]]);
  assert.deepEqual(only(each("12", [90, 130, 78, 101, 140, 141], "Power")), [[11333, true, 0]]);
  // The payee can name the month.
  assert.equal(only(["APR", "MAY", "JUN", "JUL", "AUG", "SEP"].map((name, i) => row(`${months(4, 9)[i]}-08`, -60, `CITY WATER ${name} PMT`))).length, 1);
  // Other rhythms.
  const cost = (list: LedgerRow[]) => regularPayments(build(list)).map((p) => [p.every, monthlyCost([p])]);
  const apart = (days: number, count: number, dollars: number) =>
    Array.from({ length: count }, (_, i) => row(new Date(Date.parse("2026-09-14") - i * days * 86_400_000).toISOString().slice(0, 10), -dollars, "Payee"));
  assert.deepEqual(cost(apart(7, 10, 30)), [["week", 13000]]);
  assert.deepEqual(cost(apart(14, 8, 150)), [["two weeks", 32500]]);
  assert.deepEqual(cost([...each("01", 575, "Rent"), ...each("15", 575, "Rent")]), [["two weeks", 115000]]);
  assert.deepEqual(cost(apart(91, 4, 90)), [["three months", 3000]]);
  assert.deepEqual(cost(apart(182, 2, 600)), [["six months", 10000]]);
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
// Retirement money and what it earns stay out of the cushion.
{
  const rows = months(6, 8).flatMap((m) => [row(`${m}-01`, 3000, "Payroll"), row(`${m}-02`, -2000, "Shop", food)]);
  const plain = cushion(build(rows))!;
  const withIra = buildInsightsDataset(
    [...rows, row("2026-06-05", 50000, "Rollover in", { account_id: "ira" }), row("2026-07-05", 90, "Dividend", { account_id: "ira" })],
    [...accounts, { id: "ira", name: "Roth IRA", account_type: "other" }], categories, "2026-09-15",
  );
  assert.deepEqual(plain.leftOut, []);
  assert.deepEqual(cushion(withIra), { ...plain, leftOut: ["Roth IRA"] });
  // Money put into retirement is saved, not spent, whatever the bank calls it.
  const paidIn = buildInsightsDataset(
    [...rows, ...months(6, 8).flatMap((m) => [row(`${m}-10`, -400, "Vanguard Buy Investment"), row(`${m}-12`, 400, "Contribution", { account_id: "ira" })])],
    [...accounts, { id: "ira", name: "Roth IRA", account_type: "other" }], categories, "2026-09-15",
  );
  assert.equal(cushion(paidIn)!.keptCents, plain.keptCents);
  assert.equal(cushion(paidIn)!.cashCents, plain.cashCents - 120000);
}
{
  const is = (name: string, account_type = "other") => isRetirementAccount({ name, account_type });
  for (const name of ["Roth IRA", "ACME 401(k)", "401K Plan", "My 401k", "403(b)", "457 b", "Thrift Savings Plan", "Retirement", "SEP-IRA", "Pension", "Traditional", "Rollover ·1234", "401-k", "403-b", "401kPlan", "Roth401k", "RothIRA", "IRAs", "PERSONAL_RETIREMENT", "Deferred Compensation", "Profit Sharing Plan", "SEP", "SIMPLE", "Contributory", "TIAA Traditional IRA"]) {
    assert.equal(is(name), true, name);
  }
  assert.equal(is("Retirement savings", "savings"), true);
  assert.equal(is("401k", "checking"), true);
  for (const name of ["Checking", "Savings ·4013", "Ira’s Checking", "Ira's Savings", "Miracle Fund", "Rothschild St house", "Brokerage", "HSA", "Traditional Brokerage", "Individual"]) {
    assert.equal(is(name), false, name);
  }
  for (const name of ["Ira Checking", "Ira Smith Checking", "Ira & Ann Savings", "Joan Roth Savings", "Retired Military Checking", "Ira’s Checking", "Traditional Savings", "Simple Checking"]) {
    assert.equal(is(name, "checking"), false, name);
  }
  for (const name of ["Roth IRA", "IRA CD", "IRA Savings", "IRA", "Roth Savings"]) assert.equal(is(name, "savings"), true, name);
  assert.equal(is("Retirement Rewards Card", "credit"), false);
}
console.log("habits.test.ts: ok");

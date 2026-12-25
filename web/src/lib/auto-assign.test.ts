import assert from "node:assert/strict";
import { assignRule, planAutoAssign, type AutoAssignRow } from "@/lib/auto-assign";

const row = (categoryId: string, extra: Partial<AutoAssignRow> = {}): AutoAssignRow => ({
  categoryId,
  assignMode: "percent",
  assignPercent: 0,
  assignFixedCents: 0,
  assignPriority: 0,
  goalCents: null,
  assignedCents: 0,
  availableCents: 0,
  ...extra,
});
const share = (id: string, assignPercent: number, extra = {}) => row(id, { assignPercent, ...extra });
const fixed = (id: string, assignFixedCents: number) => row(id, { assignMode: "fixed", assignFixedCents });
const goal = (id: string, assignPriority: number, goalCents: number, availableCents = 0) =>
  row(id, { assignPriority, goalCents, availableCents });
const added = (ready: number, rows: AutoAssignRow[]) =>
  Object.fromEntries(planAutoAssign(ready, rows).assignments.map((a) => [a.categoryId, a.addedCents]));

// Shares add to what is already assigned and lose no cents.
assert.deepEqual(added(10000, [share("a", 50), share("b", 30), share("c", 20)]), { a: 5000, b: 3000, c: 2000 });
assert.equal(planAutoAssign(10000, [share("b", 30, { assignedCents: 100 })]).assignments[0]!.assignedCents, 3100);
assert.equal(planAutoAssign(100, [share("a", 33.33), share("b", 33.33), share("c", 33.34)]).totalAdded, 100);
assert.match(planAutoAssign(100, [share("a", 60), share("b", 50)]).error!, /110%/);

// Fixed first, then shares of the whole amount, then goals by order.
assert.deepEqual(
  added(10000, [goal("g2", 2, 9000), share("s", 10), fixed("f", 2500), goal("g1", 1, 4000, 1000)]),
  { f: 2500, s: 1000, g1: 3000, g2: 3500 },
);
// Not enough money: fill in list order and never go past what there is.
assert.deepEqual(added(3000, [fixed("a", 2000), fixed("b", 2000), share("s", 50)]), { a: 2000, b: 1000 });
// The same order number shares evenly, passing on what a full goal doesn't need.
assert.deepEqual(added(1001, [goal("a", 1, 200), goal("b", 1, 5000), goal("c", 1, 5000)]), { a: 200, b: 401, c: 400 });

assert.match(planAutoAssign(0, [share("a", 10)]).error!, /nothing left/i);
assert.match(planAutoAssign(500, [row("a")]).error!, /Open a category/);
assert.match(planAutoAssign(500, [goal("a", 1, 100, 100)]).error!, /already full/);

// Old settings that held several rules at once come down to one.
assert.deepEqual(assignRule(row("a", { assignPercent: 10, assignPriority: 2, goalCents: 100 })), { kind: "goal", order: 2 });
assert.deepEqual(assignRule(row("a", { assignPercent: 10, assignPriority: 2 })), { kind: "share", percent: 10 });
assert.deepEqual(assignRule(row("a", { assignMode: "fixed", assignPercent: 10 })), { kind: "none" });

console.log("auto-assign.test.ts: ok");

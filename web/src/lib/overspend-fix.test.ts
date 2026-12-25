import assert from "node:assert/strict";
import {
  READY_TO_ASSIGN_TARGET_ID,
  allocateDonations,
  overspendDonorSoftnessScore,
  overspendTargets,
  rankOverspendDonors,
  suggestTakes,
  totalShortfallCents,
  type OverspendDonorCandidate,
} from "@/lib/overspend-fix";

const targets = [
  { categoryId: "dining", categoryName: "Dining", shortfallCents: 3000 },
  { categoryId: "gas", categoryName: "Gas", shortfallCents: 1500 },
];

assert.equal(totalShortfallCents(targets), 4500);

const donations = [
  { categoryId: "groceries", categoryName: "Groceries", cents: 2000 },
  { categoryId: "fun", categoryName: "Fun", cents: 3000 },
];

const { allocations, remainingCents, leftoverCents } = allocateDonations(
  targets,
  donations,
);

assert.equal(remainingCents, 0);
assert.equal(leftoverCents, 500);
assert.equal(
  allocations.reduce((sum, a) => sum + a.cents, 0),
  4500,
);
assert.deepEqual(
  allocations.map((a) => [a.fromCategoryId, a.toCategoryId, a.cents]),
  [
    ["groceries", "dining", 2000],
    ["fun", "dining", 1000],
    ["fun", "gas", 1500],
  ],
);

// Underfunded case reports what is still missing.
const short = allocateDonations(targets, [
  { categoryId: "fun", categoryName: "Fun", cents: 1000 },
]);
assert.equal(short.remainingCents, 3500);
assert.equal(short.leftoverCents, 0);

// A category never funds itself.
const selfFund = allocateDonations(
  [{ categoryId: "dining", categoryName: "Dining", shortfallCents: 1000 }],
  [{ categoryId: "dining", categoryName: "Dining", cents: 1000 }],
);
assert.equal(selfFund.allocations.length, 0);
assert.equal(selfFund.remainingCents, 1000);

const short2 = overspendTargets(
  [
    { categoryId: "a", categoryName: "A", availableCents: -500 },
    { categoryId: "b", categoryName: "B", availableCents: 900 },
  ],
  -200,
);
assert.deepEqual(short2.map((t) => [t.categoryId, t.shortfallCents]), [["a", 500], [READY_TO_ASSIGN_TARGET_ID, 200]]);
// Spare money is used first, and no more is taken than needed.
assert.deepEqual(
  [...suggestTakes(1000, 300, [{ categoryId: "b", availableCents: 500 }, { categoryId: "c", availableCents: 900 }])],
  [[READY_TO_ASSIGN_TARGET_ID, 300], ["b", 500], ["c", 200]],
);
assert.deepEqual([...suggestTakes(400, -400, [{ categoryId: "b", availableCents: 500 }])], [["b", 400]]);

const asOf = "2026-07-01";

function donor(
  overrides: Partial<OverspendDonorCandidate> & { categoryId: string },
): OverspendDonorCandidate {
  return {
    availableCents: 10_000,
    activityCents: 0,
    goalCents: null,
    goalFrequency: "monthly",
    goalDueOn: null,
    assignPriority: 0,
    assignMode: "percent",
    assignFixedCents: 0,
    assignPercent: 0,
    ...overrides,
  };
}

// Funded surplus ranks above an underfunded goal, even if the underfunded pile is larger.
const fundedSurplus = donor({
  categoryId: "fun",
  availableCents: 8_000,
  goalCents: 5_000,
  activityCents: -2_000,
});
const underfunded = donor({
  categoryId: "bills",
  availableCents: 20_000,
  goalCents: 40_000,
  goalDueOn: "2026-07-15",
  goalFrequency: "monthly",
});
assert.ok(
  overspendDonorSoftnessScore(fundedSurplus, asOf) >
    overspendDonorSoftnessScore(underfunded, asOf),
);

// Near-term due date is protected more than a distant one (same funding gap).
const dueSoon = donor({
  categoryId: "soon",
  availableCents: 5_000,
  goalCents: 12_000,
  goalFrequency: "monthly",
  goalDueOn: "2026-07-20",
});
const dueLater = donor({
  categoryId: "later",
  availableCents: 5_000,
  goalCents: 12_000,
  goalFrequency: "monthly",
  goalDueOn: "2027-07-01",
});
assert.ok(
  overspendDonorSoftnessScore(dueLater, asOf) >
    overspendDonorSoftnessScore(dueSoon, asOf),
);

// Auto Priority categories are protected vs plain buffers.
const buffer = donor({ categoryId: "buffer", availableCents: 9_000 });
const priority = donor({
  categoryId: "priority",
  availableCents: 9_000,
  assignPriority: 1,
});
assert.ok(
  overspendDonorSoftnessScore(buffer, asOf) >
    overspendDonorSoftnessScore(priority, asOf),
);

// Long-horizon, low-activity goals (savings-shaped) rank below no-goal buffers.
const longHorizon = donor({
  categoryId: "long",
  availableCents: 50_000,
  goalCents: 100_000,
  goalFrequency: "yearly",
  goalDueOn: "2027-12-31",
  activityCents: 0,
});
const noGoal = donor({
  categoryId: "flex",
  availableCents: 12_000,
  activityCents: -3_000,
});
assert.ok(
  overspendDonorSoftnessScore(noGoal, asOf) >
    overspendDonorSoftnessScore(longHorizon, asOf),
);

const ranked = rankOverspendDonors(
  [underfunded, longHorizon, priority, fundedSurplus, noGoal, dueSoon],
  asOf,
);
assert.equal(ranked[0]!.categoryId, "fun");
assert.ok(ranked.findIndex((row) => row.categoryId === "flex") < ranked.findIndex((row) => row.categoryId === "priority"));
assert.equal(ranked.at(-1)!.categoryId === "bills" || ranked.at(-1)!.categoryId === "soon" || ranked.at(-1)!.categoryId === "long", true);

// Manual protect flag removes a category from Fix Now donors entirely.
const protectedBuffer = donor({
  categoryId: "protected",
  availableCents: 99_000,
  excludeFromOverspendCover: true,
});
const openBuffer = donor({
  categoryId: "open",
  availableCents: 1_000,
});
const withoutProtected = rankOverspendDonors([protectedBuffer, openBuffer], asOf);
assert.deepEqual(
  withoutProtected.map((row) => row.categoryId),
  ["open"],
);

console.log("overspend-fix.test.ts: ok");

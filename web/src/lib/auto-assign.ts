/**
 * “Assign for me”. Each category has at most one rule:
 *
 *   fixed   gets the same dollar amount each time
 *   share   gets a percentage of the money that is ready to assign
 *   goal    is topped up to its goal, lowest order number first
 *
 * Fixed amounts go first, then shares, then goals with whatever is left.
 */

export type AssignRule =
  | { kind: "none" }
  | { kind: "fixed"; cents: number }
  | { kind: "share"; percent: number }
  | { kind: "goal"; order: number };

export type AssignRuleKind = AssignRule["kind"];

export type RuleColumns = {
  assignMode: "percent" | "fixed";
  assignPercent: number;
  assignFixedCents: number;
  assignPriority: number;
  goalCents: number | null;
};

export type AutoAssignRow = RuleColumns & {
  categoryId: string;
  assignedCents: number;
  availableCents: number;
};

export type AutoAssignResult = {
  categoryId: string;
  assignedCents: number;
  addedCents: number;
};

const positive = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

/** The one rule the stored settings amount to, as shown on the category. */
export function assignRule(row: RuleColumns): AssignRule {
  if (positive(row.assignPriority) && positive(row.goalCents ?? 0)) {
    return { kind: "goal", order: row.assignPriority };
  }
  if (row.assignMode === "fixed") {
    const cents = Math.floor(positive(row.assignFixedCents));
    return cents > 0 ? { kind: "fixed", cents } : { kind: "none" };
  }
  const percent = positive(row.assignPercent);
  return percent > 0 ? { kind: "share", percent } : { kind: "none" };
}

/** Split whole cents by weight; the largest remainders get the spare cents. */
function splitByWeight(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const exact = weights.map((weight) => (total * weight) / sum);
  const parts = exact.map(Math.floor);
  let spare = total - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (spare <= 0) break;
    parts[i]! += 1;
    spare -= 1;
  }
  return parts;
}

/** Fill needs evenly, handing on whatever a full category doesn’t take. */
function fillEvenly(pool: number, needs: number[]): number[] {
  const given = needs.map(() => 0);
  let left = pool;
  for (;;) {
    const open = needs.flatMap((need, i) => (need > given[i]! ? [i] : []));
    if (left <= 0 || open.length === 0) return given;
    const share = Math.max(1, Math.floor(left / open.length));
    for (const i of open) {
      const amount = Math.min(share, needs[i]! - given[i]!, left);
      given[i]! += amount;
      left -= amount;
    }
  }
}

export function planAutoAssign(
  readyCents: number,
  rows: AutoAssignRow[],
): { assignments: AutoAssignResult[]; totalAdded: number; error?: string } {
  const none = (error: string) => ({ assignments: [], totalAdded: 0, error });
  const pool = Math.floor(positive(readyCents));
  if (pool <= 0) return none("There’s nothing left to assign.");

  const rules = rows.map((row) => ({ row, rule: assignRule(row) }));
  if (rules.every(({ rule }) => rule.kind === "none")) {
    return none("Open a category and choose what “Assign for me” should give it.");
  }

  const added = new Map<string, number>();
  let left = pool;
  const give = (categoryId: string, cents: number) => {
    if (cents <= 0) return;
    added.set(categoryId, (added.get(categoryId) ?? 0) + cents);
    left -= cents;
  };

  for (const { row, rule } of rules) {
    if (rule.kind === "fixed") give(row.categoryId, Math.min(rule.cents, left));
  }

  const shares = rules.flatMap(({ row, rule }) =>
    rule.kind === "share" ? [{ id: row.categoryId, percent: rule.percent }] : [],
  );
  const percentTotal = shares.reduce((sum, share) => sum + share.percent, 0);
  if (percentTotal > 100.0001) {
    return none(
      `Your categories ask for ${Number(percentTotal.toFixed(1))}% in total. Lower some so they add up to 100% or less.`,
    );
  }
  const shareBudget = Math.min(left, Math.floor((pool * percentTotal) / 100 + 1e-6));
  splitByWeight(shareBudget, shares.map((share) => share.percent)).forEach((cents, i) =>
    give(shares[i]!.id, cents),
  );

  const goals = rules.flatMap(({ row, rule }) =>
    rule.kind === "goal"
      ? [{ id: row.categoryId, order: rule.order, need: Math.max(0, row.goalCents! - row.availableCents) }]
      : [],
  );
  for (const order of [...new Set(goals.map((goal) => goal.order))].sort((a, b) => a - b)) {
    const tier = goals.filter((goal) => goal.order === order);
    fillEvenly(left, tier.map((goal) => goal.need)).forEach((cents, i) => give(tier[i]!.id, cents));
  }

  if (added.size === 0) return none("Your goals are already full, so nothing was assigned.");
  const assignedNow = new Map(rows.map((row) => [row.categoryId, row.assignedCents]));
  return {
    assignments: [...added].map(([categoryId, addedCents]) => ({
      categoryId,
      addedCents,
      assignedCents: assignedNow.get(categoryId)! + addedCents,
    })),
    totalAdded: pool - left,
  };
}

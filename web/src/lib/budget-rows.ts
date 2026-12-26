import { computeReadyToAssignCents } from "@/lib/money";
import type { AssignMode, BudgetRow, Category, CategoryGroup, GoalFrequency } from "@/lib/types";

/**
 * Turns stored rows into what the Budget screen shows. Used with the database
 * and by the demo, so both always do the same arithmetic.
 */

export type CategoryRecord = Category & {
  assign_percent?: number;
  assign_mode?: string | null;
  assign_fixed_cents?: number | null;
  assign_priority?: number | null;
  exclude_from_overspend_cover?: boolean | null;
  goal_cents?: number | null;
  goal_name?: string | null;
  goal_frequency?: string | null;
  goal_note?: string | null;
  goal_due_on?: string | null;
};

export function toAssignMode(value: unknown): AssignMode {
  return value === "fixed" ? "fixed" : "percent";
}

const GOAL_FREQUENCIES = new Set([
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
  "once",
]);

export function toGoalFrequency(value: unknown): GoalFrequency {
  return GOAL_FREQUENCIES.has(String(value))
    ? (String(value) as GoalFrequency)
    : "monthly";
}

type AmountRow = { category_id: string | null; amount_cents: number };
type AssignedRow = { category_id: string; assigned_cents: number };

export type BudgetRowsInput = {
  month: string;
  groups: CategoryGroup[] | null;
  categories: CategoryRecord[] | null;
  /** This month, earlier months, and (for this month onwards) later months. */
  assignments: AssignedRow[] | null;
  priorAssignments: AssignedRow[] | null;
  futureAssignments: Array<{ assigned_cents: number }> | null;
  txns: AmountRow[] | null;
  priorTxns: AmountRow[] | null;
};

export type BudgetRows = {
  month: string;
  rows: BudgetRow[];
  readyToAssignCents: number;
  groups: Array<{ id: string; name: string }>;
};

export function buildBudgetRows({
  month,
  groups,
  categories,
  assignments,
  priorAssignments,
  futureAssignments,
  txns,
  priorTxns,
}: BudgetRowsInput): BudgetRows {
  const groupMap = new Map((groups as CategoryGroup[] | null)?.map((g) => [g.id, g]) ?? []);
  const assignedMap = new Map(
    (assignments ?? []).map((a) => [a.category_id as string, a.assigned_cents as number]),
  );

  const carryInMap = new Map<string, number>();
  for (const row of priorAssignments ?? []) {
    const categoryId = row.category_id as string;
    carryInMap.set(
      categoryId,
      (carryInMap.get(categoryId) ?? 0) + (row.assigned_cents as number),
    );
  }
  for (const txn of priorTxns ?? []) {
    const categoryId = txn.category_id as string | null;
    if (!categoryId) continue;
    carryInMap.set(
      categoryId,
      (carryInMap.get(categoryId) ?? 0) + (txn.amount_cents as number),
    );
  }

  const activityMap = new Map<string, number>();
  let uncategorizedCurrent = 0;
  for (const txn of txns ?? []) {
    const amount = txn.amount_cents as number;
    const categoryId = txn.category_id as string | null;
    if (!categoryId) {
      uncategorizedCurrent += amount;
      continue;
    }
    activityMap.set(categoryId, (activityMap.get(categoryId) ?? 0) + amount);
  }

  let uncategorizedPrior = 0;
  for (const txn of priorTxns ?? []) {
    if (txn.category_id == null) {
      uncategorizedPrior += txn.amount_cents as number;
    }
  }

  const priorAssignedTotal = (priorAssignments ?? []).reduce(
    (sum, row) => sum + (row.assigned_cents as number),
    0,
  );
  const totalAssigned = (assignments ?? []).reduce(
    (sum, row) => sum + (row.assigned_cents as number),
    0,
  );
  const futureAssignedTotal = (futureAssignments ?? []).reduce(
    (sum, row) => sum + (row.assigned_cents as number),
    0,
  );

  const rows: BudgetRow[] = ((categories as CategoryRecord[] | null) ?? [])
    .filter((c) => !c.hidden)
    .map((category) => {
      const group = groupMap.get(category.group_id);
      const assignedCents = assignedMap.get(category.id) ?? 0;
      const activityCents = activityMap.get(category.id) ?? 0;
      const carryInCents = carryInMap.get(category.id) ?? 0;
      return {
        categoryId: category.id,
        groupId: category.group_id,
        groupName: group?.name ?? "Ungrouped",
        groupSortOrder: Number(group?.sort_order ?? 0),
        categoryName: category.name,
        categorySortOrder: Number(category.sort_order ?? 0),
        assignedCents,
        activityCents,
        availableCents: carryInCents + assignedCents + activityCents,
        assignPercent: Number(category.assign_percent ?? 0),
        assignMode: toAssignMode(category.assign_mode),
        assignFixedCents: Number(category.assign_fixed_cents ?? 0),
        assignPriority: Math.max(0, Math.floor(Number(category.assign_priority ?? 0))),
        excludeFromOverspendCover: Boolean(category.exclude_from_overspend_cover),
        goalCents:
          category.goal_cents == null ? null : Number(category.goal_cents),
        goalName: category.goal_name ?? "",
        goalFrequency: toGoalFrequency(category.goal_frequency),
        goalNote: category.goal_note ?? "",
        goalDueOn: category.goal_due_on ?? null,
      };
    })
    .sort((a, b) => {
      if (a.groupSortOrder !== b.groupSortOrder) {
        return a.groupSortOrder - b.groupSortOrder;
      }
      const byGroupName = a.groupName.localeCompare(b.groupName);
      if (byGroupName !== 0) return byGroupName;
      if (a.categorySortOrder !== b.categorySortOrder) {
        return a.categorySortOrder - b.categorySortOrder;
      }
      return a.categoryName.localeCompare(b.categoryName);
    });

  const readyToAssignCents = computeReadyToAssignCents({
    uncategorizedPrior,
    uncategorizedCurrent,
    priorAssignedTotal,
    totalAssigned,
    futureAssignedTotal,
  });

  return {
    month,
    rows,
    readyToAssignCents,
    groups: ((groups as CategoryGroup[] | null) ?? [])
      .filter((group) => !group.hidden)
      .slice()
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return a.name.localeCompare(b.name);
      })
      .map((group) => ({ id: group.id, name: group.name })),
  };
}

export type BudgetGroupBlock = { groupId: string; groupName: string; categories: BudgetRow[] };

/** Every group in order, including ones without categories yet. */
export function groupBudgetRows(
  rows: BudgetRow[],
  allGroups: Array<{ id: string; name: string }>,
): BudgetGroupBlock[] {
  return allGroups.map((group) => ({
    groupId: group.id,
    groupName: group.name,
    categories: rows.filter((row) => row.groupId === group.id),
  }));
}

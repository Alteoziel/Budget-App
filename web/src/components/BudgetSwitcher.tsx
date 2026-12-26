"use client";

import { useActions } from "@/components/ActionsProvider";
import type { BudgetRole } from "@/lib/types";

export function BudgetSwitcher({
  budgets,
  activeId,
}: {
  budgets: Array<{ id: string; name: string; role: BudgetRole }>;
  activeId: string;
}) {
  const { switchBudgetAction } = useActions();
  if (budgets.length <= 1) {
    const only = budgets[0];
    return (
      <p className="truncate text-sm font-semibold text-ink-600">
        {only?.name ?? "Budget"}
      </p>
    );
  }

  return (
    <form action={switchBudgetAction}>
      <label>
        <span className="sr-only">Budget</span>
        <select
          name="budget_id"
          defaultValue={activeId}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          className="min-h-11 max-w-[14rem] touch-manipulation rounded-lg border border-ink-900/10 bg-white px-2 text-sm font-semibold text-ink-900 outline-none ring-moss-400 focus:ring-2"
        >
          {budgets.map((budget) => (
            <option key={budget.id} value={budget.id}>
              {budget.name}
            </option>
          ))}
        </select>
      </label>
    </form>
  );
}

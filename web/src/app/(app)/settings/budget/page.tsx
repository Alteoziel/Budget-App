import type { Flash } from "@/components/screens/AccountsView";
import { BudgetSettingsView } from "@/components/screens/BudgetSettingsView";
import { listUserBudgets, requireBudget, roleAtLeast } from "@/lib/budget-context";

export default async function BudgetSettingsPage({ searchParams }: { searchParams: Promise<Flash> }) {
  const [flash, { budget, role }, budgets] = await Promise.all([
    searchParams,
    requireBudget("viewer"),
    listUserBudgets(),
  ]);

  return (
    <BudgetSettingsView
      name={budget.name}
      others={budgets.filter((other) => other.id !== budget.id).map(({ id, name }) => ({ id, name }))}
      canAdmin={roleAtLeast(role, "admin")}
      canEdit={roleAtLeast(role, "editor")}
      isOwner={role === "owner"}
      flash={flash}
    />
  );
}

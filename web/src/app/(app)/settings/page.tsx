import type { Flash } from "@/components/screens/AccountsView";
import { SettingsHomeView, type BankRow } from "@/components/screens/SettingsHomeView";
import { requireBudget, roleAtLeast } from "@/lib/budget-context";

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Flash & { synced?: string }>;
}) {
  const { synced, ...flash } = await searchParams;
  const { supabase, budget, role, user } = await requireBudget("viewer");
  const canAdmin = roleAtLeast(role, "admin");
  const { data: banks } = canAdmin
    ? await supabase
        .from("plaid_items")
        .select("id,institution_name,last_synced_at,last_error")
        .eq("budget_id", budget.id)
        .neq("status", "disconnected")
        .order("created_at")
        .returns<BankRow[]>()
    : { data: null };

  return (
    <SettingsHomeView
      banks={banks ?? []}
      budgetName={budget.name}
      email={user.email ?? ""}
      canAdmin={canAdmin}
      canEdit={roleAtLeast(role, "editor")}
      flash={flash}
      synced={synced}
    />
  );
}

import type { Flash } from "@/components/screens/AccountsView";
import { BankSettingsView } from "@/components/screens/BankSettingsView";
import type { BankRow } from "@/components/screens/SettingsHomeView";
import { requireBudget } from "@/lib/budget-context";
import { plaidConfigured } from "@/lib/plaid/client";

export default async function BankSettingsPage({ searchParams }: { searchParams: Promise<Flash> }) {
  const [flash, { supabase, budget }] = await Promise.all([searchParams, requireBudget("admin")]);
  const { data: banks } = await supabase
    .from("plaid_items")
    .select("id,institution_name,last_synced_at,last_error")
    .eq("budget_id", budget.id)
    .neq("status", "disconnected")
    .order("created_at")
    .returns<BankRow[]>();

  return <BankSettingsView banks={banks ?? []} canConnect={plaidConfigured()} flash={flash} />;
}

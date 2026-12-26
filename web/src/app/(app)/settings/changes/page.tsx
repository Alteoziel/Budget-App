import type { Flash } from "@/components/screens/AccountsView";
import { ChangesView } from "@/components/screens/ChangesView";
import { requireBudget } from "@/lib/budget-context";
import { listRecentBudgetChanges } from "@/lib/change-log";

export default async function ChangesPage({ searchParams }: { searchParams: Promise<Flash> }) {
  const [flash, { supabase, budget }] = await Promise.all([searchParams, requireBudget("editor")]);
  const changes = await listRecentBudgetChanges(supabase, budget.id);

  return (
    <ChangesView
      // Only what the list shows; the saved copies stay on the server.
      changes={changes.map(({ id, summary, created_at, restored_at }) => ({
        id,
        summary,
        created_at,
        restored_at,
      }))}
      flash={flash}
    />
  );
}

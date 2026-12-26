import { ChromeFrame } from "@/components/ChromeFrame";
import { AppLiveShell } from "@/components/AppLiveShell";
import { AppOfflineShell } from "@/components/AppOfflineShell";
import { BudgetSwitcher } from "@/components/BudgetSwitcher";
import { CollaboratorsBadge } from "@/components/CollaboratorsBadge";
import { listUserBudgets, resolveActiveBudget } from "@/lib/budget-context";
import { plaidConfigured } from "@/lib/plaid/client";
import { createClient } from "@/lib/supabase/server";

/** When the server drew this page; see StaleScreenRefresh. */
const requestTime = () => Date.now();

/** Shared authenticated chrome — lives in the layout so tab switches reuse it. */
export async function AppChrome({ children }: { children: React.ReactNode }) {
  const [active, budgets] = await Promise.all([
    resolveActiveBudget(),
    listUserBudgets(),
  ]);

  const bankSyncOnOpen = Boolean(active && plaidConfigured());
  let displayName = "You";
  let uncategorizedCount = 0;
  if (active) {
    const supabase = await createClient();
    const [{ data: profile }, uncategorizedRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("display_name")
        .eq("id", active.userId)
        .maybeSingle(),
      supabase
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("budget_id", active.budget.id)
        .is("category_id", null)
        // Income belongs in Ready to assign, not in a category.
        .lt("amount_cents", 0),
    ]);
    displayName = profile?.display_name?.trim() || "You";
    uncategorizedCount = uncategorizedRes.count ?? 0;
  }

  return (
    <AppLiveShell
      budgetId={active?.budget.id}
      userId={active?.userId}
      displayName={displayName}
      bankSyncOnOpen={bankSyncOnOpen}
      renderedAt={requestTime()}
    >
      <ChromeFrame
        uncategorizedCount={uncategorizedCount}
        header={
          active ? (
            <>
              <BudgetSwitcher budgets={budgets} activeId={active.budget.id} />
              <CollaboratorsBadge />
            </>
          ) : null
        }
      >
        {active ? (
          <AppOfflineShell
            userId={active.userId}
            budgetId={active.budget.id}
          >
            {children}
          </AppOfflineShell>
        ) : (
          children
        )}
      </ChromeFrame>
    </AppLiveShell>
  );
}

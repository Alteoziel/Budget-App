import { DesktopSideNav, MobileBottomNav } from "@/components/AppNav";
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
      {/* Tab bar sits in normal flow: `position: fixed` left a gap under it on iOS. */}
      <div data-app-shell className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-app-glow">
        <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1">
          <DesktopSideNav uncategorizedCount={uncategorizedCount} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain">
            <header className="flex items-center justify-between gap-3 px-4 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 lg:px-8 lg:pt-6">
              {active ? (
                <>
                  <BudgetSwitcher budgets={budgets} activeId={active.budget.id} />
                  <CollaboratorsBadge />
                </>
              ) : null}
            </header>
            <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-8 pt-2 sm:px-6 lg:mx-0 lg:max-w-3xl lg:px-8 lg:pb-10">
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
            </main>
          </div>
        </div>
        <MobileBottomNav uncategorizedCount={uncategorizedCount} />
      </div>
    </AppLiveShell>
  );
}

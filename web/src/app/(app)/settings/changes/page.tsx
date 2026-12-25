import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { Panel, SettingsScreen, secondaryClass } from "@/components/SettingsUi";
import { undoBudgetChangeAction } from "@/lib/actions";
import { requireBudget } from "@/lib/budget-context";
import { listRecentBudgetChanges } from "@/lib/change-log";
import { timeAgo } from "@/lib/time-ago";

export default async function ChangesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const [flash, { supabase, budget }] = await Promise.all([searchParams, requireBudget("editor")]);
  const changes = await listRecentBudgetChanges(supabase, budget.id);

  return (
    <SettingsScreen title="Undo a change" flash={flash}>
      <Panel>
        {changes.length === 0 ? (
          <p className="py-4 text-sm text-ink-600">
            Nothing to undo. Edits and deletes show up here for 7 days.
          </p>
        ) : (
          <ul className="row-divide">
            {changes.map((change) => (
              <li key={change.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink-900">{change.summary}</p>
                  <p className="text-[13px] text-ink-600">{timeAgo(change.created_at)}</p>
                </div>
                {change.restored_at ? (
                  <span className="shrink-0 px-2 text-sm text-ink-600">Undone</span>
                ) : (
                  <form action={undoBudgetChangeAction} className="shrink-0">
                    <input type="hidden" name="change_id" value={change.id} />
                    <PendingSubmitButton
                      pendingLabel="Undoing…"
                      aria-label={`Undo: ${change.summary}`}
                      className={secondaryClass}
                    >
                      Undo
                    </PendingSubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </SettingsScreen>
  );
}

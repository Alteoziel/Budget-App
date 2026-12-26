"use client";

import { useActions } from "@/components/ActionsProvider";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import type { Flash } from "@/components/screens/AccountsView";
import { Panel, SettingsScreen, secondaryClass } from "@/components/SettingsUi";
import { timeAgo } from "@/lib/time-ago";

export type ChangeItem = {
  id: string;
  summary: string;
  created_at: string;
  restored_at: string | null;
};

export function ChangesView({ changes, flash }: { changes: ChangeItem[]; flash?: Flash }) {
  const { undoBudgetChangeAction } = useActions();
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
                  <p suppressHydrationWarning className="text-[13px] text-ink-600">{timeAgo(change.created_at)}</p>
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

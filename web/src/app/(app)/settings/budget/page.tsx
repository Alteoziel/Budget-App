import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { ImportForm } from "@/components/ImportForm";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import {
  Panel,
  SettingsScreen,
  dangerLinkClass,
  fieldClass,
  primaryClass,
  secondaryClass,
} from "@/components/SettingsUi";
import {
  createBudgetAction,
  deleteBudgetAction,
  leaveBudgetAction,
  renameBudgetAction,
  switchBudgetAction,
} from "@/lib/actions";
import { listUserBudgets, requireBudget, roleAtLeast } from "@/lib/budget-context";

const summaryClass =
  "flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-moss-600";

export default async function BudgetSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const [flash, { budget, role }, budgets] = await Promise.all([
    searchParams,
    requireBudget("viewer"),
    listUserBudgets(),
  ]);
  const others = budgets.filter((other) => other.id !== budget.id);

  return (
    <SettingsScreen title="Budget" flash={flash}>
      <Panel title={roleAtLeast(role, "admin") ? "Name" : budget.name}>
        {roleAtLeast(role, "admin") ? (
          <form key={budget.name} action={renameBudgetAction} className="flex gap-2">
            <input name="name" required aria-label="Budget name" defaultValue={budget.name} className={fieldClass} />
            <PendingSubmitButton pendingLabel="Saving…" className={`shrink-0 ${primaryClass}`}>
              Save
            </PendingSubmitButton>
          </form>
        ) : null}
      </Panel>

      {roleAtLeast(role, "editor") ? (
        <Panel title="Import from YNAB">
          <ImportForm />
        </Panel>
      ) : null}

      <Panel title="Other budgets">
        <ul className="row-divide">
          {others.map((other) => (
            <li key={other.id} className="flex items-center justify-between gap-3 py-2">
              <span className="truncate text-base text-ink-900">{other.name}</span>
              <form action={switchBudgetAction}>
                <input type="hidden" name="budget_id" value={other.id} />
                <PendingSubmitButton pendingLabel="Opening…" className={secondaryClass}>
                  Open
                </PendingSubmitButton>
              </form>
            </li>
          ))}
        </ul>
        <details>
          <summary className={summaryClass}>Start another budget</summary>
          <form action={createBudgetAction} className="flex gap-2 pb-2">
            <input name="name" required aria-label="New budget name" placeholder="Name" className={fieldClass} />
            <PendingSubmitButton pendingLabel="Creating…" className={`shrink-0 ${primaryClass}`}>
              Create
            </PendingSubmitButton>
          </form>
        </details>
      </Panel>

      <Panel>
        <details>
          <summary className={summaryClass}>Leave or delete this budget</summary>
          <form action={leaveBudgetAction}>
            <ConfirmSubmit
              message={`Leave “${budget.name}”? You’ll need a new invite to come back.`}
              pendingLabel="Leaving…"
              className={dangerLinkClass}
            >
              Leave “{budget.name}”
            </ConfirmSubmit>
          </form>
          {role === "owner" ? (
            <form action={deleteBudgetAction} className="mt-2 space-y-2 border-t border-ink-900/10 pt-3">
              <p className="text-sm text-ink-600">
                Deleting removes everything in “{budget.name}” for everyone, and can’t be undone. To confirm, type
                the budget’s name and then DELETE.
              </p>
              <input name="confirm_name" aria-label="Budget name to confirm" placeholder={budget.name} autoComplete="off" className={fieldClass} />
              <input name="confirm_delete" aria-label="Type DELETE" placeholder="DELETE" autoComplete="off" className={fieldClass} />
              <PendingSubmitButton
                pendingLabel="Deleting…"
                className="min-h-11 rounded-lg bg-coral-500 px-4 text-sm font-semibold text-sand-50"
              >
                Delete budget
              </PendingSubmitButton>
            </form>
          ) : null}
        </details>
      </Panel>
    </SettingsScreen>
  );
}

"use client";

import {
  useBeginLocalBudgetMutation,
  useNotifyBudgetChange,
} from "@/components/BudgetRealtimeProvider";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { categoryAmountAction } from "@/lib/actions";
import type { BudgetRow } from "@/lib/types";

const inputClass =
  "min-h-11 w-full touch-manipulation rounded-lg border border-ink-900/15 bg-white px-3 text-base outline-none ring-moss-400 focus:ring-2";
const plainBtnClass =
  "rounded-lg border border-ink-900/15 bg-white px-3 text-sm font-semibold text-ink-800";

function dollars(cents: number): string {
  return cents > 0 ? (cents / 100).toFixed(2) : "";
}

export function CategoryAssignControl({
  month,
  row,
}: {
  month: string;
  row: BudgetRow;
}) {
  const notifyChange = useNotifyBudgetChange();
  const beginLocalMutation = useBeginLocalBudgetMutation();

  async function save(formData: FormData) {
    // Arm echo-skip before the write so realtime can't paint a stale screen
    // between the save and its own response, which carries the updated screen.
    const endLocalMutation = beginLocalMutation();
    try {
      await categoryAmountAction(formData);
      notifyChange();
    } finally {
      endLocalMutation();
    }
  }

  const target = (
    <>
      <input type="hidden" name="category_id" value={row.categoryId} />
      <input type="hidden" name="month" value={month} />
    </>
  );
  const rules = [
    {
      intent: "auto_percent",
      label: "Share of new money",
      unit: "%",
      value: row.assignMode !== "fixed" && row.assignPercent > 0 ? String(row.assignPercent) : "",
    },
    {
      intent: "auto_fixed",
      label: "Or a fixed amount",
      unit: "$",
      value: row.assignMode === "fixed" ? dollars(row.assignFixedCents) : "",
    },
    {
      intent: "auto_priority",
      label: "Priority (1 is filled first)",
      unit: "#",
      value: row.assignPriority > 0 ? String(row.assignPriority) : "",
    },
  ];

  return (
    <div className="pb-2 pt-1">
      <form action={save} className="space-y-2">
        {target}
        <input
          name="amount"
          aria-label={`Amount for ${row.categoryName}`}
          inputMode="decimal"
          placeholder="Amount"
          className={inputClass}
        />
        <div className="grid grid-cols-3 gap-2">
          <PendingSubmitButton
            name="intent"
            value="add"
            pendingLabel="Saving…"
            className="rounded-lg bg-moss-500 px-3 text-sm font-semibold text-sand-50"
          >
            Add
          </PendingSubmitButton>
          <PendingSubmitButton name="intent" value="sub" pendingLabel="Saving…" className={plainBtnClass}>
            Take out
          </PendingSubmitButton>
          <PendingSubmitButton name="intent" value="set" pendingLabel="Saving…" className={plainBtnClass}>
            Set to
          </PendingSubmitButton>
        </div>
      </form>

      <details className="group mt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-moss-600">
          Automatic amount
          <span className="font-normal text-ink-500">
            {row.assignMode === "fixed" && row.assignFixedCents > 0
              ? `$${dollars(row.assignFixedCents)}`
              : row.assignPercent > 0 && row.assignMode !== "fixed"
                ? `${row.assignPercent}%`
                : "off"}
          </span>
        </summary>
        <p className="pb-2 text-[13px] text-ink-500">
          What this category gets when you tap “Assign for me”. Enter 0 to turn one off.
        </p>
        <div className="space-y-2">
          {rules.map((rule) => (
            <form key={`${rule.intent}:${rule.value}`} action={save} className="flex items-end gap-2">
              {target}
              <label className="min-w-0 flex-1 text-[13px] text-ink-600">
                {rule.label} ({rule.unit})
                <input
                  name="amount"
                  inputMode="decimal"
                  defaultValue={rule.value}
                  placeholder="0"
                  className={`mt-1 ${inputClass}`}
                />
              </label>
              <PendingSubmitButton name="intent" value={rule.intent} pendingLabel="…" className={plainBtnClass}>
                Save
              </PendingSubmitButton>
            </form>
          ))}
        </div>
      </details>
    </div>
  );
}

"use client";

import { unstable_rethrow } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  useBeginLocalBudgetMutation,
  useNotifyBudgetChange,
} from "@/components/BudgetRealtimeProvider";
import { Sheet } from "@/components/Sheet";
import { useActions } from "@/components/ActionsProvider";
import { currentIsoDate, dollarsToCents, formatCents } from "@/lib/money";
import {
  READY_TO_ASSIGN_TARGET_ID,
  overspendTargets,
  rankOverspendDonors,
  suggestTakes,
  totalShortfallCents,
} from "@/lib/overspend-fix";
import type { BudgetRow } from "@/lib/types";

/** Shows what is short with a ready-made plan. Confirm it, or change where from. */
export function CoverSheet({
  month,
  rows,
  readyToAssignCents,
  onClose,
  onDone,
}: {
  month: string;
  rows: BudgetRow[];
  readyToAssignCents: number;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { coverOverspendingAction } = useActions();
  const notifyChange = useNotifyBudgetChange();
  const beginLocalMutation = useBeginLocalBudgetMutation();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const targets = useMemo(() => overspendTargets(rows, readyToAssignCents), [rows, readyToAssignCents]);
  const need = totalShortfallCents(targets);
  const sources = useMemo(() => {
    const donors = rankOverspendDonors(rows.filter((row) => row.availableCents > 0), currentIsoDate());
    const ready = { categoryId: READY_TO_ASSIGN_TARGET_ID, categoryName: "Ready to assign", availableCents: readyToAssignCents };
    return [...(readyToAssignCents > 0 ? [ready] : []), ...donors];
  }, [rows, readyToAssignCents]);
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const suggested = suggestTakes(
      need,
      readyToAssignCents,
      sources.filter((source) => source.categoryId !== READY_TO_ASSIGN_TARGET_ID),
    );
    return Object.fromEntries([...suggested].map(([id, cents]) => [id, (cents / 100).toFixed(2)]));
  });
  const [suggestedIds] = useState(() => new Set(Object.keys(draft)));

  const takes = sources.flatMap((source) => {
    const text = (draft[source.categoryId] ?? "").trim();
    if (!text) return [];
    const cents = dollarsToCents(text);
    const problem =
      cents == null || cents < 0
        ? "Enter an amount like 25 or 25.50"
        : cents > source.availableCents
          ? `Only ${formatCents(source.availableCents)} here`
          : null;
    return cents === 0 ? [] : [{ categoryId: source.categoryId, cents: cents ?? 0, problem }];
  });
  const problems = new Map(takes.map((take) => [take.categoryId, take.problem]));
  const total = takes.reduce((sum, take) => sum + take.cents, 0);
  const hasProblem = takes.some((take) => take.problem);
  const visible = showAll ? sources : sources.filter((source) => suggestedIds.has(source.categoryId));

  function confirm() {
    setError(null);
    startTransition(async () => {
      const end = beginLocalMutation();
      try {
        const result = await coverOverspendingAction({
          month,
          takes: takes.map(({ categoryId, cents }) => ({ categoryId, cents })),
        });
        if (result.ok) {
          notifyChange();
          onDone(result.message ?? "Covered.");
        } else {
          setError(result.error);
        }
      } catch (error) {
        unstable_rethrow(error);
        setError("That didn’t save. Check your connection and try again.");
      } finally {
        end();
      }
    });
  }

  return (
    <Sheet title="Cover it" subtitle={`${formatCents(need)} short`} onClose={onClose}>
      <ul className="row-divide">
        {targets.map((target) => (
          <li key={target.categoryId} className="flex justify-between gap-3 py-2 text-sm">
            <span className="truncate text-ink-900">
              {target.categoryId === READY_TO_ASSIGN_TARGET_ID ? "Assigned more than you have" : target.categoryName}
            </span>
            <span className="shrink-0 font-semibold text-coral-600">{formatCents(target.shortfallCents)}</span>
          </li>
        ))}
      </ul>

      <h3 className="mt-3 text-sm font-semibold text-ink-900">Take it from</h3>
      {sources.length === 0 ? (
        <p className="py-2 text-sm text-ink-600">
          No category has money to spare right now. This will clear once more money comes in.
        </p>
      ) : (
        <ul className="mt-1 space-y-2">
          {visible.map((source) => {
            const problem = problems.get(source.categoryId);
            return (
              <li key={source.categoryId}>
                <label className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink-900">{source.categoryName}</span>
                    <span className={`block text-[13px] ${problem ? "font-semibold text-coral-600" : "text-ink-600"}`}>
                      {problem ?? `${formatCents(source.availableCents)} there`}
                    </span>
                  </span>
                  <input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={draft[source.categoryId] ?? ""}
                    onChange={(event) => {
                      const text = event.target.value;
                      setDraft((now) => ({ ...now, [source.categoryId]: text }));
                    }}
                    className="min-h-11 w-28 shrink-0 rounded-lg border border-ink-900/15 bg-white px-3 text-right text-base text-ink-900 outline-none ring-moss-400 focus:ring-2"
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {!showAll && visible.length < sources.length ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-11 text-sm font-semibold text-moss-600"
        >
          Take from somewhere else
        </button>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 rounded-lg bg-coral-500/15 px-3 py-2 text-sm font-semibold text-coral-600">
          {error}
        </p>
      ) : null}
      {sources.length > 0 ? (
        <button
          type="button"
          disabled={pending || hasProblem || total <= 0 || total > need}
          onClick={confirm}
          className="mt-3 min-h-12 w-full rounded-lg bg-moss-500 px-4 text-sm font-semibold text-sand-50 disabled:opacity-50"
        >
          {pending
            ? "Covering…"
            : total > need
              ? `${formatCents(total - need)} too much`
              : total < need && total > 0
                ? `Cover ${formatCents(total)} of ${formatCents(need)}`
                : `Cover ${formatCents(need)}`}
        </button>
      ) : null}
    </Sheet>
  );
}

"use client";

import { useState, useSyncExternalStore } from "react";
import { Money } from "@/components/Money";
import { OverspentFixer, type FixerStage } from "@/components/OverspentFixer";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { autoAssignAction } from "@/lib/actions";
import type { AutoAssignMode } from "@/lib/auto-assign";
import { formatBudgetMonth } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

const MODE_STORAGE_KEY = "alte-auto-assign-mode";
const modeListeners = new Set<() => void>();

function readStoredMode(): AutoAssignMode {
  if (typeof window === "undefined") return "regular";
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === "priority"
      ? "priority"
      : "regular";
  } catch {
    return "regular";
  }
}

function subscribeMode(onStoreChange: () => void) {
  modeListeners.add(onStoreChange);
  return () => {
    modeListeners.delete(onStoreChange);
  };
}

function writeStoredMode(mode: AutoAssignMode) {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore quota / private-mode failures.
  }
  for (const listener of modeListeners) listener();
}

export function BudgetOverview({
  month,
  liveMonth,
  rows,
  readyToAssignCents,
}: {
  month: string;
  liveMonth: string;
  rows: BudgetRow[];
  readyToAssignCents: number;
}) {
  const [stage, setStage] = useState<FixerStage>("idle");
  const assignMode = useSyncExternalStore(
    subscribeMode,
    readStoredMode,
    () => "regular" as AutoAssignMode,
  );
  const usesPriority =
    assignMode === "priority" || rows.some((row) => row.assignPriority > 0);
  const shortfall = readyToAssignCents < 0;
  const canAutoAssign = readyToAssignCents > 0;
  const canFix = shortfall || rows.some((row) => row.availableCents < 0);
  const isFutureMonth = month > liveMonth;
  // Sticky only when there’s money left to assign (skip transform animation —
  // it breaks position: sticky).
  const stickyReady = canAutoAssign;

  return (
    <>
      <OverspentFixer
        month={month}
        rows={rows}
        readyToAssignCents={readyToAssignCents}
        stage={stage}
        onStageChange={setStage}
      />

      <section
        className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${
          shortfall ? "hero-panel-alert" : "hero-panel"
        } ${
          stickyReady
            ? "sticky top-[max(0.5rem,env(safe-area-inset-top))] z-40 shadow-soft"
            : "animate-rise"
        }`}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold opacity-80">
            Ready to assign
          </p>
          <p className="font-display text-2xl font-bold leading-tight">
            <Money cents={readyToAssignCents} className="text-inherit" />
          </p>
          {isFutureMonth ? (
            <p className="mt-0.5 text-[11px] font-semibold opacity-75">
              From {formatBudgetMonth(liveMonth)}
            </p>
          ) : null}
        </div>

        {canAutoAssign ? (
          <form
            action={autoAssignAction}
            className="shrink-0"
          >
            <input type="hidden" name="month" value={month} />
            <input type="hidden" name="mode" value={assignMode} />
            <PendingSubmitButton
              pendingLabel="Assigning…"
              className="min-h-11 rounded-xl bg-[#f4f5f3] px-4 text-sm font-bold text-[#1b3328] disabled:opacity-60"
            >
              Assign for me
            </PendingSubmitButton>
          </form>
        ) : canFix ? (
          <button
            type="button"
            onClick={() => setStage("banner")}
            className={`min-h-11 shrink-0 rounded-xl px-4 text-sm font-bold ${
              shortfall
                ? "bg-sand-50 text-coral-600 dark:bg-ink-900 dark:text-coral-500"
                : "bg-coral-500 text-sand-50"
            }`}
          >
            Cover it
          </button>
        ) : (
          <p className="shrink-0 text-xs font-semibold opacity-80">All assigned</p>
        )}
      </section>
      {canAutoAssign && usesPriority ? (
        <label className="mt-2 flex items-center justify-between gap-3 px-1 text-sm text-ink-600">
          “Assign for me” fills categories by
          <select
            value={assignMode}
            onChange={(event) =>
              writeStoredMode(event.target.value === "priority" ? "priority" : "regular")
            }
            className="min-h-11 rounded-lg border border-ink-900/10 bg-white px-2 text-sm font-semibold text-ink-900"
          >
            <option value="regular">their share</option>
            <option value="priority">priority order</option>
          </select>
        </label>
      ) : null}
      {shortfall ? (
        <p className="mt-2 text-xs font-semibold text-coral-600">
          You’ve assigned more than you have. Tap “Cover it” to fix that.
        </p>
      ) : null}
    </>
  );
}

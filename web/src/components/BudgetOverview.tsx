"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import {
  useBeginLocalBudgetMutation,
  useNotifyBudgetChange,
} from "@/components/BudgetRealtimeProvider";
import { CoverSheet } from "@/components/CoverSheet";
import { Money } from "@/components/Money";
import { useActions } from "@/components/ActionsProvider";
import { formatCents } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

export function BudgetOverview({
  month,
  canEdit,
  rows,
  readyToAssignCents,
  onMessage,
}: {
  month: string;
  canEdit: boolean;
  rows: BudgetRow[];
  readyToAssignCents: number;
  onMessage: (message: string, tone: "error" | "success") => void;
}) {
  const { autoAssignAction } = useActions();
  const [covering, setCovering] = useState(false);
  const [assigning, startAssigning] = useTransition();
  const notifyChange = useNotifyBudgetChange();
  const beginLocalMutation = useBeginLocalBudgetMutation();
  const overspent = rows.filter((row) => row.availableCents < 0);
  const overspentCents = overspent.reduce((sum, row) => sum - row.availableCents, 0);
  const overAssigned = readyToAssignCents < 0;

  function assign() {
    startAssigning(async () => {
      const end = beginLocalMutation();
      try {
        const result = await autoAssignAction(month);
        if (result.ok) notifyChange();
        onMessage(result.ok ? (result.message ?? "Assigned.") : result.error, result.ok ? "success" : "error");
      } catch (error) {
        unstable_rethrow(error);
        onMessage("That didn’t save. Check your connection and try again.", "error");
      } finally {
        end();
      }
    });
  }

  const coverButton = (
    <button
      type="button"
      onClick={() => setCovering(true)}
      className="min-h-11 shrink-0 rounded-lg bg-coral-500 px-4 text-sm font-semibold text-sand-50"
    >
      Cover it
    </button>
  );

  return (
    <>
      <section
        className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${overAssigned ? "hero-panel-alert" : "hero-panel"}`}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm opacity-85">{overAssigned ? "Assigned more than you have" : "Ready to assign"}</p>
          <p className="text-2xl font-bold leading-tight">
            <Money cents={overAssigned ? -readyToAssignCents : readyToAssignCents} className="text-inherit" />
          </p>
        </div>
        {canEdit && readyToAssignCents > 0 ? (
          <button
            type="button"
            onClick={assign}
            disabled={assigning}
            className="min-h-11 shrink-0 rounded-lg bg-[#f4f5f3] px-4 text-sm font-semibold text-[#1b3328] disabled:opacity-60"
          >
            {assigning ? "Assigning…" : "Assign for me"}
          </button>
        ) : null}
      </section>

      {overspent.length > 0 || overAssigned ? (
        <section className="card-surface mt-3 flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <p className="min-w-0 text-sm text-ink-900">
            {overspent.length === 0 ? (
              "Take some back out of your categories."
            ) : (
              <>
                <span className="font-semibold">
                  {overspent.length === 1 ? overspent[0]!.categoryName : `${overspent.length} categories`}
                </span>{" "}
                overspent by <span className="font-semibold text-coral-600">{formatCents(overspentCents)}</span>
              </>
            )}
          </p>
          {canEdit ? coverButton : null}
        </section>
      ) : null}

      {covering ? (
        <CoverSheet
          month={month}
          rows={rows}
          readyToAssignCents={readyToAssignCents}
          onClose={() => setCovering(false)}
          onDone={(message) => {
            setCovering(false);
            onMessage(message, "success");
          }}
        />
      ) : null}
    </>
  );
}

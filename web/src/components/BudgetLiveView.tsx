"use client";

import { useState } from "react";
import { AddCategoryForm } from "@/components/AddCategoryForm";
import { AppShell } from "@/components/AppShell";
import { BudgetCalendarPicker } from "@/components/BudgetCalendarPicker";
import { BudgetManager } from "@/components/BudgetManager";
import { BudgetOverview } from "@/components/BudgetOverview";
import { FlashError } from "@/components/FlashError";
import { formatBudgetMonth } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

type GroupBlock = {
  groupId: string;
  groupName: string;
  categories: BudgetRow[];
};

export function BudgetLiveView({
  month,
  canEdit,
  liveMonth,
  groups,
  allGroups,
  rows,
  readyToAssignCents,
  error,
}: {
  month: string;
  canEdit: boolean;
  liveMonth: string;
  groups: GroupBlock[];
  allGroups: Array<{ id: string; name: string }>;
  rows: BudgetRow[];
  readyToAssignCents: number;
  error?: string;
}) {
  const [wantsEditing, setEditing] = useState(false);
  const isEmpty = groups.every((group) => group.categories.length === 0);
  const editing = canEdit && wantsEditing && groups.length > 0;
  const [flash, setFlash] = useState<{ id: number; message: string; tone: "error" | "success" } | null>(null);
  const isFutureMonth = month > liveMonth;

  return (
    <AppShell
      title="Budget"
      subtitle={
        <BudgetCalendarPicker
          selectedAs={isFutureMonth ? month : null}
          currentMonth={liveMonth}
          buttonLabel={formatBudgetMonth(month)}
        />
      }
      actions={
        canEdit && groups.length > 0 ? (
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => setEditing((value) => !value)}
            className="min-h-11 rounded-lg px-3 text-sm font-semibold text-moss-600"
          >
            {editing ? "Done" : "Edit"}
          </button>
        ) : null
      }
    >
      <FlashError message={error} />
      {flash ? <FlashError key={flash.id} message={flash.message} tone={flash.tone} /> : null}
      {isFutureMonth ? (
        <p className="mb-3 text-sm text-ink-600">
          You’re planning ahead. Money you assign here comes out of {formatBudgetMonth(liveMonth)}.
        </p>
      ) : null}
      {editing ? null : (
        <BudgetOverview
          month={month}
          canEdit={canEdit}
          rows={rows}
          readyToAssignCents={readyToAssignCents}
          onMessage={(message, tone) => setFlash((last) => ({ id: (last?.id ?? 0) + 1, message, tone }))}
        />
      )}
      {canEdit && (editing || isEmpty) ? (
        <section className="card-surface mb-4 rounded-2xl px-4 pb-4 pt-3">
          <h2 className="text-base font-bold text-ink-900">Add a category</h2>
          <AddCategoryForm groups={allGroups} />
        </section>
      ) : null}
      {groups.length > 0 ? (
        <div className="mt-4">
          <BudgetManager
            month={month}
            canEdit={canEdit}
            editing={editing}
            groups={editing ? groups : groups.filter((group) => group.categories.length > 0)}
            readyToAssignCents={readyToAssignCents}
          />
        </div>
      ) : null}
    </AppShell>
  );
}

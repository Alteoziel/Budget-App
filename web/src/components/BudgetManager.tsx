"use client";

import { useMemo, useState } from "react";
import { useBudgetRealtime } from "@/components/BudgetRealtimeProvider";
import { CategorySheet } from "@/components/CategorySheet";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { useActions } from "@/components/ActionsProvider";
import { formatCents } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

type GroupBlock = {
  groupId: string;
  groupName: string;
  categories: BudgetRow[];
};
type FormAction = (formData: FormData) => void | Promise<void>;

export function BudgetManager({
  month,
  canEdit,
  editing,
  groups,
  readyToAssignCents,
}: {
  month: string;
  canEdit: boolean;
  /** Rename, move and delete instead of opening categories. */
  editing: boolean;
  groups: GroupBlock[];
  readyToAssignCents: number;
}) {
  const {
    deleteCategoryAction,
    deleteCategoryGroupAction,
    renameCategoryAction,
    renameCategoryGroupAction,
    reorderCategoryAction,
    reorderCategoryGroupAction,
  } = useActions();
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const { peers } = useBudgetRealtime();
  const editedBy = useMemo(() => {
    const map = new Map<string, string>();
    for (const peer of peers) if (peer.editing) map.set(peer.editing.id, peer.displayName);
    return map;
  }, [peers]);
  const openRow = openId
    ? groups.flatMap((group) => group.categories).find((row) => row.categoryId === openId)
    : null;

  function toggle(groupId: string) {
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(groupId)) next.add(groupId);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      {groups.map((group, groupIndex) => {
        const isClosed = !editing && closed.has(group.groupId);
        return (
          <section key={group.groupId} className="card-surface overflow-hidden rounded-2xl">
            {editing ? (
              <EditRow
                key={group.groupName}
                id={group.groupId}
                idName="group_id"
                name={group.groupName}
                kind="group"
                rename={renameCategoryGroupAction}
                move={reorderCategoryGroupAction}
                remove={deleteCategoryGroupAction}
                warning={`Delete “${group.groupName}” and its ${group.categories.length} categories? Their transactions stay, without a category.`}
                canUp={groupIndex > 0}
                canDown={groupIndex < groups.length - 1}
              />
            ) : (
              <button
                type="button"
                aria-expanded={!isClosed}
                onClick={() => toggle(group.groupId)}
                className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-sm text-ink-600"
              >
                <span aria-hidden className={`text-xs transition-transform ${isClosed ? "-rotate-90" : ""}`}>
                  ▾
                </span>
                <span className="truncate font-semibold">{group.groupName}</span>
                <span className="ml-auto shrink-0">
                  {formatCents(group.categories.reduce((sum, row) => sum + row.availableCents, 0))}
                </span>
              </button>
            )}

            {isClosed ? null : (
              <ul className="row-divide border-t border-ink-900/5">
                {group.categories.map((row, index) => (
                  <li key={row.categoryId}>
                    {editing ? (
                      <EditRow
                        key={row.categoryName}
                        id={row.categoryId}
                        idName="category_id"
                        name={row.categoryName}
                        kind="category"
                        rename={renameCategoryAction}
                        move={reorderCategoryAction}
                        remove={deleteCategoryAction}
                        warning={`Delete “${row.categoryName}”? Its transactions stay, without a category.`}
                        canUp={index > 0}
                        canDown={index < group.categories.length - 1}
                      />
                    ) : (
                      <CategoryRow
                        row={row}
                        editedBy={editedBy.get(row.categoryId)}
                        onOpen={() => setOpenId(row.categoryId)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {openRow ? (
        <CategorySheet
          key={openRow.categoryId}
          row={openRow}
          month={month}
          canEdit={canEdit}
          readyToAssignCents={readyToAssignCents}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

function CategoryRow({
  row,
  editedBy,
  onOpen,
}: {
  row: BudgetRow;
  editedBy?: string;
  onOpen: () => void;
}) {
  const overspent = row.availableCents < 0;
  const goal = row.goalCents ?? 0;
  const progress = goal > 0 ? Math.max(0, Math.min(100, (row.availableCents / goal) * 100)) : 0;
  return (
    <button type="button" onClick={onOpen} className="block min-h-14 w-full px-4 py-2.5 text-left">
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-base font-semibold text-ink-900">{row.categoryName}</span>
        <span className={`shrink-0 text-base font-semibold ${overspent ? "text-coral-600" : "text-ink-900"}`}>
          {formatCents(row.availableCents)}
        </span>
      </span>
      <span className="flex justify-between gap-3 text-[13px] text-ink-600">
        <span className="truncate">
          {editedBy
            ? `${editedBy} is editing this`
            : goal > 0
              ? progress >= 100
                ? "Goal reached"
                : `${Math.floor(progress)}% of ${formatCents(goal)}`
              : `${formatCents(row.assignedCents)} assigned`}
        </span>
        <span className={`shrink-0 ${overspent ? "font-semibold text-coral-600" : ""}`}>
          {overspent ? "overspent" : "left"}
        </span>
      </span>
      {goal > 0 ? (
        <span className="mt-1.5 block h-1 rounded-full bg-ink-900/10">
          <span className="block h-full rounded-full bg-moss-500" style={{ width: `${progress}%` }} />
        </span>
      ) : null}
    </button>
  );
}

function EditRow({
  id,
  idName,
  name,
  kind,
  rename,
  move,
  remove,
  warning,
  canUp,
  canDown,
}: {
  id: string;
  idName: string;
  name: string;
  kind: "group" | "category";
  rename: FormAction;
  move: FormAction;
  remove: FormAction;
  warning: string;
  canUp: boolean;
  canDown: boolean;
}) {
  const [draft, setDraft] = useState(name);
  const changed = draft.trim() !== "" && draft.trim() !== name;
  const idField = <input type="hidden" name={idName} value={id} />;
  const icon = "flex w-10 items-center justify-center rounded-lg text-base font-semibold disabled:opacity-25";
  return (
    <div className="flex items-center gap-1 py-1 pl-3 pr-1">
      <form action={rename} className="flex min-w-0 flex-1 items-center gap-1">
        {idField}
        <input
          name="name"
          required
          aria-label={`Name of ${name}`}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className={`min-h-11 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-base text-ink-900 outline-none ring-moss-400 focus:border-ink-900/15 focus:bg-white focus:ring-2 ${
            kind === "group" ? "font-semibold text-ink-600" : ""
          }`}
        />
        {changed ? (
          <PendingSubmitButton pendingLabel="…" className="shrink-0 px-2 text-sm font-semibold text-moss-600">
            Save
          </PendingSubmitButton>
        ) : null}
      </form>
      {(["up", "down"] as const).map((direction) => (
        <form key={direction} action={move}>
          {idField}
          <input type="hidden" name="direction" value={direction} />
          <PendingSubmitButton
            pendingLabel="…"
            disabled={direction === "up" ? !canUp : !canDown}
            aria-label={`Move ${name} ${direction}`}
            className={`${icon} text-moss-600`}
          >
            {direction === "up" ? "↑" : "↓"}
          </PendingSubmitButton>
        </form>
      ))}
      <form action={remove}>
        {idField}
        <PendingSubmitButton
          pendingLabel="…"
          aria-label={`Delete ${name}`}
          className={`${icon} text-coral-600`}
          onClick={(event) => {
            if (!confirm(warning)) event.preventDefault();
          }}
        >
          ✕
        </PendingSubmitButton>
      </form>
    </div>
  );
}

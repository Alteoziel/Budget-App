"use client";

import { useMemo, useState } from "react";
import {
  useAnnounceEditing,
  useBudgetRealtime,
} from "@/components/BudgetRealtimeProvider";
import { CategoryAssignControl } from "@/components/CategoryAssignControl";
import { CategoryGoalButton } from "@/components/CategoryGoalButton";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import {
  deleteCategoryAction,
  deleteCategoryGroupAction,
  renameCategoryAction,
  renameCategoryGroupAction,
  reorderCategoryAction,
  reorderCategoryGroupAction,
  toggleCategoryOverspendCoverAction,
} from "@/lib/actions";
import { formatCents } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

type GroupBlock = {
  groupId: string;
  groupName: string;
  categories: BudgetRow[];
};

const moveBtnClass =
  "min-h-9 min-w-9 rounded-lg border border-ink-900/15 bg-sand-50 px-1.5 text-xs font-bold text-ink-700 disabled:cursor-not-allowed disabled:opacity-30";

function MoveButtons({
  action,
  idName,
  idValue,
  canUp,
  canDown,
}: {
  action: (formData: FormData) => void | Promise<void>;
  idName: string;
  idValue: string;
  canUp: boolean;
  canDown: boolean;
}) {
  return (
    <div className="flex shrink-0 gap-1">
      <form action={action}>
        <input type="hidden" name={idName} value={idValue} />
        <input type="hidden" name="direction" value="up" />
        <PendingSubmitButton
          pendingLabel="…"
          disabled={!canUp}
          className={moveBtnClass}
          aria-label="Move up"
        >
          ↑
        </PendingSubmitButton>
      </form>
      <form action={action}>
        <input type="hidden" name={idName} value={idValue} />
        <input type="hidden" name="direction" value="down" />
        <PendingSubmitButton
          pendingLabel="…"
          disabled={!canDown}
          className={moveBtnClass}
          aria-label="Move down"
        >
          ↓
        </PendingSubmitButton>
      </form>
    </div>
  );
}

export function BudgetManager({
  month,
  organizing,
  groups,
  collapsedGroupIds,
  onCollapsedGroupIdsChange,
}: {
  month: string;
  /** Show the controls for renaming, moving and deleting. */
  organizing: boolean;
  groups: GroupBlock[];
  collapsedGroupIds: Set<string>;
  onCollapsedGroupIdsChange: (next: Set<string>) => void;
}) {
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [expandedCategoryId, setExpandedCategoryId] = useState<string | null>(null);
  const { peers } = useBudgetRealtime();

  const editingGroup = editingGroupId
    ? groups.find((group) => group.groupId === editingGroupId)
    : null;
  const editingCategory = editingCategoryId
    ? groups
        .flatMap((group) => group.categories)
        .find((row) => row.categoryId === editingCategoryId)
    : null;

  useAnnounceEditing(
    editingGroup
      ? {
          kind: "group",
          id: editingGroup.groupId,
          label: `group · ${editingGroup.groupName}`,
        }
      : editingCategory
        ? {
            kind: "category",
            id: editingCategory.categoryId,
            label: `category · ${editingCategory.categoryName}`,
          }
        : null,
  );

  const peerEditingByCategoryId = useMemo(() => {
    const map = new Map<string, string>();
    for (const peer of peers) {
      if (
        peer.editing &&
        (peer.editing.kind === "category" || peer.editing.kind === "goal")
      ) {
        map.set(peer.editing.id, peer.displayName);
      }
    }
    return map;
  }, [peers]);

  const peerEditingByGroupId = useMemo(() => {
    const map = new Map<string, string>();
    for (const peer of peers) {
      if (peer.editing?.kind === "group") {
        map.set(peer.editing.id, peer.displayName);
      }
    }
    return map;
  }, [peers]);

  if (groups.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-ink-900/20 bg-sand-50 px-4 py-8 text-center">
        <p className="font-display text-xl font-bold text-ink-900">No categories yet</p>
        <p className="mt-2 text-sm text-ink-600">
          Add your first one below, or bring your budget over from YNAB in Settings.
        </p>
      </div>
    );
  }

  function toggleGroup(groupId: string) {
    const next = new Set(collapsedGroupIds);
    if (next.has(groupId)) next.delete(groupId);
    else next.add(groupId);
    onCollapsedGroupIdsChange(next);
  }

  return (
    <div className="space-y-3">
      {groups.map((group, groupIndex) => {
        const collapsed = collapsedGroupIds.has(group.groupId);
        const groupAvailable = group.categories.reduce(
          (sum, row) => sum + row.availableCents,
          0,
        );
        const peerOnGroup = peerEditingByGroupId.get(group.groupId);
        return (
          <section
            key={group.groupId}
            className="card-surface overflow-hidden rounded-2xl"
          >
            <div className="px-4 pb-1 pt-2">
              {peerOnGroup ? (
                <p className="mb-1 text-[11px] font-bold text-moss-600">
                  {peerOnGroup} is editing this group
                </p>
              ) : null}
              {editingGroupId === group.groupId ? (
                <form
                  action={renameCategoryGroupAction}
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={() => setEditingGroupId(null)}
                >
                  <input type="hidden" name="group_id" value={group.groupId} />
                  <label className="min-w-[12rem] flex-1 text-xs font-semibold text-ink-600">
                    Group name
                    <input
                      name="name"
                      required
                      defaultValue={group.groupName}
                      className="mt-1 min-h-11 w-full touch-manipulation rounded-xl border border-ink-900/15 bg-white px-3 py-2 text-sm font-bold text-ink-900 outline-none ring-moss-400 focus:ring-2"
                    />
                  </label>
                  <PendingSubmitButton
                    pendingLabel="Saving…"
                    className="rounded-xl bg-moss-500 px-3 py-2 text-sm font-bold text-sand-50"
                  >
                    Save
                  </PendingSubmitButton>
                  <button
                    type="button"
                    onClick={() => setEditingGroupId(null)}
                    className="min-h-11 touch-manipulation rounded-xl px-3 py-2 text-sm font-semibold text-ink-600"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() => toggleGroup(group.groupId)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl text-left outline-none ring-moss-400 focus-visible:ring-2"
                  >
                    <span
                      aria-hidden
                      className={`text-xs text-ink-500 transition-transform ${collapsed ? "" : "rotate-180"}`}
                    >
                      ▾
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink-600">
                        {group.groupName}
                      </span>
                    </span>
                    {organizing ? null : (
                      <span className="ml-auto shrink-0 text-sm text-ink-500">
                        {formatCents(groupAvailable)}
                      </span>
                    )}
                  </button>

                  {organizing ? (
                    <>
                  <MoveButtons
                    action={reorderCategoryGroupAction}
                    idName="group_id"
                    idValue={group.groupId}
                    canUp={groupIndex > 0}
                    canDown={groupIndex < groups.length - 1}
                  />
                  <button
                    type="button"
                    onClick={() => setEditingGroupId(group.groupId)}
                    className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-bold text-moss-500"
                  >
                    Edit
                  </button>
                  <form action={deleteCategoryGroupAction} className="shrink-0">
                    <input type="hidden" name="group_id" value={group.groupId} />
                    <PendingSubmitButton
                      pendingLabel="…"
                      className="min-h-9 rounded-lg px-2 text-xs font-bold text-coral-500"
                      onClick={(event) => {
                        if (
                          !confirm(
                            `Delete group “${group.groupName}” and all ${group.categories.length} categories in it? Transactions stay, but become uncategorized.`,
                          )
                        ) {
                          event.preventDefault();
                        }
                      }}
                    >
                      Delete
                    </PendingSubmitButton>
                  </form>
                    </>
                  ) : null}
                </div>
              )}
            </div>

            {!collapsed ? (
              <ul className="row-divide border-t border-ink-900/5">
                {group.categories.map((row, categoryIndex) => {
                  const expanded = expandedCategoryId === row.categoryId;
                  const peerOnCategory = peerEditingByCategoryId.get(row.categoryId);
                  return (
                    <li
                      key={row.categoryId}
                      className="px-4 py-2"
                    >
                      {peerOnCategory ? (
                        <p className="mb-1 text-[11px] font-bold text-moss-600">
                          {peerOnCategory} is editing this category
                        </p>
                      ) : null}
                      {editingCategoryId === row.categoryId ? (
                        <form
                          action={renameCategoryAction}
                          className="space-y-2"
                          onSubmit={() => setEditingCategoryId(null)}
                        >
                          <input type="hidden" name="category_id" value={row.categoryId} />
                          <label className="block text-xs font-semibold text-ink-600">
                            Category name
                            <input
                              name="name"
                              required
                              defaultValue={row.categoryName}
                              className="mt-1 min-h-11 w-full touch-manipulation rounded-xl border border-ink-900/15 bg-white px-3 py-2 text-sm outline-none ring-moss-400 focus:ring-2"
                            />
                          </label>
                          <div className="flex gap-2">
                            <PendingSubmitButton
                              pendingLabel="Saving…"
                              className="rounded-xl bg-moss-500 px-3 py-2 text-sm font-bold text-sand-50"
                            >
                              Save name
                            </PendingSubmitButton>
                            <button
                              type="button"
                              onClick={() => setEditingCategoryId(null)}
                              className="min-h-11 touch-manipulation rounded-xl px-3 py-2 text-sm font-semibold text-ink-600"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-expanded={expanded}
                                                        onClick={() =>
                              setExpandedCategoryId(expanded ? null : row.categoryId)
                            }
                            className="flex min-h-11 w-full items-center gap-2 rounded-xl text-left outline-none ring-moss-400 focus-visible:ring-2"
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-base font-semibold text-ink-900">
                                {row.categoryName}
                              </span>
                              <span className="block truncate text-[13px] text-ink-500">
                                {formatCents(row.assignedCents)} assigned
                              </span>
                            </span>
                            <span className="shrink-0 text-right">
                              <span
                                className={`block text-base font-bold ${
                                  row.availableCents < 0 ? "text-coral-600" : "text-ink-900"
                                }`}
                              >
                                {formatCents(row.availableCents)}
                              </span>
                              <span
                                className={`block text-[13px] ${
                                  row.availableCents < 0
                                    ? "font-semibold text-coral-600"
                                    : "text-ink-500"
                                }`}
                              >
                                {row.availableCents < 0 ? "overspent" : "left"}
                              </span>
                            </span>
                          </button>

                          {expanded ? (
                            <>
                              <CategoryAssignControl month={month} row={row} />
                            </>
                          ) : null}
                          {organizing ? (
                              <div className="flex flex-wrap items-center gap-1 pb-1">
                                <MoveButtons
                                  action={reorderCategoryAction}
                                  idName="category_id"
                                  idValue={row.categoryId}
                                  canUp={categoryIndex > 0}
                                  canDown={categoryIndex < group.categories.length - 1}
                                />
                                <button
                                  type="button"
                                  onClick={() => setEditingCategoryId(row.categoryId)}
                                  className="min-h-9 rounded-lg px-2 text-xs font-bold text-moss-500"
                                >
                                  Rename
                                </button>
                                <form action={toggleCategoryOverspendCoverAction}>
                                  <input
                                    type="hidden"
                                    name="category_id"
                                    value={row.categoryId}
                                  />
                                  <PendingSubmitButton
                                    pendingLabel="…"
                                    className={`min-h-9 rounded-lg px-2 text-xs font-bold ${
                                      row.excludeFromOverspendCover
                                        ? "text-ink-700"
                                        : "text-moss-600"
                                    }`}
                                    title={
                                      row.excludeFromOverspendCover
                                        ? "Let “Cover it” take money from this category"
                                        : "Stop “Cover it” from taking money from this category"
                                    }
                                  >
                                    {row.excludeFromOverspendCover ? "Let others borrow" : "Don’t borrow from"}
                                  </PendingSubmitButton>
                                </form>
                                <form action={deleteCategoryAction}>
                                  <input
                                    type="hidden"
                                    name="category_id"
                                    value={row.categoryId}
                                  />
                                  <PendingSubmitButton
                                    pendingLabel="…"
                                    className="min-h-9 rounded-lg px-2 text-xs font-bold text-coral-500"
                                    onClick={(event) => {
                                      if (
                                        !confirm(
                                          `Delete category “${row.categoryName}”? Its transactions become uncategorized.`,
                                        )
                                      ) {
                                        event.preventDefault();
                                      }
                                    }}
                                  >
                                    Delete
                                  </PendingSubmitButton>
                                </form>
                              </div>
                          ) : null}

                          <CategoryGoalButton
                            row={row}
                            showAdd={expanded}
                          />
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

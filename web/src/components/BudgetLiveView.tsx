"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AddCategoryForm } from "@/components/AddCategoryForm";
import { AppShell } from "@/components/AppShell";
import { BudgetCalendarPicker } from "@/components/BudgetCalendarPicker";
import { BudgetManager } from "@/components/BudgetManager";
import { BudgetOverview } from "@/components/BudgetOverview";
import { FlashError } from "@/components/FlashError";
import { formatBudgetMonth, formatCents } from "@/lib/money";
import type { BudgetRow } from "@/lib/types";

type GroupBlock = {
  groupId: string;
  groupName: string;
  categories: BudgetRow[];
};

type BudgetFilter = "overspent" | "underGoal" | "hasActivity" | "zeroAssigned";

const FILTER_OPTIONS: Array<{ id: BudgetFilter; label: string; hint: string }> = [
  {
    id: "overspent",
    label: "Overspent",
    hint: "Available is below zero",
  },
  {
    id: "underGoal",
    label: "Under goal",
    hint: "Has a goal and isn’t fully funded",
  },
  {
    id: "hasActivity",
    label: "Has activity",
    hint: "Spending or income this month",
  },
  {
    id: "zeroAssigned",
    label: "Nothing assigned",
    hint: "Assigned amount is $0",
  },
];

const miniBtnClass =
  "min-h-11 touch-manipulation rounded-lg px-3 text-sm font-semibold text-moss-600 hover:bg-ink-900/5";

function rowMatchesFilters(row: BudgetRow, filters: Set<BudgetFilter>): boolean {
  if (filters.size === 0) return true;
  for (const filter of filters) {
    if (filter === "overspent" && !(row.availableCents < 0)) return false;
    if (
      filter === "underGoal" &&
      !(row.goalCents != null && row.availableCents < row.goalCents)
    ) {
      return false;
    }
    if (filter === "hasActivity" && row.activityCents === 0) return false;
    if (filter === "zeroAssigned" && row.assignedCents !== 0) return false;
  }
  return true;
}

export function BudgetLiveView({
  month,
  liveMonth,
  groups,
  allGroups,
  rows,
  readyToAssignCents,
  error,
  assignedCents,
}: {
  month: string;
  liveMonth: string;
  groups: GroupBlock[];
  allGroups: Array<{ id: string; name: string }>;
  rows: BudgetRow[];
  readyToAssignCents: number;
  error?: string;
  assignedCents: number | null;
}) {
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [filters, setFilters] = useState<Set<BudgetFilter>>(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [filtersPos, setFiltersPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const filtersPanelRef = useRef<HTMLDivElement>(null);
  const filtersPanelId = useId();

  const groupIds = useMemo(
    () => groups.map((group) => group.groupId),
    [groups],
  );

  const filteredGroups = useMemo(() => {
    if (filters.size === 0) return groups;
    return groups
      .map((group) => ({
        ...group,
        categories: group.categories.filter((row) =>
          rowMatchesFilters(row, filters),
        ),
      }))
      .filter((group) => group.categories.length > 0);
  }, [groups, filters]);

  function filtersPositionFromButton(button: HTMLButtonElement | null) {
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const gutter = 8;
    const width = Math.min(256, window.innerWidth - gutter * 2);
    // Align to the button’s right edge, then clamp fully on-screen (mobile).
    const left = Math.min(
      Math.max(gutter, rect.right - width),
      window.innerWidth - width - gutter,
    );
    return {
      top: rect.bottom + 8,
      left,
      width,
    };
  }

  function closeFilters() {
    setFiltersOpen(false);
    setFiltersPos(null);
  }

  function toggleFilters() {
    if (filtersOpen) {
      closeFilters();
      return;
    }
    setFiltersPos(filtersPositionFromButton(filtersButtonRef.current));
    setFiltersOpen(true);
  }

  useEffect(() => {
    if (!filtersOpen) return;
    function place() {
      setFiltersPos(filtersPositionFromButton(filtersButtonRef.current));
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [filtersOpen]);

  useEffect(() => {
    if (!filtersOpen) return;
    function onPointerDown(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (filtersButtonRef.current?.contains(target)) return;
      if (filtersPanelRef.current?.contains(target)) return;
      closeFilters();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeFilters();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen]);

  function toggleFilter(id: BudgetFilter) {
    setFilters((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const isFutureMonth = month > liveMonth;
  const allCollapsed = groupIds.every((id) => collapsedGroupIds.has(id));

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
        groups.length > 0 ? (
          <div className="flex items-center">
            <div className="relative">
              <button
                ref={filtersButtonRef}
                type="button"
                aria-expanded={filtersOpen}
                aria-controls={filtersPanelId}
                onClick={toggleFilters}
                className={`${miniBtnClass} ${
                  filters.size > 0
                    ? "bg-moss-500/10"
                    : ""
                }`}
              >
                Filter{filters.size > 0 ? ` · ${filters.size}` : ""}
              </button>
              {filtersOpen &&
              filtersPos &&
              typeof document !== "undefined"
                ? createPortal(
                    <div
                      ref={filtersPanelRef}
                      id={filtersPanelId}
                      role="dialog"
                      aria-label="Budget filters"
                      style={{
                        top: filtersPos.top,
                        left: filtersPos.left,
                        width: filtersPos.width,
                      }}
                      className="fixed z-[70] max-w-[calc(100vw-1rem)] rounded-2xl border border-ink-900/20 bg-sand-50 p-3 shadow-soft ring-1 ring-ink-900/5 dark:bg-ink-50"
                    >
                      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-500">
                        Show categories that
                      </p>
                      <ul className="mt-2 space-y-1">
                        {FILTER_OPTIONS.map((option) => {
                          const on = filters.has(option.id);
                          return (
                            <li key={option.id}>
                              <button
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggleFilter(option.id)}
                                className={`flex w-full touch-manipulation flex-col rounded-xl px-3 py-2 text-left transition ${
                                  on
                                    ? "bg-moss-500 text-sand-50"
                                    : "hover:bg-ink-900/5"
                                }`}
                              >
                                <span className="text-xs font-bold">
                                  {option.label}
                                </span>
                                <span
                                  className={`text-[11px] ${
                                    on ? "opacity-80" : "text-ink-500"
                                  }`}
                                >
                                  {option.hint}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      <div className="mt-2 flex gap-2 border-t border-ink-900/10 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCollapsedGroupIds(
                              allCollapsed ? new Set() : new Set(groupIds),
                            );
                            closeFilters();
                          }}
                          className="min-h-11 flex-1 touch-manipulation rounded-lg px-2 text-xs font-semibold text-ink-700 hover:bg-ink-900/5"
                        >
                          {allCollapsed ? "Open all groups" : "Close all groups"}
                        </button>
                        {filters.size > 0 ? (
                          <button
                            type="button"
                            onClick={() => setFilters(new Set())}
                            className="min-h-11 flex-1 touch-manipulation rounded-lg px-2 text-xs font-semibold text-ink-700 hover:bg-ink-900/5"
                          >
                            Clear filters
                          </button>
                        ) : null}
                      </div>
                    </div>,
                    document.body,
                  )
                : null}
            </div>
            <button
              type="button"
              aria-pressed={organizing}
              onClick={() => setOrganizing((value) => !value)}
              className={miniBtnClass}
            >
              {organizing ? "Done" : "Edit"}
            </button>
          </div>
        ) : null
      }
    >
      <FlashError message={error} />
      {assignedCents != null && Number.isFinite(assignedCents) ? (
        <FlashError
          tone="success"
          message={`Auto-assigned ${formatCents(assignedCents)} across categories.`}
        />
      ) : null}
      {isFutureMonth ? (
        <p className="mb-3 text-sm text-ink-600">
          You’re planning ahead. Money you assign here comes out of{" "}
          {formatBudgetMonth(liveMonth)}.
        </p>
      ) : null}
      <BudgetOverview
        month={month}
        liveMonth={liveMonth}
        rows={rows}
        readyToAssignCents={readyToAssignCents}
      />

      <section className="animate-rise-delay mt-4">
        {filters.size > 0 && filteredGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-ink-900/20 bg-sand-50 px-4 py-8 text-center">
            <p className="font-display text-lg font-bold text-ink-900">
              No categories match
            </p>
            <p className="mt-2 text-sm text-ink-600">
              Clear or change filters to see more of your budget.
            </p>
            <button
              type="button"
              onClick={() => setFilters(new Set())}
              className="mt-4 min-h-11 rounded-xl bg-ink-900 px-4 py-2 text-sm font-bold text-sand-50"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <BudgetManager
            month={month}
            organizing={organizing}
            groups={filteredGroups}
            collapsedGroupIds={collapsedGroupIds}
            onCollapsedGroupIdsChange={setCollapsedGroupIds}
          />
        )}
      </section>

      {organizing || allGroups.length === 0 ? (
        <section className="card-surface mt-4 rounded-2xl px-4 pb-4 pt-3">
          <h2 className="text-base font-bold text-ink-900">Add a category</h2>
          <AddCategoryForm groups={allGroups} />
        </section>
      ) : null}
    </AppShell>
  );
}

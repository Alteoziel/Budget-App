"use client";

import { useMemo, useState } from "react";
import { CollapsibleInsight } from "@/components/insights/CollapsibleInsight";
import { InsightsCharts } from "@/components/insights/InsightsCharts";
import { MonthSpendingBreakdown } from "@/components/insights/MonthSpendingBreakdown";
import type { InsightsDataset } from "@/lib/insights/dataset";
import { deriveInsights } from "@/lib/insights/derive";

const MONTH_OPTIONS = [6, 12, 18, 24];

export function InsightsExplorer({ dataset }: { dataset: InsightsDataset }) {
  const [monthsBack, setMonthsBack] = useState(12);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);

  const { points } = useMemo(
    () => deriveInsights(dataset, { monthsBack, accountIds, categoryIds }),
    [dataset, monthsBack, accountIds, categoryIds],
  );

  function toggle(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  const filtersActive =
    monthsBack !== 12 || accountIds.length > 0 || categoryIds.length > 0;

  return (
    <>
      <CollapsibleInsight
        title="By month"
        description="Where the money went"
        defaultOpen
      >
        <MonthSpendingBreakdown dataset={dataset} />
      </CollapsibleInsight>

      <CollapsibleInsight
        title="Over time"
        description="Spending, income and balance"
      >
        <div className="space-y-3">
          {filtersActive ? (
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setMonthsBack(12);
                  setAccountIds([]);
                  setCategoryIds([]);
                }}
                className="min-h-9 rounded-xl border border-ink-900/15 bg-sand-50 px-3 py-1.5 text-xs font-bold text-ink-700"
              >
                Reset
              </button>
            </div>
          ) : null}

          <FilterGroup
            label="Time range"
            hint="How far back charts look"
          >
            {MONTH_OPTIONS.map((n) => {
              const on = monthsBack === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMonthsBack(n)}
                  aria-pressed={on}
                  className={chipClass(on)}
                >
                  {n} mo
                </button>
              );
            })}
          </FilterGroup>

          {dataset.accounts.length ? (
            <FilterGroup
              label="Accounts"
              hint={
                accountIds.length
                  ? `${accountIds.length} selected`
                  : "All accounts"
              }
            >
              {dataset.accounts.map((account) => {
                const on = accountIds.includes(account.id);
                return (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() =>
                      setAccountIds((prev) => toggle(prev, account.id))
                    }
                    aria-pressed={on}
                    className={chipClass(on)}
                  >
                    {account.name}
                  </button>
                );
              })}
            </FilterGroup>
          ) : null}

          {dataset.categories.length ? (
            <FilterGroup
              label="Categories"
              hint={
                categoryIds.length
                  ? `${categoryIds.length} selected`
                  : "All categories"
              }
              scrollable
            >
              {dataset.categories.map((category) => {
                const on = categoryIds.includes(category.id);
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() =>
                      setCategoryIds((prev) => toggle(prev, category.id))
                    }
                    aria-pressed={on}
                    className={chipClass(on)}
                  >
                    {category.name}
                  </button>
                );
              })}
            </FilterGroup>
          ) : null}
        </div>

        <InsightsCharts points={points} />
      </CollapsibleInsight>
    </>
  );
}


function chipClass(on: boolean): string {
  return `min-h-11 touch-manipulation rounded-lg px-3 text-sm font-semibold ${
    on
      ? "bg-moss-500 text-sand-50"
      : "border border-ink-900/10 bg-sand-50 text-ink-700"
  }`;
}

function FilterGroup({
  label,
  hint,
  scrollable = false,
  children,
}: {
  label: string;
  hint?: string;
  scrollable?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="py-1">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-700">
          {label}
        </h3>
        {hint ? (
          <p className="text-[11px] font-semibold text-ink-500">{hint}</p>
        ) : null}
      </div>
      <div
        className={`flex flex-wrap gap-2 ${
          scrollable ? "max-h-28 overflow-y-auto pr-0.5" : ""
        }`}
      >
        {children}
      </div>
    </section>
  );
}

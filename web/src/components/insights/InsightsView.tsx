"use client";

import { useMemo, useState } from "react";
import { Sheet } from "@/components/Sheet";
import {
  ChangesCard,
  CushionCard,
  PaceLine,
  PaymentRow,
  RegularCard,
  wholeDollars,
} from "@/components/insights/HabitCards";
import { MonthChart } from "@/components/insights/MonthChart";
import { useMonthSwipe } from "@/components/insights/useMonthSwipe";
import { LEFT_OUT_REASONS } from "@/lib/insights/clean";
import {
  categoryChanges,
  cushion as findCushion,
  dueSoon,
  monthlyCost,
  placeTotals,
  placeTransactions,
  regularPayments,
  spendingPace,
  type RegularPayment,
} from "@/lib/insights/habits";
import {
  categoryTotals,
  categoryTransactions,
  leftOutTransactions,
  monthTotals,
  usualSpending,
  type InsightsDataset,
  type InsightsTxn,
} from "@/lib/insights/month";
import { formatBudgetDate, formatBudgetMonth, formatCents } from "@/lib/money";

const SHORT_LIST = 8;

type Details = { title: string; subtitle?: string; note?: string; txns: InsightsTxn[]; signed?: boolean };

export function InsightsView({ dataset }: { dataset: InsightsDataset }) {
  const last = dataset.months.length - 1;
  const [index, setIndex] = useState(last);
  const [showAll, setShowAll] = useState(false);
  const [groupBy, setGroupBy] = useState<"category" | "place">("category");
  const [allRegular, setAllRegular] = useState(false);
  const [details, setDetails] = useState<Details | null>(null);

  const totals = useMemo(() => monthTotals(dataset), [dataset]);
  const categories = useMemo(() => categoryTotals(dataset, index), [dataset, index]);
  const income = useMemo(() => categoryTotals(dataset, index, "income"), [dataset, index]);
  const leftOut = useMemo(() => leftOutTransactions(dataset, index), [dataset, index]);
  const usual = useMemo(() => usualSpending(dataset, index), [dataset, index]);

  const changes = useMemo(() => categoryChanges(dataset, index), [dataset, index]);
  const places = useMemo(
    () => (groupBy === "place" ? placeTotals(dataset, index) : []),
    [dataset, index, groupBy],
  );
  // These look ahead from today, so they only go with the current month.
  const regular = useMemo(() => regularPayments(dataset), [dataset]);
  const pace = useMemo(() => spendingPace(dataset, regular), [dataset, regular]);
  const cushion = useMemo(() => findCushion(dataset), [dataset]);

  function step(to: number) {
    setIndex(to);
    setShowAll(false);
  }

  const [swipeRef, swipeHandlers] = useMonthSwipe({
    canGoBack: index > 0,
    canGoForward: index < last,
    onSwipe: (direction) => step(index + direction),
  });

  if (dataset.rows.length === 0) {
    return (
      <p className="card-surface rounded-2xl px-4 py-8 text-center text-sm text-ink-600">
        Your spending will show up here once you have some transactions.
      </p>
    );
  }

  const month = dataset.months[index]!;
  const { spentCents, incomeCents } = totals[index]!;
  const kept = incomeCents - spentCents;
  const partial = dataset.partialFrom?.slice(0, 7) === month ? dataset.partialFrom : null;
  const versusUsual = usual == null ? null : spentCents - usual;

  // One list, whether it is grouped by category or by where the money went.
  const spots =
    groupBy === "place"
      ? places.map((place) => ({
          ...place,
          open: () => setDetails({ title: place.name, txns: placeTransactions(dataset, index, place.key) }),
        }))
      : categories.map((row) => ({ ...row, key: String(row.category), open: () => open(row.category, row.name) }));

  function open(category: number, title: string, kind: "spent" | "income" = "spent") {
    setDetails({ title, txns: categoryTransactions(dataset, index, category, kind) });
  }

  function openRegular(item: RegularPayment) {
    setAllRegular(false);
    setDetails({
      title: item.name,
      subtitle: `Every ${item.every}`,
      txns: item.txns,
    });
  }

  const arrow =
    "flex size-11 items-center justify-center rounded-lg text-2xl leading-none text-moss-600 disabled:opacity-25";

  return (
    // The clipping keeps a month that is mid-swipe from widening the page.
    <div className="-mx-4 touch-pan-y overflow-x-clip px-4" {...swipeHandlers}>
      <div ref={swipeRef} className="space-y-4">
        <section className="card-surface rounded-2xl px-4 pb-4 pt-2">
          <div className="-mx-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Month before"
              disabled={index === 0}
              onClick={() => step(index - 1)}
              className={arrow}
            >
              ‹
            </button>
            <h2 aria-live="polite" className="text-base font-semibold text-ink-900">
              {formatBudgetMonth(month)}
            </h2>
            <button
              type="button"
              aria-label="Month after"
              disabled={index === last}
              onClick={() => step(index + 1)}
              className={arrow}
            >
              ›
            </button>
          </div>

          <p className="mt-2 text-sm text-ink-600">{index === last ? "Spent so far" : "Spent"}</p>
          <p className="text-3xl font-bold text-ink-900">{formatCents(spentCents)}</p>
          {index === last && pace ? (
            <PaceLine pace={pace} />
          ) : versusUsual != null && index !== last && !partial ? (
            <p className="mt-0.5 text-sm text-ink-600">
              {Math.abs(versusUsual) < usual! * 0.03
                ? "About the same as your usual month"
                : `${wholeDollars(Math.abs(versusUsual))} ${versusUsual > 0 ? "more" : "less"} than your usual month`}
            </p>
          ) : usual != null && !partial ? (
            <p className="mt-0.5 text-sm text-ink-600">Your usual month is {wholeDollars(usual)}</p>
          ) : null}
          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-ink-900/10 pt-3 text-sm">
            <div>
              <dt className="text-ink-600">Came in</dt>
              <dd className="text-base font-semibold text-ink-900">{formatCents(incomeCents)}</dd>
            </div>
            <div>
              <dt className="text-ink-600">{kept < 0 ? "Spent beyond income" : "Left over"}</dt>
              <dd className={`text-base font-semibold ${kept < 0 ? "text-coral-600" : "text-ink-900"}`}>
                {formatCents(Math.abs(kept))}
              </dd>
            </div>
          </dl>
          {partial ? (
            <p className="mt-3 rounded-lg bg-ink-900/5 px-3 py-2 text-sm text-ink-700">
              Your history starts on {formatBudgetDate(partial)}, so this month is incomplete.
            </p>
          ) : null}
        </section>

        {totals.length > 1 ? <MonthChart totals={totals} selected={index} onSelect={step} /> : null}

        <ChangesCard
          changes={changes}
          soFar={index === last}
          onOpen={(change) => open(change.category, change.name)}
        />

        {index === last ? (
          <RegularCard
            payments={regular}
            soon={dueSoon(dataset, regular)}
            monthlyCents={monthlyCost(regular)}
            today={dataset.today}
            onOpen={openRegular}
            onOpenAll={() => setAllRegular(true)}
          />
        ) : null}

        <section className="card-surface rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink-900">Where it went</h2>
            {categories.length > 0 ? (
              <div role="group" aria-label="Group by" className="flex rounded-lg bg-ink-900/5 p-0.5 text-[13px]">
                {(["category", "place"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={groupBy === kind}
                    onClick={() => {
                      setGroupBy(kind);
                      setShowAll(false);
                    }}
                    className={`min-h-10 rounded-md px-3 font-semibold ${
                      groupBy === kind ? "bg-white text-ink-900 shadow-sm" : "text-ink-600"
                    }`}
                  >
                    {kind === "category" ? "Category" : "Place"}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {categories.length === 0 ? (
            <p className="py-4 text-sm text-ink-600">Nothing spent this month.</p>
          ) : (
            <ul className="mt-1">
              {(showAll ? spots : spots.slice(0, SHORT_LIST)).map((row) => (
                <li key={row.key}>
                  <button
                    type="button"
                    onClick={row.open}
                    className="block min-h-11 w-full py-2 text-left"
                  >
                    <span className="flex justify-between gap-3 text-sm">
                      <span className="truncate font-semibold text-ink-900">{row.name}</span>
                      <span className="shrink-0 text-ink-900">
                        {row.cents < 0 ? `${formatCents(-row.cents)} back` : formatCents(row.cents)}
                      </span>
                    </span>
                    <span className="mt-1.5 block h-1.5 rounded-full bg-ink-900/5">
                      <span
                        className="block h-full rounded-full bg-coral-500"
                        style={{ width: `${row.share * 100}%` }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {spots.length > SHORT_LIST && !showAll ? (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="min-h-11 text-sm font-semibold text-moss-600"
            >
              Show all {spots.length}
            </button>
          ) : null}
        </section>

        {income.length > 0 ? (
          <section className="card-surface rounded-2xl px-4 py-3">
            <h2 className="text-base font-semibold text-ink-900">What came in</h2>
            <ul className="mt-1">
              {income.map((row) => (
                <li key={row.category}>
                  <button
                    type="button"
                    onClick={() => open(row.category, row.category < 0 ? "Income" : row.name, "income")}
                    className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm"
                  >
                    <span className="truncate font-semibold text-ink-900">
                      {row.category < 0 ? "Income" : row.name}
                    </span>
                    <span className="shrink-0 text-ink-900">{formatCents(row.cents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {index === last && cushion ? <CushionCard cushion={cushion} /> : null}

        {leftOut.length > 0 ? (
          <button
            type="button"
            onClick={() =>
              setDetails({
                title: "Not counted",
                note: "These aren’t spending or income. Paying a card isn’t counted because its purchases already are. If a transfer was really spending, give it a category in Transactions.",
                txns: leftOut,
                signed: true,
              })
            }
            className="min-h-11 px-1 text-left text-sm font-semibold text-moss-600"
          >
            {leftOut.length} {leftOut.length === 1 ? "item" : "items"} not counted
          </button>
        ) : null}
      </div>

      {allRegular ? (
        <Sheet
          title="Regular payments"
          subtitle={`About ${wholeDollars(monthlyCost(regular))} a month`}
          onClose={() => setAllRegular(false)}
        >
          <p className="pb-1 text-sm text-ink-600">
            Found from payments that repeat, so a new one takes a few months to show up. One that stops drops off by itself.
          </p>
          <ul className="row-divide">
            {regular.map((item) => (
              <PaymentRow key={item.key} item={item} today={dataset.today} onOpen={openRegular} />
            ))}
          </ul>
        </Sheet>
      ) : null}
      {details ? (
        <Sheet title={details.title} subtitle={details.subtitle ?? formatBudgetMonth(month)} onClose={() => setDetails(null)}>
          {details.note ? <p className="pb-2 text-sm text-ink-600">{details.note}</p> : null}
          <ul className="row-divide">
            {details.txns.map((txn, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink-900">{txn.payee}</span>
                  <span className="block text-[13px] text-ink-600">
                    {txn.reason ? LEFT_OUT_REASONS[txn.reason] : txn.accountName} · {formatBudgetDate(txn.occurredOn)}
                  </span>
                </span>
                <span className="shrink-0 text-ink-900">
                  {txn.amountCents > 0 ? "+" : details.signed ? "−" : ""}
                  {formatCents(Math.abs(txn.amountCents))}
                </span>
              </li>
            ))}
          </ul>
        </Sheet>
      ) : null}
    </div>
  );
}

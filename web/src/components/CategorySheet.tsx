"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition } from "react";
import {
  useAnnounceEditing,
  useBeginLocalBudgetMutation,
  useNotifyBudgetChange,
} from "@/components/BudgetRealtimeProvider";
import { Sheet } from "@/components/Sheet";
import { AppLink, useActions } from "@/components/ActionsProvider";
import { assignRule, type AssignRule, type AssignRuleKind } from "@/lib/auto-assign";
import { frequencyPeriodLabel, requiredContributionCents } from "@/lib/goal-funding";
import { currentIsoDate, dollarsToCents, formatBudgetDate, formatCents } from "@/lib/money";
import type { BudgetRow, GoalFrequency } from "@/lib/types";

const field =
  "min-h-11 w-full rounded-lg border border-ink-900/15 bg-white px-3 text-base text-ink-900 outline-none ring-moss-400 focus:ring-2";
const primary = "min-h-11 rounded-lg bg-moss-500 px-4 text-sm font-semibold text-sand-50 disabled:opacity-60";
const secondary =
  "min-h-11 rounded-lg border border-ink-900/15 bg-white px-4 text-sm font-semibold text-ink-800 disabled:opacity-60";
const dollars = (cents: number) => (cents / 100).toFixed(2);

type Result = { ok: boolean; error?: string };

/** Everything about one category, in the order people need it. */
export function CategorySheet({
  row,
  month,
  canEdit,
  readyToAssignCents,
  onClose,
}: {
  row: BudgetRow;
  month: string;
  canEdit: boolean;
  readyToAssignCents: number;
  onClose: () => void;
}) {
  const { changeAssignedAction, setCategoryProtectedAction } = useActions();
  const [editing, setEditing] = useState<"goal" | "rule" | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // The tick shows at once and falls back if the save fails.
  const [isProtected, showProtected] = useOptimistic(row.excludeFromOverspendCover);
  const amountRef = useRef<HTMLInputElement>(null);
  const notifyChange = useNotifyBudgetChange();
  const beginLocalMutation = useBeginLocalBudgetMutation();
  useAnnounceEditing({
    kind: "category",
    id: row.categoryId,
    label: `category · ${row.categoryName}`,
  });

  function run(name: string, action: () => Promise<Result>, done: () => void) {
    if (busy) return;
    setError(null);
    setBusy(name);
    startTransition(async () => {
      // Ignore live updates until this save has painted its own result.
      const end = beginLocalMutation();
      try {
        const result = await action();
        if (result.ok) {
          notifyChange();
          done();
        } else {
          setError(result.error ?? "That didn’t save. Try again.");
        }
      } catch (error) {
        unstable_rethrow(error);
        setError("That didn’t save. Check your connection and try again.");
      } finally {
        end();
        setBusy(null);
      }
    });
  }

  function change(direction: "add" | "take") {
    run(
      direction,
      () => changeAssignedAction({ categoryId: row.categoryId, month, amount, direction }),
      onClose,
    );
  }

  const plan =
    row.goalCents != null && row.goalDueOn
      ? requiredContributionCents({
          goalCents: row.goalCents,
          availableCents: row.availableCents,
          frequency: row.goalFrequency,
          goalDueOn: row.goalDueOn,
          asOfIso: currentIsoDate(),
        })
      : null;
  const goalGap = row.goalCents == null ? 0 : Math.max(0, row.goalCents - row.availableCents);
  const suggestion =
    row.availableCents < 0
      ? { cents: -row.availableCents, label: "to stop overspending" }
      : goalGap > 0
        ? plan && row.goalFrequency !== "once"
          ? {
              cents: plan.perPeriodCents,
              label: `this ${frequencyPeriodLabel(row.goalFrequency)} for your goal`,
            }
          : { cents: goalGap, label: "to reach your goal" }
        : null;

  return (
    <Sheet
      title={row.categoryName}
      onClose={onClose}
      subtitle={
        <>
          <span
            className={row.availableCents < 0 ? "font-semibold text-coral-600" : "font-semibold text-ink-900"}
          >
            {formatCents(Math.abs(row.availableCents))} {row.availableCents < 0 ? "overspent" : "left"}
          </span>
          {" · "}
          {formatCents(row.assignedCents)} assigned
        </>
      }
    >
      {canEdit ? (
        <form
          className="pt-1"
          onSubmit={(event) => {
            event.preventDefault();
            change("add");
          }}
        >
          <label className="block text-sm text-ink-600" htmlFor="category-amount">
            Amount
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="category-amount"
              ref={amountRef}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={`${field} min-w-0 flex-1`}
            />
            <button type="submit" disabled={busy != null} className={primary}>
              {busy === "add" ? "Adding…" : "Add"}
            </button>
            <button
              type="button"
              disabled={busy != null}
              onClick={() => change("take")}
              className={secondary}
            >
              {busy === "take" ? "Taking…" : "Take out"}
            </button>
          </div>
          <p className="mt-1 text-[13px] text-ink-600">
            {formatCents(readyToAssignCents)} ready to assign
            {suggestion && suggestion.cents > 0 ? (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={() => {
                    setAmount(dollars(suggestion.cents));
                    amountRef.current?.focus();
                  }}
                  className="min-h-9 font-semibold text-moss-600"
                >
                  Use {formatCents(suggestion.cents)} {suggestion.label}
                </button>
              </>
            ) : null}
          </p>
        </form>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-lg bg-coral-500/15 px-3 py-2 text-sm font-semibold text-coral-600"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-2 divide-y divide-ink-900/10 border-t border-ink-900/10">
        {canEdit ? (
          <>
            <Setting
              label="Goal"
              value={
                row.goalCents == null
                  ? "None"
                  : `${formatCents(row.goalCents)}${row.goalDueOn ? ` by ${formatBudgetDate(row.goalDueOn)}` : ""}`
              }
              open={editing === "goal"}
              onToggle={() => setEditing(editing === "goal" ? null : "goal")}
            >
              <GoalForm row={row} busy={busy} run={run} done={() => setEditing(null)} />
            </Setting>
            <Setting
              label="Assign for me"
              value={describeRule(assignRule(row))}
              open={editing === "rule"}
              onToggle={() => setEditing(editing === "rule" ? null : "rule")}
            >
              <RuleForm row={row} busy={busy} run={run} done={() => setEditing(null)} />
            </Setting>
            <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2 text-sm">
              <span>
                <span className="block font-semibold text-ink-900">Protect this money</span>
                <span className="block text-[13px] text-ink-600">“Cover it” won’t take from here</span>
              </span>
              <input
                type="checkbox"
                checked={isProtected}
                onChange={(event) => {
                  const next = event.target.checked;
                  run(
                    "protect",
                    () => {
                      showProtected(next);
                      return setCategoryProtectedAction(row.categoryId, next);
                    },
                    () => {},
                  );
                }}
                className="size-5 shrink-0 accent-moss-500"
              />
            </label>
          </>
        ) : null}
        <AppLink
          href={`/transactions?category=${encodeURIComponent(row.categoryId)}`}
          prefetch={false}
          className="flex min-h-12 items-center justify-between gap-3 text-sm font-semibold text-ink-900"
        >
          See transactions
          <span className="font-normal text-ink-600">
            {row.activityCents === 0
              ? "None this month"
              : `${formatCents(Math.abs(row.activityCents))} ${row.activityCents < 0 ? "spent" : "came back"}`}{" "}
            ›
          </span>
        </AppLink>
      </div>
    </Sheet>
  );
}

function describeRule(rule: AssignRule): string {
  if (rule.kind === "fixed") return `${formatCents(rule.cents)} each time`;
  if (rule.kind === "share") return `${rule.percent}% each time`;
  if (rule.kind === "goal") return `Fills the goal, #${rule.order}`;
  return "Nothing";
}

function Setting({
  label,
  value,
  open,
  onToggle,
  children,
}: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm"
      >
        <span className="font-semibold text-ink-900">{label}</span>
        <span className="truncate text-ink-600">
          {value} <span className="ml-1 font-semibold text-moss-600">{open ? "Cancel" : "Change"}</span>
        </span>
      </button>
      {open ? <div className="space-y-3 pb-4">{children}</div> : null}
    </div>
  );
}

type FormProps = {
  row: BudgetRow;
  busy: string | null;
  run: (name: string, action: () => Promise<Result>, done: () => void) => void;
  done: () => void;
};

function GoalForm({ row, busy, run, done }: FormProps) {
  const { setCategoryGoalAction, clearCategoryGoalAction } = useActions();
  const today = currentIsoDate();
  const [amount, setAmount] = useState(row.goalCents == null ? "" : dollars(row.goalCents));
  const [dueOn, setDueOn] = useState(row.goalDueOn ?? "");
  const [frequency, setFrequency] = useState<GoalFrequency>(row.goalFrequency);
  const [note, setNote] = useState(row.goalNote);
  const cents = dollarsToCents(amount || "x");
  const plan =
    dueOn && cents != null
      ? requiredContributionCents({
          goalCents: cents,
          availableCents: row.availableCents,
          frequency,
          goalDueOn: dueOn,
          asOfIso: today,
        })
      : null;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          "goal",
          () =>
            setCategoryGoalAction({
              categoryId: row.categoryId,
              amount,
              goalName: row.goalName,
              frequency,
              note,
              dueOnEnabled: dueOn !== "",
              dueOn,
            }),
          done,
        );
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 text-[13px] text-ink-600">
          Have this much
          <input
            required
            inputMode="decimal"
            placeholder="250.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className={`mt-1 ${field}`}
          />
        </label>
        <label className="min-w-0 text-[13px] text-ink-600">
          By (optional)
          <input
            type="date"
            min={today}
            value={dueOn}
            onChange={(event) => setDueOn(event.target.value)}
            className={`mt-1 ${field}`}
          />
        </label>
      </div>
      {dueOn ? (
        <label className="block text-[13px] text-ink-600">
          Save for it
          <select
            value={frequency}
            onChange={(event) => setFrequency(event.target.value as GoalFrequency)}
            className={`mt-1 ${field}`}
          >
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
            <option value="quarterly">Every quarter</option>
            <option value="yearly">Every year</option>
            <option value="once">All at once</option>
          </select>
        </label>
      ) : null}
      {plan ? (
        <p className="text-sm font-semibold text-ink-900">
          {plan.remainingCents === 0
            ? "You already have enough."
            : frequency === "once"
              ? `You need ${formatCents(plan.perPeriodCents)} more.`
              : `That’s ${formatCents(plan.perPeriodCents)} a ${frequencyPeriodLabel(frequency)}.`}
        </p>
      ) : null}
      <label className="block text-[13px] text-ink-600">
        Note (optional)
        <input
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          className={`mt-1 ${field}`}
        />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy != null} className={`${primary} flex-1`}>
          {busy === "goal" ? "Saving…" : "Save goal"}
        </button>
        {row.goalCents != null ? (
          <button
            type="button"
            disabled={busy != null}
            onClick={() => run("clear", () => clearCategoryGoalAction(row.categoryId), done)}
            className="min-h-11 rounded-lg px-3 text-sm font-semibold text-coral-600"
          >
            {busy === "clear" ? "Removing…" : "Remove"}
          </button>
        ) : null}
      </div>
    </form>
  );
}

function RuleForm({ row, busy, run, done }: FormProps) {
  const { saveAssignRuleAction } = useActions();
  const current = assignRule(row);
  const [kind, setKind] = useState<AssignRuleKind>(current.kind);
  const [value, setValue] = useState(
    current.kind === "fixed"
      ? dollars(current.cents)
      : current.kind === "share"
        ? String(current.percent)
        : current.kind === "goal"
          ? String(current.order)
          : "",
  );
  const labels: Record<Exclude<AssignRuleKind, "none">, string> = {
    fixed: "Amount ($)",
    share: "Share of the money ready to assign (%)",
    goal: "Order (1 is filled first)",
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        run("rule", () => saveAssignRuleAction({ categoryId: row.categoryId, kind, value }), done);
      }}
    >
      <label className="block text-[13px] text-ink-600">
        Each time you tap “Assign for me”, give this category
        <select
          value={kind}
          onChange={(event) => {
            const next = event.target.value as AssignRuleKind;
            setKind(next);
            setValue(next === "goal" ? "1" : "");
          }}
          className={`mt-1 ${field}`}
        >
          <option value="none">Nothing</option>
          <option value="fixed">The same amount</option>
          <option value="share">A share of the money</option>
          {row.goalCents != null || kind === "goal" ? (
            <option value="goal">Enough to fill its goal</option>
          ) : null}
        </select>
      </label>
      {kind !== "none" ? (
        <label className="block text-[13px] text-ink-600">
          {labels[kind]}
          <input
            required
            inputMode={kind === "goal" ? "numeric" : "decimal"}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className={`mt-1 ${field}`}
          />
        </label>
      ) : null}
      <button type="submit" disabled={busy != null} className={`${primary} w-full`}>
        {busy === "rule" ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

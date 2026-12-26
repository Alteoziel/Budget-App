"use client";

import { useMemo } from "react";
import { AppLink } from "@/components/ActionsProvider";
import { AppShell } from "@/components/AppShell";
import { BudgetCalendarPicker } from "@/components/BudgetCalendarPicker";
import { BudgetLiveView } from "@/components/BudgetLiveView";
import { BudgetSnapshotPanel } from "@/components/BudgetSnapshotPanel";
import { InsightsView } from "@/components/insights/InsightsView";
import { ProfileSettings } from "@/components/ProfileSettings";
import { AccountRegisterView } from "@/components/screens/AccountRegisterView";
import { AccountsView } from "@/components/screens/AccountsView";
import { BankSettingsView } from "@/components/screens/BankSettingsView";
import { BudgetSettingsView } from "@/components/screens/BudgetSettingsView";
import { ChangesView } from "@/components/screens/ChangesView";
import { PeopleSettingsView } from "@/components/screens/PeopleSettingsView";
import { SettingsHomeView, type BankRow } from "@/components/screens/SettingsHomeView";
import { TransactionsView } from "@/components/screens/TransactionsView";
import { Panel, SettingsScreen } from "@/components/SettingsUi";
import { groupBudgetRows } from "@/lib/budget-rows";
import { DEMO_USER_ID, budgetRowsFor, type DemoState } from "@/lib/demo/data";
import { demoSnapshot } from "@/lib/demo/snapshot";
import { buildInsightsDataset } from "@/lib/insights/build";
import {
  currentBudgetMonth,
  currentIsoDate,
  formatBudgetDate,
  formatBudgetMonth,
  isBudgetMonth,
  isValidIsoDate,
  maxAssignableBudgetMonth,
} from "@/lib/money";
import { transactionsLimit } from "@/lib/transactions-limit";

type Props = {
  state: DemoState;
  /** The page, without “/demo”. */
  path: string;
  search: URLSearchParams;
  /** Changes after each successful save, so open forms close. */
  saved: string;
};

export function DemoScreen(props: Props) {
  const { state, path, search, saved } = props;
  const [page, detail] = path.split("/").filter(Boolean);
  const today = currentIsoDate();

  const newestFirst = useMemo(
    () =>
      [...state.transactions].sort(
        (a, b) => b.occurred_on.localeCompare(a.occurred_on) || b.created_at.localeCompare(a.created_at),
      ),
    [state.transactions],
  );
  const accountOptions = state.accounts.map(({ id, name }) => ({ id, name }));
  const groupNames = new Map(state.groups.map((group) => [group.id, group.name]));
  const categoryOptions = [...state.categories]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name, group_id }) => ({ id, name, groupName: groupNames.get(group_id) ?? "Ungrouped" }));
  const balance = (id: string) =>
    state.transactions.reduce((sum, txn) => (txn.account_id === id ? sum + txn.amount_cents : sum), 0);

  if (page === "insights") return <DemoInsights state={state} />;
  if (page === "accounts") {
    if (!detail) {
      return (
        <AccountsView accounts={state.accounts.map((account) => ({ ...account, balanceCents: balance(account.id) }))} />
      );
    }
    const account = state.accounts.find((item) => item.id === detail);
    if (!account) {
      return (
        <AppShell title="Account not found">
          <AppLink href="/accounts" className="text-sm font-semibold text-moss-600">
            See all accounts
          </AppLink>
        </AppShell>
      );
    }
    return (
      <AccountRegisterView
        key={account.id}
        account={account}
        transactions={newestFirst.filter((txn) => txn.account_id === account.id).slice(0, 500)}
        balanceCents={balance(account.id)}
        categories={categoryOptions}
        accounts={accountOptions}
        matchSuggestions={[]}
        today={today}
        menuKey={saved}
      />
    );
  }
  if (page === "transactions") {
    const limit = transactionsLimit(search.get("limit"));
    return (
      <TransactionsView
        transactions={newestFirst.slice(0, limit)}
        categories={categoryOptions}
        accounts={accountOptions}
        hasMore={newestFirst.length > limit && limit < 500}
        limit={limit}
        category={search.get("category")}
        today={today}
        addKey={saved}
      />
    );
  }
  if (page === "settings") return <DemoSettings state={state} detail={detail} />;
  return <DemoBudget state={state} as={search.get("as")} />;
}

function DemoInsights({ state }: { state: DemoState }) {
  const dataset = useMemo(
    () =>
      buildInsightsDataset(
        state.transactions.map((txn) => ({ ...txn, external_id: txn.external_id ?? null, import_batch_id: null })),
        [...state.accounts].sort((a, b) => a.name.localeCompare(b.name)),
        [...state.categories].sort((a, b) => a.name.localeCompare(b.name)),
        currentBudgetMonth(),
      ),
    [state.transactions, state.accounts, state.categories],
  );
  return (
    <AppShell title="Insights">
      <InsightsView dataset={dataset} />
    </AppShell>
  );
}

function DemoBudget({ state, as }: { state: DemoState; as: string | null }) {
  const live = currentBudgetMonth();
  const last = maxAssignableBudgetMonth(live);
  const isDay = as != null && isValidIsoDate(as) && as <= currentIsoDate();
  if (as && (isDay || (isBudgetMonth(as) && as < live))) {
    return (
      <AppShell
        title="Budget"
        subtitle={
          <BudgetCalendarPicker
            selectedAs={as}
            currentMonth={live}
            buttonLabel={isDay ? formatBudgetDate(as) : formatBudgetMonth(as)}
          />
        }
      >
        <BudgetSnapshotPanel snapshot={demoSnapshot(state, as, live)} />
      </AppShell>
    );
  }
  const month = as && isBudgetMonth(as) && (last == null || as <= last) ? as : live;
  const { rows, groups, readyToAssignCents } = budgetRowsFor(state, month, live);
  return (
    <BudgetLiveView
      key={month}
      month={month}
      canEdit
      liveMonth={live}
      groups={groupBudgetRows(rows, groups)}
      allGroups={groups}
      rows={rows}
      readyToAssignCents={readyToAssignCents}
    />
  );
}

function DemoSettings({ state, detail }: { state: DemoState; detail?: string }) {
  const banks: BankRow[] = state.bank.connected
    ? [{ id: "demo-bank", institution_name: "Canyon Credit Union", last_synced_at: state.bank.syncedAt, last_error: null }]
    : [];
  if (detail === "bank") return <BankSettingsView banks={banks} canConnect={false} />;
  if (detail === "people") {
    const members = state.members.map(({ user_id, ...member }) => {
      const isYou = user_id === DEMO_USER_ID;
      return { ...member, isYou, manageId: isYou ? null : user_id };
    });
    return <PeopleSettingsView members={members} invites={[]} canAdmin isOwner />;
  }
  if (detail === "changes") return <ChangesView changes={state.changes} />;
  if (detail === "budget") {
    return <BudgetSettingsView name={state.budgetName} others={[]} canAdmin canEdit isOwner />;
  }
  if (detail === "account") {
    return (
      <SettingsScreen title="Your account">
        <Panel>
          <ProfileSettings email="" displayName={state.displayName} />
        </Panel>
        <p className="text-sm text-ink-600">In the real app you also change your password and set up passkeys here.</p>
      </SettingsScreen>
    );
  }
  if (detail === "help") {
    return (
      <SettingsScreen title="Help">
        <Panel title="About this demo">
          <p className="text-sm text-ink-700">
            This is the real app running on a made-up household. Your changes stay in this browser tab, aren’t sent
            anywhere, and are gone when you reload.
          </p>
        </Panel>
      </SettingsScreen>
    );
  }
  return (
    <SettingsHomeView banks={banks} budgetName={state.budgetName} email="Your name" canAdmin canEdit />
  );
}

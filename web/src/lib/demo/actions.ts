import type { AppActions } from "@/components/ActionsProvider";
import { planAutoAssign } from "@/lib/auto-assign";
import { DEMO_BUDGET_ID, budgetRowsFor, type DemoData, type DemoState, type DemoTransaction } from "@/lib/demo/data";
import { undoChange } from "@/lib/demo/undo";
import {
  currentBudgetMonth,
  currentIsoDate,
  dollarsToCents,
  formatBudgetMonth,
  formatCents,
  isBudgetMonth,
  isValidIsoDate,
  maxAssignableBudgetMonth,
} from "@/lib/money";
import { planCover } from "@/lib/overspend-fix";
import { ROLE_LABELS } from "@/lib/roles";
import { balanceAnchorExternalId, isBalanceAnchorExternalId } from "@/lib/transaction-matching";
import type { Account, BudgetRole, GoalFrequency } from "@/lib/types";

type Store = {
  get: () => DemoState;
  set: (next: DemoState) => void;
  flash: (message: string, tone: "error" | "success") => void;
  go: (path: string) => void;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const newId = () => `demo-${crypto.randomUUID()}`;
const failed = (error: string) => ({ ok: false as const, error });
const OFF = "That’s turned off in the demo.";

/**
 * The same actions the app has, working only on this tab's copy of the data.
 * This file must never call the server: a visitor has no account, and nothing
 * they do here may reach the database.
 */
export function createDemoActions({ get, set, flash, go }: Store): AppActions {
  const good = (message: string) => flash(message, "success");
  const bad = (message: string) => flash(message, "error");
  const update = (patch: Partial<DemoState>) => set({ ...get(), ...patch });

  /** Make a change that shows up under “Undo a change”. */
  function record(summary: string, patch: Partial<DemoData>) {
    const { changes, ...state } = get();
    const pick = (from: DemoData): DemoData => ({
      groups: from.groups,
      categories: from.categories,
      accounts: from.accounts,
      transactions: from.transactions,
      assigned: from.assigned,
    });
    const next = { ...state, ...patch };
    const change = {
      id: newId(),
      summary,
      created_at: new Date().toISOString(),
      restored_at: null,
      before: pick(state),
      after: pick(next),
    };
    set({ ...next, changes: [change, ...changes].slice(0, 50) });
  }

  function assignableMonth(month: string) {
    const live = currentBudgetMonth();
    const last = maxAssignableBudgetMonth(live);
    return isBudgetMonth(month) && month >= live && (last == null || month <= last);
  }
  const rowsFor = (month: string) => budgetRowsFor(get(), month, currentBudgetMonth());
  function withAssigned(month: string, amounts: Map<string, number>) {
    const assigned = { ...get().assigned };
    for (const [id, cents] of amounts) assigned[`${id}|${month}`] = cents;
    return assigned;
  }

  function editCategory(id: string, patch: Partial<DemoState["categories"][number]>) {
    const { categories } = get();
    if (!categories.some((category) => category.id === id)) return failed("That category no longer exists.");
    update({ categories: categories.map((category) => (category.id === id ? { ...category, ...patch } : category)) });
    return { ok: true as const };
  }

  function move<T extends { id: string; sort_order?: number }>(all: T[], peers: T[], id: string, direction: string): T[] {
    const order = [...peers].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const at = order.findIndex((row) => row.id === id);
    const to = direction === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= order.length) return all;
    [order[at], order[to]] = [order[to]!, order[at]!];
    const position = new Map(order.map((row, i) => [row.id, i]));
    return all.map((row) => (position.has(row.id) ? { ...row, sort_order: position.get(row.id)! } : row));
  }

  /** Read and check the shared fields of the add and edit forms. */
  function readTransaction(form: FormData) {
    const cents = dollarsToCents(text(form, "amount"));
    const occurred_on = text(form, "occurred_on");
    if (cents === null || cents === 0) return "Enter an amount like 25 or 25.50.";
    if (!isValidIsoDate(occurred_on)) return "Choose a date.";
    const category_id = text(form, "category_id") || null;
    return {
      account_id: text(form, "account_id"),
      category_id: get().categories.some((category) => category.id === category_id) ? category_id : null,
      occurred_on,
      payee: text(form, "payee"),
      memo: text(form, "memo"),
      amount_cents: text(form, "direction") === "inflow" ? Math.abs(cents) : -Math.abs(cents),
    };
  }
  const makeTransaction = (fields: Partial<DemoTransaction> & Pick<DemoTransaction, "account_id" | "occurred_on" | "amount_cents">): DemoTransaction => ({
    id: newId(),
    budget_id: DEMO_BUDGET_ID,
    category_id: null,
    payee: "",
    memo: "",
    cleared: true,
    ignored: false,
    external_id: null,
    created_at: new Date().toISOString(),
    ...fields,
  });
  function setIgnored(ids: Set<string>, ignored: boolean) {
    const { transactions } = get();
    const changing = transactions.filter((txn) => ids.has(txn.id) && txn.ignored !== ignored);
    if (changing.length === 0) return;
    const what = changing.length === 1 ? `“${changing[0]!.payee || "Untitled"}”` : `${changing.length} transactions`;
    record(ignored ? `Hid ${what} from insights` : `Showed ${what} in insights`, {
      transactions: transactions.map((txn) => (ids.has(txn.id) ? { ...txn, ignored } : txn)),
    });
  }
  function removeTransactions(ids: Set<string>) {
    const { transactions } = get();
    const going = transactions.filter((txn) => ids.has(txn.id));
    if (going.length === 0) return;
    record(
      going.length === 1 ? `Deleted transaction “${going[0]!.payee || "Untitled"}”` : `Deleted ${going.length} transactions`,
      { transactions: transactions.filter((txn) => !ids.has(txn.id)) },
    );
    good(going.length === 1 ? "Transaction deleted." : `${going.length} transactions deleted.`);
  }
  const uncategorize = (gone: Set<string>) =>
    get().transactions.map((txn) => (txn.category_id && gone.has(txn.category_id) ? { ...txn, category_id: null } : txn));
  const withoutAssigned = (gone: Set<string>) =>
    Object.fromEntries(Object.entries(get().assigned).filter(([key]) => !gone.has(key.split("|")[0]!)));

  const setCategoryGoalAction: AppActions["setCategoryGoalAction"] = async (input) => {
    const cents = input.amount.trim() ? dollarsToCents(input.amount) : null;
    if (input.amount.trim() && (cents == null || cents < 0)) return failed("Enter an amount like 25 or 25.50.");
    const dueOn = input.dueOnEnabled ? String(input.dueOn ?? "") : "";
    if (dueOn && !isValidIsoDate(dueOn)) return failed("Choose a date.");
    return editCategory(input.categoryId, {
      goal_cents: cents,
      goal_name: cents == null ? "" : input.goalName,
      goal_note: cents == null ? "" : input.note.trim(),
      goal_frequency: input.frequency as GoalFrequency,
      goal_due_on: cents == null ? null : dueOn || null,
    });
  };

  return {
    // --- Budget
    changeAssignedAction: async ({ categoryId, month, amount, direction }) => {
      if (!assignableMonth(month)) return failed("That month can’t be changed.");
      const cents = dollarsToCents(amount);
      if (cents == null || cents <= 0) return failed("Enter an amount like 25 or 25.50.");
      const now = get().assigned[`${categoryId}|${month}`] ?? 0;
      update({ assigned: withAssigned(month, new Map([[categoryId, direction === "take" ? now - cents : now + cents]])) });
      return { ok: true };
    },
    autoAssignAction: async (month) => {
      if (!assignableMonth(month)) return failed("That month can’t be changed.");
      const { rows, readyToAssignCents } = rowsFor(month);
      const plan = planAutoAssign(readyToAssignCents, rows);
      if (plan.error) return failed(plan.error);
      const total = formatCents(plan.totalAdded);
      record(`Assigned ${total} for you in ${formatBudgetMonth(month)}`, {
        assigned: withAssigned(month, new Map(plan.assignments.map((a) => [a.categoryId, a.assignedCents]))),
      });
      const count = plan.assignments.length;
      return { ok: true, message: `Assigned ${total} to ${count} ${count === 1 ? "category" : "categories"}.` };
    },
    coverOverspendingAction: async ({ month, takes }) => {
      if (!assignableMonth(month)) return failed("That month can’t be changed.");
      const { rows, readyToAssignCents } = rowsFor(month);
      const plan = planCover(rows, readyToAssignCents, takes);
      if (!plan.ok) return plan;
      record(`Covered ${formatCents(plan.moved)} of overspending in ${formatBudgetMonth(month)}`, {
        assigned: withAssigned(month, plan.assigned),
      });
      return { ok: true, message: `Covered ${formatCents(plan.moved)}.` };
    },
    saveAssignRuleAction: async ({ categoryId, kind, value }) => {
      const rule = { assign_mode: "percent" as "percent" | "fixed", assign_percent: 0, assign_fixed_cents: 0, assign_priority: 0 };
      if (kind === "fixed") {
        const cents = dollarsToCents(value);
        if (cents == null || cents <= 0) return failed("Enter an amount like 25 or 25.50.");
        rule.assign_mode = "fixed";
        rule.assign_fixed_cents = cents;
      } else if (kind === "share") {
        const percent = Number(value.replace("%", ""));
        if (!value.trim() || !(percent > 0 && percent <= 100)) return failed("Enter a percentage from 1 to 100.");
        rule.assign_percent = Math.round(percent * 100) / 100;
      } else if (kind === "goal") {
        const order = Number(value || "1");
        if (!Number.isInteger(order) || order < 1 || order > 9999) return failed("Enter a whole number. 1 is filled first.");
        rule.assign_priority = order;
      }
      return editCategory(categoryId, rule);
    },
    setCategoryProtectedAction: async (id, on) => editCategory(id, { exclude_from_overspend_cover: on }),
    setCategoryGoalAction,
    clearCategoryGoalAction: (categoryId) =>
      setCategoryGoalAction({ categoryId, amount: "", goalName: "", frequency: "monthly", note: "" }),

    createCategoryAction: async (form) => {
      const name = text(form, "category_name");
      const typed = text(form, "group_name");
      const { groups, categories } = get();
      let group = typed
        ? groups.find((g) => g.name.toLowerCase() === typed.toLowerCase())
        : groups.find((g) => g.id === text(form, "group_id"));
      if (!name) return bad("Enter a name.");
      const nextGroups = [...groups];
      if (!group) {
        group = {
          id: newId(), budget_id: DEMO_BUDGET_ID, name: typed || "Everyday", hidden: false,
          sort_order: Math.max(-1, ...groups.map((g) => g.sort_order)) + 1,
        };
        nextGroups.push(group);
      }
      const peers = categories.filter((category) => category.group_id === group.id);
      if (peers.some((category) => category.name.toLowerCase() === name.toLowerCase())) {
        return bad("That category already exists.");
      }
      update({
        groups: nextGroups,
        categories: [...categories, {
          id: newId(), budget_id: DEMO_BUDGET_ID, group_id: group.id, name, hidden: false,
          sort_order: Math.max(-1, ...peers.map((category) => category.sort_order)) + 1,
        }],
      });
    },
    renameCategoryAction: async (form) => {
      const id = text(form, "category_id");
      const name = text(form, "name");
      const { categories } = get();
      const old = categories.find((category) => category.id === id);
      if (!old || !name || old.name === name) return;
      record(`Renamed category “${old.name}” → “${name}”`, {
        categories: categories.map((category) => (category.id === id ? { ...category, name } : category)),
      });
    },
    renameCategoryGroupAction: async (form) => {
      const id = text(form, "group_id");
      const name = text(form, "name");
      const { groups } = get();
      const old = groups.find((group) => group.id === id);
      if (!old || !name || old.name === name) return;
      record(`Renamed group “${old.name}” → “${name}”`, {
        groups: groups.map((group) => (group.id === id ? { ...group, name } : group)),
      });
    },
    reorderCategoryAction: async (form) => {
      const { categories } = get();
      const id = text(form, "category_id");
      const groupId = categories.find((category) => category.id === id)?.group_id;
      const peers = categories.filter((category) => category.group_id === groupId);
      update({ categories: move(categories, peers, id, text(form, "direction")) });
    },
    reorderCategoryGroupAction: async (form) => {
      const { groups } = get();
      update({ groups: move(groups, groups, text(form, "group_id"), text(form, "direction")) });
    },
    deleteCategoryAction: async (form) => {
      const id = text(form, "category_id");
      const { categories } = get();
      const old = categories.find((category) => category.id === id);
      if (!old) return;
      const gone = new Set([id]);
      record(`Deleted category “${old.name}”`, {
        categories: categories.filter((category) => category.id !== id),
        transactions: uncategorize(gone),
        assigned: withoutAssigned(gone),
      });
    },
    deleteCategoryGroupAction: async (form) => {
      const id = text(form, "group_id");
      const { groups, categories } = get();
      const old = groups.find((group) => group.id === id);
      if (!old) return;
      const gone = new Set(categories.filter((category) => category.group_id === id).map((category) => category.id));
      record(`Deleted group “${old.name}” (${gone.size} categories)`, {
        groups: groups.filter((group) => group.id !== id),
        categories: categories.filter((category) => !gone.has(category.id)),
        transactions: uncategorize(gone),
        assigned: withoutAssigned(gone),
      });
    },

    // --- Accounts and transactions
    createAccountAction: async (form) => {
      const name = text(form, "name");
      const { accounts } = get();
      if (!name) return bad("Enter a name.");
      if (accounts.some((account) => account.name.toLowerCase() === name.toLowerCase())) {
        return bad("An account with that name already exists.");
      }
      update({
        accounts: [...accounts, {
          id: newId(), budget_id: DEMO_BUDGET_ID, name, account_type: text(form, "account_type") as Account["account_type"],
          currency: "USD", include_in_total: true, sort_order: accounts.length,
        }],
      });
    },
    deleteAccountAction: async (form) => {
      const id = text(form, "account_id");
      const { accounts, transactions } = get();
      const old = accounts.find((account) => account.id === id);
      if (!old) return;
      record(`Deleted account “${old.name}”`, {
        accounts: accounts.filter((account) => account.id !== id),
        transactions: transactions.filter((txn) => txn.account_id !== id),
      });
      go("/accounts");
      good(`${old.name} deleted.`);
    },
    setAccountIncludeInTotalAction: async (form) => {
      const id = text(form, "account_id");
      const include_in_total = text(form, "include_in_total") === "true";
      update({ accounts: get().accounts.map((account) => (account.id === id ? { ...account, include_in_total } : account)) });
    },
    setAccountBalanceAction: async (form) => {
      const account_id = text(form, "account_id");
      const balance = dollarsToCents(text(form, "balance"));
      if (balance === null) return bad("Enter a balance like 1250.00.");
      const external_id = balanceAnchorExternalId(account_id);
      const others = get().transactions.filter((txn) => txn.external_id !== external_id);
      const amount_cents =
        balance - others.reduce((sum, txn) => (txn.account_id === account_id ? sum + txn.amount_cents : sum), 0);
      const anchor = makeTransaction({
        account_id, amount_cents, external_id, occurred_on: currentIsoDate(), payee: "Balance adjustment",
      });
      update({ transactions: amount_cents === 0 ? others : [...others, anchor] });
      good("Balance updated.");
    },
    createTransactionAction: async (form) => {
      const fields = readTransaction(form);
      if (typeof fields === "string") return bad(fields);
      const { accounts, transactions } = get();
      if (!accounts.some((account) => account.id === fields.account_id)) return bad("Choose an account.");
      // Like the app: reuse the category this place had last time.
      const known = fields.payee
        ? transactions.findLast((txn) => txn.category_id && txn.payee.toLowerCase() === fields.payee.toLowerCase())
        : undefined;
      update({
        transactions: [...transactions, makeTransaction({ ...fields, category_id: fields.category_id ?? known?.category_id ?? null })],
      });
      good("Transaction saved.");
    },
    updateTransactionAction: async (form) => {
      const id = text(form, "transaction_id");
      const fields = readTransaction(form);
      if (typeof fields === "string") return bad(fields);
      const { transactions } = get();
      const old = transactions.find((txn) => txn.id === id);
      if (!old) return bad("That transaction no longer exists.");
      if (old.account_id !== fields.account_id && isBalanceAnchorExternalId(old.external_id)) {
        return bad("Balance adjustments stay on their account.");
      }
      record(`Edited transaction “${fields.payee || old.payee || "Untitled"}”`, {
        transactions: transactions.map((txn) => (txn.id === id ? { ...txn, ...fields } : txn)),
      });
      good("Transaction updated.");
    },
    deleteTransactionAction: async (form) => removeTransactions(new Set([text(form, "transaction_id")])),
    batchDeleteTransactionsAction: async (form) => removeTransactions(new Set(form.getAll("transaction_ids").map(String))),
    setTransactionIgnoredAction: async (form) => setIgnored(new Set([text(form, "transaction_id")]), text(form, "ignored") === "1"),
    batchSetTransactionIgnoredAction: async (form) =>
      setIgnored(new Set(form.getAll("transaction_ids").map(String)), text(form, "ignored") === "1"),
    // The demo household has no uncertain matches to decide on.
    approveTransactionMatchAction: async () => {},
    denyTransactionMatchAction: async () => {},

    // --- Settings
    undoBudgetChangeAction: async (form) => {
      const state = get();
      const change = state.changes.find((item) => item.id === text(form, "change_id"));
      if (!change || change.restored_at) return;
      const undone = undoChange(change.before, change.after, state);
      if (!undone.ok) return bad(undone.error);
      set({
        ...state,
        ...undone.data,
        changes: state.changes.map((item) =>
          item.id === change.id ? { ...item, restored_at: new Date().toISOString() } : item,
        ),
      });
      good("Change undone.");
    },
    syncPlaidNowAction: async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const { bank } = get();
      const occurred_on = currentIsoDate();
      const fresh = bank.hasNew
        ? [["Harvest Market", -6_418, "cat-groceries"], ["Fuel Stop", -3_875, "cat-gas"], ["Pine & Co", -2_250, null]] as const
        : [];
      const known = new Set(get().categories.map((category) => category.id));
      const account_id = get().accounts.find((account) => account.account_type === "credit")?.id ?? get().accounts[0]?.id;
      const added = account_id
        ? fresh.map(([payee, amount_cents, category]) =>
            makeTransaction({
              account_id, occurred_on, payee, amount_cents,
              category_id: category && known.has(category) ? category : null, external_id: `plaid:${newId()}`,
            }),
          )
        : [];
      update({
        transactions: [...get().transactions, ...added],
        bank: { ...bank, hasNew: false, syncedAt: new Date().toISOString() },
      });
      good(added.length > 0 ? `${added.length} new transactions.` : "You’re up to date.");
    },
    disconnectPlaidItemAction: async () => {
      update({ bank: { ...get().bank, connected: false } });
      good("Bank disconnected.");
    },
    renameBudgetAction: async (form) => {
      const budgetName = text(form, "name");
      if (budgetName) update({ budgetName });
    },
    updateMemberRoleAction: async (form) => {
      const role = text(form, "role") as BudgetRole;
      if (!(role in ROLE_LABELS)) return;
      update({ members: get().members.map((member) => (member.id === text(form, "member_id") ? { ...member, role } : member)) });
    },
    removeMemberAction: async (form) => {
      update({ members: get().members.filter((member) => member.user_id !== text(form, "user_id")) });
    },
    updateDisplayNameAction: async (form) => {
      const displayName = text(form, "display_name");
      if (!displayName) return failed("Enter a name.");
      update({
        displayName,
        members: get().members.map((member, i) => (i === 0 ? { ...member, name: displayName } : member)),
      });
      return { ok: true, message: "Name saved." };
    },
    requestPasswordResetAction: async () => failed(OFF),
    submitFeedbackAction: async () => failed(OFF),
    generateRoleInviteAction: async () => failed(OFF),
    importYnabCsvAction: async () => ({ ok: false, inserted: 0, skipped: 0, errors: [], message: "Importing is turned off in the demo." }),
    revokeInviteAction: async () => bad(OFF),
    createBudgetAction: async () => bad(OFF),
    switchBudgetAction: async () => bad(OFF),
    leaveBudgetAction: async () => bad(OFF),
    deleteBudgetAction: async () => bad(OFF),
  };
}

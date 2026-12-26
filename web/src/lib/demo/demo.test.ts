import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createDemoActions } from "@/lib/demo/actions";
import { budgetRowsFor, createDemoState, type DemoState } from "@/lib/demo/data";
import { demoSnapshot } from "@/lib/demo/snapshot";
import { currentBudgetMonth, currentIsoDate } from "@/lib/money";

// It looks right whatever day someone opens it.
for (const today of ["2026-01-01", "2026-02-28", "2026-12-14", "2026-12-31", "2028-02-29", "2027-03-02"]) {
  const state = createDemoState(today, `${today}T18:00:00Z`);
  const month = today.slice(0, 7);
  const { rows, readyToAssignCents } = budgetRowsFor(state, month, month);
  assert.equal(readyToAssignCents, 34_000, today);
  assert.deepEqual(rows.filter((row) => row.availableCents < 0).map((row) => row.categoryName), ["Eating out"], today);
  assert.ok(state.transactions.every((txn) => txn.occurred_on <= today), today);
  assert.ok(Object.values(state.assigned).every((cents) => cents > 0), `${today} negative assignment`);
  const balances = state.accounts.map((account) =>
    state.transactions.reduce((sum, txn) => (txn.account_id === account.id ? sum + txn.amount_cents : sum), 0));
  assert.ok(balances[0]! > 0 && balances[1]! > 0 && balances[2]! < 0, `${today} ${balances}`);
}

{
  const early = createDemoState("2026-08-01", "2026-08-01T18:00:00Z");
  for (const past of ["2025-07", "2026-01", "2026-07", "2026-02-01", "2026-05-14", "2026-07-31"]) {
    assert.ok(demoSnapshot(early, past, "2026-08").readyToAssignCents >= 0, past);
  }
}

const today = currentIsoDate();
const month = currentBudgetMonth();
let state: DemoState = createDemoState(today, new Date().toISOString());
const start = state;
const messages: string[] = [];
const actions = createDemoActions({
  get: () => state,
  set: (next) => { state = next; },
  flash: (message) => messages.push(message),
  go: () => {},
});
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const row = (id: string) => budgetRowsFor(state, month, month).rows.find((r) => r.categoryId === id)!;
const ready = () => budgetRowsFor(state, month, month).readyToAssignCents;
const undoLatest = () => actions.undoBudgetChangeAction(form({ change_id: state.changes[0]!.id }));

async function run() {
  const gas = row("cat-gas").assignedCents;
  assert.deepEqual(await actions.changeAssignedAction({ categoryId: "cat-gas", month, amount: "12.50", direction: "add" }), { ok: true });
  assert.equal(row("cat-gas").assignedCents, gas + 1250);
  assert.equal(ready(), 34_000 - 1250);
  assert.equal((await actions.changeAssignedAction({ categoryId: "cat-gas", month, amount: "x", direction: "add" })).ok, false);
  assert.equal((await actions.changeAssignedAction({ categoryId: "cat-gas", month: "2020-01", amount: "1", direction: "add" })).ok, false);

  // Undoing “Assign for me” keeps what was assigned afterwards.
  const groceries = row("cat-groceries").assignedCents;
  assert.equal((await actions.autoAssignAction(month)).ok, true);
  assert.equal(row("cat-groceries").assignedCents, groceries + 10_000);
  assert.equal(ready(), 0);
  await actions.changeAssignedAction({ categoryId: "cat-groceries", month, amount: "5", direction: "add" });
  await undoLatest();
  assert.equal(row("cat-groceries").assignedCents, groceries + 500);

  // Covering moves money without adding transactions.
  const count = state.transactions.length;
  assert.equal((await actions.coverOverspendingAction({ month, takes: [{ categoryId: "cat-fun", cents: 1 }] })).ok, row("cat-fun").availableCents > 0);
  assert.equal((await actions.coverOverspendingAction({ month, takes: [{ categoryId: "cat-emergency-fund", cents: 100 }] })).ok, false);
  assert.equal(state.transactions.length, count);

  // Deleting a category and undoing it brings back its money and transactions.
  const before = row("cat-groceries");
  await actions.deleteCategoryAction(form({ category_id: "cat-groceries" }));
  assert.equal(row("cat-groceries"), undefined);
  assert.ok(state.transactions.every((txn) => txn.category_id !== "cat-groceries"));
  await undoLatest();
  assert.deepEqual(row("cat-groceries"), before);

  // Adding, editing and deleting a transaction.
  await actions.createTransactionAction(form({ account_id: "acct-checking", amount: "20", direction: "outflow", occurred_on: today, payee: "Harvest Market" }));
  const added = state.transactions.at(-1)!;
  assert.deepEqual([added.amount_cents, added.category_id], [-2000, "cat-groceries"]);
  await actions.updateTransactionAction(form({ transaction_id: added.id, account_id: "acct-savings", amount: "30", direction: "inflow", occurred_on: today, payee: "Refund", category_id: "" }));
  const edited = state.transactions.at(-1)!;
  assert.deepEqual([edited.amount_cents, edited.account_id, edited.category_id], [3000, "acct-savings", null]);
  await actions.deleteTransactionAction(form({ transaction_id: added.id }));
  assert.ok(!state.transactions.some((txn) => txn.id === added.id));
  await undoLatest();
  assert.ok(state.transactions.some((txn) => txn.id === added.id));

  // Undoing out of order never leaves anything pointing at something deleted.
  const change = (start: string) => form({ change_id: state.changes.find((c) => c.summary.startsWith(start) && !c.restored_at)!.id });
  const sound = () => {
    const categories = new Set(state.categories.map((c) => c.id));
    const groups = new Set(state.groups.map((g) => g.id));
    const accounts = new Set(state.accounts.map((a) => a.id));
    assert.ok(state.categories.every((c) => groups.has(c.group_id)));
    assert.ok(state.transactions.every((t) => accounts.has(t.account_id) && (!t.category_id || categories.has(t.category_id))));
    assert.ok(Object.keys(state.assigned).every((key) => categories.has(key.split("|")[0]!)));
    // Every dollar in an account is either in a category or ready to assign.
    const { rows, readyToAssignCents } = budgetRowsFor(state, month, month);
    assert.equal(rows.reduce((sum, r) => sum + r.availableCents, readyToAssignCents), state.transactions.reduce((sum, t) => sum + t.amount_cents, 0));
  };
  const saved = state;
  const gasRow = state.transactions.find((t) => t.category_id === "cat-gas" && t.account_id === "acct-card")!;
  const deletes: Record<string, () => Promise<unknown>> = {
    account: () => actions.deleteAccountAction(form({ account_id: "acct-checking" })) as Promise<unknown>,
    card: () => actions.deleteAccountAction(form({ account_id: "acct-card" })) as Promise<unknown>,
    gas: () => actions.deleteCategoryAction(form({ category_id: "cat-gas" })) as Promise<unknown>,
    everyday: () => actions.deleteCategoryGroupAction(form({ group_id: "group-everyday" })) as Promise<unknown>,
    purchase: () => actions.deleteTransactionAction(form({ transaction_id: gasRow.id })) as Promise<unknown>,
    assign: () => actions.autoAssignAction(month),
  };
  const names: Record<string, string> = { account: "Deleted account “Everyday", card: "Deleted account “Summit", gas: "Deleted category “Gas", everyday: "Deleted group", purchase: "Deleted transaction", assign: "Assigned" };
  for (const first of Object.keys(deletes)) {
    for (const second of Object.keys(deletes)) {
      if (first === second) continue;
      state = { ...saved, changes: [] };
      await deletes[first]!();
      await deletes[second]!();
      sound();
      for (const name of [first, second, first]) {
        if (!state.changes.some((c) => c.summary.startsWith(names[name]!) && !c.restored_at)) continue;
        await actions.undoBudgetChangeAction(change(names[name]!));
        sound();
      }
    }
  }
  state = saved;

  // Setting a balance twice replaces the first correction.
  for (const balance of ["500", "750"]) await actions.setAccountBalanceAction(form({ account_id: "acct-savings", balance }));
  assert.equal(state.transactions.filter((txn) => txn.account_id === "acct-savings").reduce((sum, txn) => sum + txn.amount_cents, 0), 75_000);

  await actions.deleteTransactionAction(form({ transaction_id: state.transactions.at(-1)!.id }));
  await actions.setAccountBalanceAction(form({ account_id: "acct-savings", balance: "100" }));
  await undoLatest();
  assert.equal(state.transactions.filter((txn) => txn.account_id === "acct-savings").reduce((sum, txn) => sum + txn.amount_cents, 0), 10_000);

  const size = state.transactions.length;
  await actions.syncPlaidNowAction(form({}));
  await actions.syncPlaidNowAction(form({}));
  assert.equal(state.transactions.length, size + 3);

  const past = Object.keys(start.assigned)[0]!.split("|")[1]!;
  const snapshot = demoSnapshot(start, past, month);
  assert.ok(snapshot.spendingCents > 0 && snapshot.incomeCents > 0 && snapshot.transactions.length > 10);
  assert.ok(messages.length > 0);

  // Nothing in the demo may import code that talks to the server.
  for (const dir of ["src/lib/demo", "src/components/demo", "src/app/demo"]) {
    for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || file.endsWith(".test.ts")) continue;
      const code = readFileSync(`${dir}/${file}`, "utf8");
      assert.doesNotMatch(code, /from "@\/lib\/(actions|supabase|plaid|budget-data|budget-context|offline)/, file);
      assert.doesNotMatch(code, /\bfetch\(|localStorage|indexedDB/, file);
    }
  }
  console.log("demo.test.ts: ok");
}
void run().catch((error) => {
  console.error(error);
  process.exit(1);
});

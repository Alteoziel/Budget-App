import assert from "node:assert/strict";
import type { Transaction } from "plaid";
import {
  collapsePlaidUpdate,
  planPlaidWrites,
  type ExistingBankRow,
} from "@/lib/plaid/apply-batch";

const accounts = new Map([["bank-checking", "local-checking"]]);

function txn(id: string, extra: Partial<Transaction> = {}): Transaction {
  return {
    transaction_id: id,
    account_id: "bank-checking",
    amount: 10,
    date: "2026-12-01",
    pending: false,
    pending_transaction_id: null,
    name: "Shop",
    merchant_name: null,
    ...extra,
  } as Transaction;
}

function stored(external_id: string, extra: Partial<ExistingBankRow> = {}): ExistingBankRow {
  return {
    id: `row-${external_id}`,
    external_id,
    amount_cents: -1000,
    occurred_on: "2026-12-01",
    payee: "Shop",
    cleared: true,
    ...extra,
  };
}

const byExternalId = (...rows: ExistingBankRow[]) =>
  new Map(rows.map((row) => [row.external_id, row]));

// A charge that is pending and posted in one update becomes one transaction.
{
  const { incoming } = collapsePlaidUpdate(
    [txn("p", { pending: true }), txn("q", { pending_transaction_id: "p" })],
    accounts,
  );
  assert.deepEqual(incoming.map((t) => t.externalId), ["plaid:q"]);
}

// The last version of a transaction wins; unlinked accounts are counted.
{
  const { incoming, skippedUnmapped } = collapsePlaidUpdate(
    [txn("a"), txn("a", { amount: 12 }), txn("b", { account_id: "unknown" })],
    accounts,
  );
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0]!.amountCents, -1200);
  assert.equal(skippedUnmapped, 1);
}

// New rows are inserted, unchanged rows are left alone.
{
  const { incoming } = collapsePlaidUpdate([txn("a"), txn("new")], accounts);
  const plan = planPlaidWrites(incoming, byExternalId(stored("plaid:a")));
  assert.deepEqual(plan.inserts.map((t) => t.externalId), ["plaid:new"]);
  assert.equal(plan.updates.length, 0);
}

// A posted charge takes over its pending row, keeping the user's category.
{
  const { incoming } = collapsePlaidUpdate(
    [txn("q", { pending_transaction_id: "p" })],
    accounts,
  );
  const plan = planPlaidWrites(incoming, byExternalId(stored("plaid:p", { cleared: false })), {
    replay: true,
  });
  assert.equal(plan.inserts.length, 0);
  assert.equal(plan.updates[0]!.id, "row-plaid:p");
}

// Re-reading history keeps a renamed payee; a real bank change still applies.
{
  const { incoming } = collapsePlaidUpdate([txn("a")], accounts);
  const renamed = byExternalId(stored("plaid:a", { payee: "My name for it" }));
  assert.equal(planPlaidWrites(incoming, renamed, { replay: true }).updates.length, 0);
  assert.equal(planPlaidWrites(incoming, renamed).updates.length, 1);
}

// An older pending copy never replaces the posted version.
{
  const { incoming } = collapsePlaidUpdate([txn("a", { pending: true, amount: 1 })], accounts);
  const plan = planPlaidWrites(incoming, byExternalId(stored("plaid:a", { amount_cents: -4712 })));
  assert.equal(plan.updates.length + plan.inserts.length, 0);
}

console.log("plaid/apply-batch.test.ts: ok");

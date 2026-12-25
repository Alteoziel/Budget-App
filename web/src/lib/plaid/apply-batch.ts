import type { SupabaseClient } from "@supabase/supabase-js";
import type { RemovedTransaction, Transaction as PlaidTxn } from "plaid";
import {
  resolveCategoryFromPayeeMemory,
  type PayeeCategoryMemory,
} from "@/lib/payee-categorization";
import { plaidAmountToCents } from "@/lib/plaid/client";
import { chunk, mapWithLimit } from "@/lib/supabase/batch";
import {
  suggestMatchesForBankTransactions,
  type BankMatchInput,
} from "@/lib/transaction-matching";

/** Ids per lookup. They travel in the URL, so this keeps requests under ~6 KB. */
const LOOKUP_CHUNK = 100;
const INSERT_CHUNK = 500;
const PARALLEL_REQUESTS = 8;

/** Stable external_id for a Plaid transaction_id. */
export function plaidExternalId(transactionId: string): string {
  return `plaid:${transactionId}`;
}

/** Fields we persist from a Plaid transaction (pending included as uncleared). */
export function plaidTransactionImportFields(txn: {
  transaction_id: string;
  pending: boolean;
  pending_transaction_id?: string | null;
  amount: number;
  date: string;
  merchant_name?: string | null;
  name?: string | null;
}) {
  return {
    externalId: plaidExternalId(txn.transaction_id),
    pendingExternalId: txn.pending_transaction_id
      ? plaidExternalId(txn.pending_transaction_id)
      : null,
    amountCents: plaidAmountToCents(txn.amount),
    cleared: !txn.pending,
    occurredOn: txn.date,
    payee: (txn.merchant_name || txn.name || "Bank transaction").slice(0, 200),
  };
}

type IncomingTxn = ReturnType<typeof plaidTransactionImportFields> & {
  accountId: string;
};

export type ExistingBankRow = {
  id: string;
  amount_cents: number;
  occurred_on: string;
  payee: string | null;
  cleared: boolean;
  external_id: string;
};

/**
 * Collapse one Plaid update into the final state of each transaction: the last
 * version wins, and a pending charge that posts in the same update is dropped
 * in favour of the posted one.
 */
export function collapsePlaidUpdate(
  txns: PlaidTxn[],
  accountByPlaid: Map<string, string>,
): { incoming: IncomingTxn[]; skippedUnmapped: number } {
  const byId = new Map<string, IncomingTxn>();
  let skippedUnmapped = 0;
  for (const txn of txns) {
    const accountId = accountByPlaid.get(txn.account_id);
    if (!accountId) {
      skippedUnmapped += 1;
      continue;
    }
    const fields = plaidTransactionImportFields(txn);
    if (fields.amountCents === 0) continue;
    byId.set(fields.externalId, { ...fields, accountId });
  }
  for (const txn of [...byId.values()]) {
    if (txn.pendingExternalId) byId.delete(txn.pendingExternalId);
  }
  return { incoming: [...byId.values()], skippedUnmapped };
}

/** Decide what each incoming transaction needs, given what is already stored. */
export function planPlaidWrites(
  incoming: IncomingTxn[],
  existing: Map<string, ExistingBankRow>,
  options: { replay?: boolean } = {},
): { inserts: IncomingTxn[]; updates: Array<{ id: string; txn: IncomingTxn }> } {
  const inserts: IncomingTxn[] = [];
  const updates: Array<{ id: string; txn: IncomingTxn }> = [];
  for (const txn of incoming) {
    const row =
      existing.get(txn.externalId) ??
      (txn.pendingExternalId ? existing.get(txn.pendingExternalId) : undefined);
    if (!row) {
      inserts.push(txn);
      continue;
    }
    // Re-reading old history must not undo edits made in the app since then.
    // An overlapping sync may already have stored the posted version.
    if (row.cleared && !txn.cleared) continue;
    if (options.replay && row.cleared && row.external_id === txn.externalId) continue;
    if (
      row.amount_cents !== txn.amountCents ||
      row.occurred_on !== txn.occurredOn ||
      row.payee !== txn.payee ||
      row.cleared !== txn.cleared ||
      row.external_id !== txn.externalId
    ) {
      updates.push({ id: row.id, txn });
    }
  }
  return { inserts, updates };
}

async function loadExisting(
  supabase: SupabaseClient,
  budgetId: string,
  incoming: IncomingTxn[],
): Promise<Map<string, ExistingBankRow>> {
  const ids = [
    ...new Set(
      incoming.flatMap((txn) =>
        txn.pendingExternalId ? [txn.externalId, txn.pendingExternalId] : [txn.externalId],
      ),
    ),
  ];
  const pages = await mapWithLimit(chunk(ids, LOOKUP_CHUNK), PARALLEL_REQUESTS, async (part) => {
    const { data, error } = await supabase
      .from("transactions")
      .select("id,amount_cents,occurred_on,payee,cleared,external_id")
      .eq("budget_id", budgetId)
      .in("external_id", part);
    if (error) throw error;
    return (data ?? []) as ExistingBankRow[];
  });
  return new Map(pages.flat().map((row) => [row.external_id, row]));
}

function isDuplicate(error: { code?: string; message: string }): boolean {
  return error.code === "23505" || /duplicate/i.test(error.message);
}

type InsertedRow = {
  id: string;
  account_id: string;
  amount_cents: number;
  occurred_on: string;
};

const MAX_INSERT_ATTEMPTS = 5;

/**
 * Insert new transactions. If an overlapping sync stored some of them first,
 * read those rows back and compare again, so the newer version still wins.
 */
async function insertTransactions(
  supabase: SupabaseClient,
  budgetId: string,
  txns: IncomingTxn[],
  replay: boolean,
  toRow: (txn: IncomingTxn) => Record<string, unknown>,
): Promise<{
  inserted: InsertedRow[];
  updates: Array<{ id: string; txn: IncomingTxn }>;
}> {
  const inserted: InsertedRow[] = [];
  const updates: Array<{ id: string; txn: IncomingTxn }> = [];
  for (const part of chunk(txns, INSERT_CHUNK)) {
    let waiting = part;
    for (let attempt = 1; waiting.length > 0; attempt += 1) {
      const { data, error } = await supabase
        .from("transactions")
        .insert(waiting.map(toRow))
        .select("id,account_id,amount_cents,occurred_on");
      if (!error) {
        inserted.push(...((data ?? []) as InsertedRow[]));
        break;
      }
      if (!isDuplicate(error) || attempt === MAX_INSERT_ATTEMPTS) throw error;
      const plan = planPlaidWrites(
        waiting,
        await loadExisting(supabase, budgetId, waiting),
        { replay },
      );
      updates.push(...plan.updates);
      waiting = plan.inserts;
    }
  }
  return { inserted, updates };
}

/** Write one complete Plaid update using a handful of batched requests. */
export async function applyPlaidUpdate(
  supabase: SupabaseClient,
  args: {
    budgetId: string;
    userId: string;
    accountByPlaid: Map<string, string>;
    loadPayeeMemory: () => Promise<PayeeCategoryMemory>;
    changed: PlaidTxn[];
    removed: RemovedTransaction[];
    replay: boolean;
  },
): Promise<{
  inserted: number;
  updated: number;
  removed: number;
  skippedUnmapped: number;
  pendingImported: number;
}> {
  const { incoming, skippedUnmapped } = collapsePlaidUpdate(args.changed, args.accountByPlaid);
  const existing = await loadExisting(supabase, args.budgetId, incoming);
  const { inserts, updates } = planPlaidWrites(incoming, existing, { replay: args.replay });

  let insertedRows: InsertedRow[] = [];
  if (inserts.length > 0) {
    const memory = await args.loadPayeeMemory();
    const result = await insertTransactions(
      supabase,
      args.budgetId,
      inserts,
      args.replay,
      (txn) => ({
        user_id: args.userId,
        budget_id: args.budgetId,
        account_id: txn.accountId,
        category_id: resolveCategoryFromPayeeMemory(txn.payee, memory),
        occurred_on: txn.occurredOn,
        payee: txn.payee,
        memo: "",
        amount_cents: txn.amountCents,
        cleared: txn.cleared,
        external_id: txn.externalId,
      }),
    );
    insertedRows = result.inserted;
    updates.push(...result.updates);
  }

  await mapWithLimit(updates, PARALLEL_REQUESTS, async ({ id, txn }) => {
    const { error } = await supabase
      .from("transactions")
      .update({
        amount_cents: txn.amountCents,
        occurred_on: txn.occurredOn,
        payee: txn.payee,
        cleared: txn.cleared,
        external_id: txn.externalId,
      })
      .eq("budget_id", args.budgetId)
      .eq("id", id);
    if (error) throw error;
  });

  // After the updates: a pending row that just posted has a new id by now and
  // must not be deleted along with its old one.
  const removedIds = args.removed.flatMap((txn) =>
    txn.transaction_id ? [plaidExternalId(txn.transaction_id)] : [],
  );
  const removedCounts = await mapWithLimit(
    chunk(removedIds, LOOKUP_CHUNK),
    PARALLEL_REQUESTS,
    async (part) => {
      const { data, error } = await supabase
        .from("transactions")
        .delete()
        .eq("budget_id", args.budgetId)
        .in("external_id", part)
        .select("id");
      if (error) throw error;
      return data?.length ?? 0;
    },
  );

  if (insertedRows.length > 0) {
    try {
      await suggestMatchesForBankTransactions(
        supabase,
        args.budgetId,
        insertedRows.map(
          (row): BankMatchInput => ({
            id: row.id,
            accountId: row.account_id,
            amountCents: row.amount_cents,
            occurredOn: row.occurred_on,
          }),
        ),
      );
    } catch {
      // Matching is best-effort; the sync itself succeeded.
    }
  }

  return {
    inserted: insertedRows.length,
    updated: updates.length,
    removed: removedCounts.reduce((sum, count) => sum + count, 0),
    skippedUnmapped,
    pendingImported: inserts.filter((txn) => !txn.cleared).length,
  };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { RemovedTransaction, Transaction as PlaidTxn } from "plaid";
import {
  getPlaidClient,
  mapPlaidAccountType,
  plaidErrorCode,
  plaidErrorMessage,
} from "@/lib/plaid/client";
import { decryptSecret } from "@/lib/crypto/secrets";
import { loadPayeeCategoryMemory } from "@/lib/payee-categorization";
import { applyPlaidUpdate } from "@/lib/plaid/apply-batch";
import { siteOrigin } from "@/lib/site-url";
import { mapWithLimit } from "@/lib/supabase/batch";

export { plaidExternalId, plaidTransactionImportFields } from "@/lib/plaid/apply-batch";

export type SyncResult = {
  inserted: number;
  updated: number;
  removed: number;
  errors: string[];
  /** Plaid returned txns for accounts we have no local mapping for. */
  skippedUnmapped: number;
  /** Pending authorizations stored as uncleared. */
  pendingImported: number;
  /** Raw added/modified counts from Plaid before local filters. */
  plaidAdded: number;
  plaidModified: number;
};

export type ManualSyncResult = SyncResult & {
  accountsLinked: number;
  plaidAccountCount: number;
  accountLinkErrors: string[];
  refreshRequested: boolean;
  refreshNote: string | null;
  plaidLastSuccessfulUpdate: string | null;
};

export type EnsureAccountsResult = {
  linked: number;
  /** Plaid ids of accounts that had no mapping (or a different one) before. */
  newlyLinked: string[];
  plaidAccountCount: number;
  errors: string[];
};

type ItemRow = {
  id: string;
  budget_id: string;
  access_token_encrypted: string;
  sync_cursor: string | null;
  created_by: string;
};

async function markPlaidItemSyncError(
  supabase: SupabaseClient,
  item: ItemRow,
  message: string,
) {
  await supabase
    .from("plaid_items")
    .update({
      last_error: message.slice(0, 1000),
      status: "error",
      updated_at: new Date().toISOString(),
    })
    .eq("id", item.id)
    .eq("budget_id", item.budget_id);
}

export type SyncPlaidItemOptions = {
  /**
   * Start from an empty cursor so Plaid re-sends the full available window.
   * Slow, and it brings back bank transactions the user deleted, so this is
   * only for the explicit "Re-check full history".
   */
  resetCursor?: boolean;
  /**
   * Read the full history of just these Plaid accounts and leave the cursor
   * alone, so the other accounts' next update is not skipped.
   */
  backfillAccounts?: string[];
};

function emptySyncResult(): SyncResult {
  return {
    inserted: 0,
    updated: 0,
    removed: 0,
    errors: [],
    skippedUnmapped: 0,
    pendingImported: 0,
    plaidAdded: 0,
    plaidModified: 0,
  };
}

function mergeSyncResults(into: SyncResult, from: SyncResult): SyncResult {
  into.inserted += from.inserted;
  into.updated += from.updated;
  into.removed += from.removed;
  into.skippedUnmapped += from.skippedUnmapped;
  into.pendingImported += from.pendingImported;
  into.plaidAdded += from.plaidAdded;
  into.plaidModified += from.plaidModified;
  into.errors.push(...from.errors);
  return into;
}

/** Plaid asks us to restart the whole page loop from the original cursor. */
export function isPlaidSyncMutationDuringPagination(error: unknown): boolean {
  return plaidErrorCode(error) === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION";
}

const MAX_SYNC_MUTATION_RETRIES = 5;
/** Plaid's maximum. The default of 100 means five times as many round trips. */
const PLAID_PAGE_SIZE = 500;
/** Banks synced at the same time. */
const PARALLEL_ITEMS = 4;

type SyncPageBatch = {
  added: PlaidTxn[];
  modified: PlaidTxn[];
  removed: RemovedTransaction[];
  nextCursor: string | null;
  plaidAdded: number;
  plaidModified: number;
};

/**
 * Pull every page for one sync update. On MUTATION_DURING_PAGINATION, callers
 * must discard this batch and restart from the same original cursor — never
 * retry only the failed page, and never persist the cursor until has_more is
 * false (Plaid Transactions sync contract).
 */
export async function fetchPlaidSyncPages(
  client: ReturnType<typeof getPlaidClient>,
  accessToken: string,
  originalCursor: string | undefined,
): Promise<SyncPageBatch> {
  let cursor = originalCursor;
  let hasMore = true;
  const added: PlaidTxn[] = [];
  const modified: PlaidTxn[] = [];
  const removed: RemovedTransaction[] = [];
  let nextCursor: string | null = originalCursor ?? null;

  while (hasMore) {
    const response = await client.transactionsSync({
      access_token: accessToken,
      cursor,
      count: PLAID_PAGE_SIZE,
    });
    const data = response.data;
    added.push(...data.added);
    modified.push(...data.modified);
    removed.push(...data.removed);
    nextCursor = data.next_cursor ?? null;
    cursor = data.next_cursor;
    hasMore = data.has_more;
  }

  return {
    added,
    modified,
    removed,
    nextCursor,
    plaidAdded: added.length,
    plaidModified: modified.length,
  };
}

export async function syncPlaidItem(
  supabase: SupabaseClient,
  item: ItemRow,
  options: SyncPlaidItemOptions = {},
): Promise<SyncResult> {
  const result = emptySyncResult();

  // Decrypt / client setup must stay inside try/catch — missing Doppler secrets
  // or a rotated BANK_TOKEN_ENCRYPTION_KEY used to throw out of Sync now into
  // the authenticated error boundary ("Couldn't load / Server error").
  let accessToken: string;
  let client: ReturnType<typeof getPlaidClient>;
  try {
    accessToken = decryptSecret(item.access_token_encrypted);
    client = getPlaidClient();
  } catch (e) {
    const message = plaidErrorMessage(e, "Plaid sync failed");
    result.errors.push(message);
    try {
      await markPlaidItemSyncError(supabase, item, message);
    } catch {
      // Best-effort status write; still return the sync error to the caller.
    }
    return result;
  }

  const { data: maps, error: mapErr } = await supabase
    .from("plaid_accounts")
    .select("plaid_account_id,account_id")
    .eq("plaid_item_id", item.id)
    .eq("budget_id", item.budget_id);
  if (mapErr) {
    result.errors.push(mapErr.message);
    return result;
  }

  const accountByPlaid = new Map(
    (maps ?? []).map((m) => [m.plaid_account_id as string, m.account_id as string]),
  );
  const backfill = options.backfillAccounts
    ? new Set(options.backfillAccounts)
    : null;

  // Keep the cursor that started this update so MUTATION_DURING_PAGINATION can
  // restart the entire page loop (not the failed page alone).
  const originalCursor = options.resetCursor || backfill
    ? undefined
    : (item.sync_cursor ?? undefined);

  const startedMs = Date.now();
  try {
    let batch: SyncPageBatch | null = null;
    for (let attempt = 0; attempt <= MAX_SYNC_MUTATION_RETRIES; attempt += 1) {
      try {
        batch = await fetchPlaidSyncPages(client, accessToken, originalCursor);
        break;
      } catch (e) {
        if (
          isPlaidSyncMutationDuringPagination(e) &&
          attempt < MAX_SYNC_MUTATION_RETRIES
        ) {
          // Underlying data changed mid-pagination — discard pages and restart
          // from the original cursor per Plaid's sync contract.
          continue;
        }
        throw e;
      }
    }

    if (!batch) {
      throw new Error("Plaid sync pagination failed after mutation retries.");
    }

    result.plaidAdded += batch.plaidAdded;
    result.plaidModified += batch.plaidModified;

    const fetchedMs = Date.now();

    // Apply only after every page for this update was retrieved successfully.
    const applied = await applyPlaidUpdate(supabase, {
      budgetId: item.budget_id,
      userId: item.created_by,
      accountByPlaid,
      loadPayeeMemory: () => loadPayeeCategoryMemory(supabase, item.budget_id),
      changed: [...batch.added, ...batch.modified].filter(
        (txn) => !backfill || backfill.has(txn.account_id),
      ),
      removed: backfill ? [] : batch.removed,
      replay: originalCursor === undefined,
    });
    result.inserted += applied.inserted;
    result.updated += applied.updated;
    result.removed += applied.removed;
    result.skippedUnmapped += applied.skippedUnmapped;
    result.pendingImported += applied.pendingImported;

    // Keep the old cursor while an account is unlinked, so its transactions
    // are offered again once it is linked instead of being lost.
    const nextCursor =
      applied.skippedUnmapped > 0 || backfill ? (item.sync_cursor ?? null) : batch.nextCursor;
    const { error: cursorErr } = await supabase
      .from("plaid_items")
      .update({
        sync_cursor: nextCursor,
        last_synced_at: new Date().toISOString(),
        last_error: null,
        status: "active",
        updated_at: new Date().toISOString(),
      })
      .eq("id", item.id)
      .eq("budget_id", item.budget_id);
    if (cursorErr) throw new Error(cursorErr.message);

    console.info("[plaid-sync] timing", {
      item: item.id,
      received: batch.plaidAdded + batch.plaidModified,
      inserted: applied.inserted,
      updated: applied.updated,
      bankMs: fetchedMs - startedMs,
      saveMs: Date.now() - fetchedMs,
    });
  } catch (e) {
    const message = plaidErrorMessage(e, "Plaid sync failed");
    result.errors.push(message);
    try {
      await markPlaidItemSyncError(supabase, item, message);
    } catch {
      // Best-effort status write.
    }
  }

  return result;
}

/**
 * Connections made before the site address was configured notify an old
 * deployment. Point them at the live site.
 */
async function repairWebhook(
  client: ReturnType<typeof getPlaidClient>,
  accessToken: string,
  current: string | null | undefined,
): Promise<void> {
  if (process.env.VERCEL_ENV !== "production") return;
  const webhook = `${siteOrigin()}/api/plaid/webhook`;
  if (current === webhook) return;
  await client.itemWebhookUpdate({ access_token: accessToken, webhook });
}

export type SyncItemNowOptions = {
  /**
   * quick: just pull what changed (opening the app).
   * check: also re-check account links (Sync now).
   * full: check, then re-read the whole history.
   */
  mode?: "quick" | "check" | "full";
};

/**
 * Sync one bank while the user waits. Asks the bank for fresh data too, but
 * never waits for it: Plaid delivers that later through the webhook, and the
 * app checks once more shortly after (see BankSyncOnOpen).
 */
export async function manualSyncPlaidItem(
  supabase: SupabaseClient,
  item: ItemRow & { institution_name?: string | null },
  options: SyncItemNowOptions = {},
): Promise<ManualSyncResult> {
  const mode = options.mode ?? "check";
  const result: ManualSyncResult = {
    ...emptySyncResult(),
    accountsLinked: 0,
    plaidAccountCount: 0,
    accountLinkErrors: [],
    refreshRequested: false,
    refreshNote: null,
    plaidLastSuccessfulUpdate: null,
  };

  let accessToken: string;
  let client: ReturnType<typeof getPlaidClient>;
  try {
    accessToken = decryptSecret(item.access_token_encrypted);
    client = getPlaidClient();
  } catch (e) {
    const message = plaidErrorMessage(e, "Plaid sync failed");
    result.errors.push(message);
    try {
      await markPlaidItemSyncError(supabase, item, message);
    } catch {
      // Best-effort status write.
    }
    return result;
  }

  async function linkAccounts(): Promise<string[]> {
    try {
      const linked = await ensureLocalAccountsForItem(supabase, {
        budgetId: item.budget_id,
        userId: item.created_by,
        itemRowId: item.id,
        accessToken,
        institutionName: item.institution_name || "Linked bank",
      });
      result.accountsLinked = linked.linked;
      result.plaidAccountCount = linked.plaidAccountCount;
      result.accountLinkErrors = linked.errors;
      return linked.newlyLinked;
    } catch (e) {
      // Still attempt sync with whatever accounts are already mapped.
      result.accountLinkErrors.push(
        plaidErrorMessage(e, "Could not refresh linked accounts."),
      );
      return [];
    }
  }

  async function pullTransactions(): Promise<void> {
    if (mode === "quick") {
      const first = await syncPlaidItem(supabase, item);
      if (first.skippedUnmapped === 0) {
        mergeSyncResults(result, first);
        return;
      }
      // A new account appeared at the bank. Link it, then read again; the
      // cursor did not move, so the second pass includes what was skipped.
      first.skippedUnmapped = 0;
      mergeSyncResults(result, first);
      await readAfterLinking(await linkAccounts());
      return;
    }
    const newlyLinked = await linkAccounts();
    if (mode === "full") {
      mergeSyncResults(result, await syncPlaidItem(supabase, item, { resetCursor: true }));
      return;
    }
    await readAfterLinking(newlyLinked);
  }

  /** A newly linked account needs its past too, not only what comes next. */
  async function readAfterLinking(newlyLinked: string[]): Promise<void> {
    if (newlyLinked.length > 0 && item.sync_cursor) {
      mergeSyncResults(
        result,
        await syncPlaidItem(supabase, item, { backfillAccounts: newlyLinked }),
      );
    }
    mergeSyncResults(result, await syncPlaidItem(supabase, item));
  }

  async function readBankStatus(): Promise<void> {
    try {
      const { data } = await client.itemGet({ access_token: accessToken });
      result.plaidLastSuccessfulUpdate =
        data.status?.transactions?.last_successful_update ?? null;
      await repairWebhook(client, accessToken, data.item.webhook);
    } catch {
      // Diagnostic only.
    }
  }

  async function requestBankRefresh(): Promise<void> {
    try {
      await client.transactionsRefresh({ access_token: accessToken });
      result.refreshRequested = true;
    } catch (e) {
      const code = plaidErrorCode(e);
      // Transactions Refresh is an optional Plaid add-on; missing access is fine.
      if (
        code &&
        /PRODUCT_NOT_ENABLED|INVALID_PRODUCT|ADDITIONAL_CONSENT_REQUIRED|PRODUCTS_NOT_SUPPORTED/i.test(
          code,
        )
      ) {
        result.refreshNote =
          "On-demand bank refresh isn’t enabled on this Plaid account; synced whatever Plaid already has.";
      } else if (code) {
        result.refreshNote = plaidErrorMessage(e, "Could not request a bank refresh.");
      }
    }
  }

  await Promise.all([
    pullTransactions(),
    requestBankRefresh(),
    mode === "quick" ? undefined : readBankStatus(),
  ]);

  // Account mapping failures are the usual reason Sync looks “successful” with
  // large skippedUnmapped counts — surface them as sync errors.
  if (result.skippedUnmapped > 0 && result.accountsLinked === 0) {
    const detail =
      result.accountLinkErrors[0] ||
      (result.plaidAccountCount === 0
        ? "Plaid returned no accounts for this connection."
        : "Could not link any Plaid accounts into this budget.");
    result.errors.push(detail);
  } else if (result.accountLinkErrors.length && result.inserted === 0) {
    result.errors.push(result.accountLinkErrors[0]!);
  }

  return result;
}

/** User-facing Settings notice after Sync now. */
export function formatManualSyncNotice(result: ManualSyncResult): string {
  if (result.errors.length) {
    const parts = [result.errors[0] || "Sync finished with errors."];
    if (result.skippedUnmapped > 0) {
      parts.push(
        `${result.skippedUnmapped} transaction${result.skippedUnmapped === 1 ? "" : "s"} could not be imported until accounts are linked.`,
      );
    }
    if (result.refreshNote) parts.push(result.refreshNote);
    return parts.join(" ");
  }

  const parts: string[] = [];
  if (result.inserted > 0) {
    parts.push(
      `Imported ${result.inserted} transaction${result.inserted === 1 ? "" : "s"}` +
        (result.pendingImported
          ? ` (${result.pendingImported} pending)`
          : ""),
    );
  } else if (result.updated > 0) {
    parts.push(
      `Updated ${result.updated} existing transaction${result.updated === 1 ? "" : "s"}; no new ones.`,
    );
  } else {
    parts.push("You’re up to date.");
  }

  if (result.skippedUnmapped > 0) {
    parts.push(
      `${result.skippedUnmapped} were skipped because their bank account isn’t linked in this budget.`,
    );
  }

  if (result.refreshRequested) {
    parts.push("Your bank is checking for anything newer; it will appear on its own.");
  }

  return parts.join(" ");
}

/** Build the default local account name for a Plaid account. */
export function plaidAccountDisplayName(
  account: {
    name?: string | null;
    official_name?: string | null;
    type?: string | null;
    subtype?: string | null;
    mask?: string | null;
  },
  institutionName: string,
): string {
  const raw =
    account.name ||
    account.official_name ||
    `${institutionName} ${account.subtype || account.type || "account"}${
      account.mask ? ` ·${account.mask}` : ""
    }`;
  return raw.slice(0, 80);
}

/**
 * Prefer an existing unmapped local account when Plaid reconnects or mappings
 * were deleted (unique account names would otherwise block re-create).
 */
export function pickReusableLocalAccount(
  localAccounts: Array<{ id: string; name: string; account_type: string }>,
  mappedAccountIds: Set<string>,
  opts: { name: string; accountType: string; mask?: string | null },
): string | null {
  const wantName = opts.name.trim().toLowerCase();
  const unmapped = localAccounts.filter((a) => !mappedAccountIds.has(a.id));

  const exact = unmapped.find((a) => a.name.trim().toLowerCase() === wantName);
  if (exact) return exact.id;

  const mask = opts.mask?.replace(/\D/g, "");
  if (mask) {
    const byMask = unmapped.find((a) => a.name.includes(mask));
    if (byMask) return byMask.id;
  }

  const sameType = unmapped.filter((a) => a.account_type === opts.accountType);
  if (sameType.length === 1) return sameType[0]!.id;

  // Last resort: already-mapped account with the exact same name (remap).
  const mappedExact = localAccounts.find(
    (a) => a.name.trim().toLowerCase() === wantName,
  );
  return mappedExact?.id ?? null;
}

export async function ensureLocalAccountsForItem(
  supabase: SupabaseClient,
  args: {
    budgetId: string;
    userId: string;
    itemRowId: string;
    accessToken: string;
    institutionName: string;
  },
): Promise<EnsureAccountsResult> {
  const client = getPlaidClient();
  const accountsRes = await client.accountsGet({ access_token: args.accessToken });
  const plaidAccounts = accountsRes.data.accounts ?? [];
  const result: EnsureAccountsResult = {
    linked: 0,
    newlyLinked: [],
    plaidAccountCount: plaidAccounts.length,
    errors: [],
  };

  if (plaidAccounts.length === 0) {
    result.errors.push("Plaid returned no accounts for this connection.");
    return result;
  }

  const { data: localAccounts, error: localErr } = await supabase
    .from("accounts")
    .select("id,name,account_type")
    .eq("budget_id", args.budgetId);
  if (localErr) {
    result.errors.push(localErr.message);
    return result;
  }

  const { data: existingMaps, error: mapErr } = await supabase
    .from("plaid_accounts")
    .select("id,plaid_account_id,account_id,plaid_item_id")
    .eq("budget_id", args.budgetId);
  if (mapErr) {
    result.errors.push(mapErr.message);
    return result;
  }

  const mapByPlaidId = new Map(
    (existingMaps ?? []).map((m) => [
      m.plaid_account_id as string,
      m.account_id as string,
    ]),
  );
  const alreadyOnThisItem = new Set(
    (existingMaps ?? [])
      .filter((m) => m.plaid_item_id === args.itemRowId)
      .map((m) => m.plaid_account_id as string),
  );
  const mappedAccountIds = new Set(
    (existingMaps ?? []).map((m) => m.account_id as string),
  );
  const locals = (localAccounts ?? []).map((a) => ({
    id: a.id as string,
    name: a.name as string,
    account_type: a.account_type as string,
  }));

  const { data: maxSort } = await supabase
    .from("accounts")
    .select("sort_order")
    .eq("budget_id", args.budgetId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  let nextSortOrder = Number(maxSort?.sort_order ?? -1) + 1;

  for (const account of plaidAccounts) {
    if (alreadyOnThisItem.has(account.account_id)) {
      result.linked += 1;
      continue;
    }
    const accountType = mapPlaidAccountType(account.type, account.subtype);
    const name = plaidAccountDisplayName(account, args.institutionName);
    let accountId = mapByPlaidId.get(account.account_id);

    if (!accountId) {
      accountId =
        pickReusableLocalAccount(locals, mappedAccountIds, {
          name,
          accountType,
          mask: account.mask,
        }) ?? undefined;
    }

    if (!accountId) {
      const baseRow = {
        user_id: args.userId,
        budget_id: args.budgetId,
        name,
        account_type: accountType,
        currency: (account.balances.iso_currency_code || "USD").toUpperCase(),
      };

      let created: { id: string } | null = null;
      let error: { message: string; code?: string } | null = null;
      ({ data: created, error } = await supabase
        .from("accounts")
        .insert({
          ...baseRow,
          include_in_total: true,
          sort_order: nextSortOrder,
        })
        .select("id")
        .single());

      if (error && /include_in_total|sort_order|schema cache|column/i.test(error.message)) {
        ({ data: created, error } = await supabase
          .from("accounts")
          .insert(baseRow)
          .select("id")
          .single());
      }

      // Name already taken: reuse that local account instead of failing open.
      if (error && /duplicate|unique/i.test(error.message)) {
        const reused = pickReusableLocalAccount(locals, new Set(), {
          name,
          accountType,
          mask: account.mask,
        });
        if (reused) {
          accountId = reused;
          error = null;
        } else {
          const suffixName = `${name.slice(0, 60)} (${account.account_id.slice(-6)})`;
          ({ data: created, error } = await supabase
            .from("accounts")
            .insert({
              ...baseRow,
              name: suffixName,
              include_in_total: true,
              sort_order: nextSortOrder,
            })
            .select("id")
            .single());
        }
      }

      if (!accountId && created?.id) {
        accountId = created.id;
        locals.push({ id: created.id, name: baseRow.name, account_type: accountType });
        nextSortOrder += 1;
      }

      if (!accountId) {
        result.errors.push(
          `Could not create account “${name}”: ${error?.message || "unknown error"}`,
        );
        continue;
      }
    }

    const { error: upsertErr } = await supabase.from("plaid_accounts").upsert(
      {
        budget_id: args.budgetId,
        plaid_item_id: args.itemRowId,
        plaid_account_id: account.account_id,
        account_id: accountId,
      },
      { onConflict: "budget_id,plaid_account_id" },
    );
    if (upsertErr) {
      // unique(account_id) can block if this local account is already mapped to
      // a different Plaid account — clear the stale map and retry once.
      if (/duplicate|unique/i.test(upsertErr.message)) {
        await supabase
          .from("plaid_accounts")
          .delete()
          .eq("budget_id", args.budgetId)
          .eq("account_id", accountId)
          .neq("plaid_account_id", account.account_id);
        const { error: retryErr } = await supabase.from("plaid_accounts").upsert(
          {
            budget_id: args.budgetId,
            plaid_item_id: args.itemRowId,
            plaid_account_id: account.account_id,
            account_id: accountId,
          },
          { onConflict: "budget_id,plaid_account_id" },
        );
        if (retryErr) {
          result.errors.push(
            `Could not link “${name}”: ${retryErr.message}`,
          );
          continue;
        }
      } else {
        result.errors.push(`Could not link “${name}”: ${upsertErr.message}`);
        continue;
      }
    }

    mapByPlaidId.set(account.account_id, accountId);
    mappedAccountIds.add(accountId);
    result.linked += 1;
    result.newlyLinked.push(account.account_id);
  }

  if (result.linked === 0 && result.errors.length === 0) {
    result.errors.push("Could not link any Plaid accounts into this budget.");
  }

  return result;
}

export type SyncRunSource = "teller" | "plaid" | "cron" | "manual" | "catchup";

export type SyncAllOptions = {
  source?: SyncRunSource;
  /** Extra attempts after the first failure (default 1 → two tries total). */
  retries?: number;
  /** Limit to one budget (catch-up). */
  budgetId?: string;
  /** Limit to specific item ids. */
  itemIds?: string[];
};

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function syncPlaidItemWithRetry(
  supabase: SupabaseClient,
  item: ItemRow,
  retries: number,
): Promise<SyncResult> {
  let attempt = 0;
  let result = await syncPlaidItem(supabase, item);
  while (result.errors.length > 0 && attempt < retries) {
    attempt += 1;
    await sleep(500 * attempt);
    result = await syncPlaidItem(supabase, item);
  }
  return result;
}

export async function syncAllActivePlaidItems(
  supabase: SupabaseClient,
  options: SyncAllOptions = {},
): Promise<{ runs: number; inserted: number; updated: number; removed: number; errors: string[] }> {
  const source = options.source ?? "cron";
  const retries = options.retries ?? 1;

  let query = supabase
    .from("plaid_items")
    .select("id,budget_id,access_token_encrypted,sync_cursor,created_by,status")
    .neq("status", "disconnected");
  if (options.budgetId) query = query.eq("budget_id", options.budgetId);
  if (options.itemIds?.length) query = query.in("id", options.itemIds);

  const { data: items, error } = await query;
  if (error) throw new Error(error.message);

  let inserted = 0;
  let updated = 0;
  let removed = 0;
  const errors: string[] = [];
  let runs = 0;

  await mapWithLimit(items ?? [], PARALLEL_ITEMS, async (item) => {
    runs += 1;
    const started = new Date().toISOString();

    // Record the attempt immediately so a crash still leaves a trail.
    const { data: runRow } = await supabase
      .from("sync_runs")
      .insert({
        budget_id: item.budget_id,
        plaid_item_id: item.id,
        source,
        started_at: started,
        finished_at: null,
        inserted: 0,
        updated: 0,
        errors: null,
      })
      .select("id")
      .maybeSingle();

    const result = await syncPlaidItemWithRetry(supabase, item, retries);
    if (source === "cron" && result.errors.length === 0) {
      try {
        const client = getPlaidClient();
        const accessToken = decryptSecret(item.access_token_encrypted);
        const { data } = await client.itemGet({ access_token: accessToken });
        await repairWebhook(client, accessToken, data.item.webhook);
      } catch {
        // Tomorrow's run tries again; the sync itself succeeded.
      }
    }
    inserted += result.inserted;
    updated += result.updated;
    removed += result.removed;
    if (result.errors.length) {
      errors.push(`[${item.id}] ${result.errors.join("; ")}`);
    }

    const finished = {
      finished_at: new Date().toISOString(),
      inserted: result.inserted,
      updated: result.updated,
      errors: result.errors.length ? result.errors.join("\n").slice(0, 4000) : null,
    };

    if (runRow?.id) {
      await supabase.from("sync_runs").update(finished).eq("id", runRow.id);
    } else {
      await supabase.from("sync_runs").insert({
        budget_id: item.budget_id,
        plaid_item_id: item.id,
        source,
        started_at: started,
        ...finished,
      });
    }
  });

  return { runs, inserted, updated, removed, errors };
}

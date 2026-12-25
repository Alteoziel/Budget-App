import { createServiceClient } from "@/lib/supabase/admin";
import { plaidConfigured } from "@/lib/plaid/client";
import {
  blocksOpenSync,
  formatOpenSyncNotice,
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  type RecentRun,
} from "@/lib/plaid/open-sync";
import {
  formatManualSyncNotice,
  manualSyncPlaidItem,
  syncAllActivePlaidItems,
  type ManualSyncResult,
} from "@/lib/plaid/sync";

export {
  formatOpenSyncNotice,
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
} from "@/lib/plaid/open-sync";

export type ForceSyncPlaidResult = {
  skipped: boolean;
  reason?: string;
  runs?: number;
  inserted?: number;
  updated?: number;
  removed?: number;
  errors?: string[];
  /** The bank was asked for newer data, so a follow-up is worthwhile. */
  refreshRequested?: boolean;
  /** Short user-facing status for the open-app toast. */
  notice?: string;
};

/** A follow-up is only valid shortly after the sync it follows. */
const FOLLOW_UP_WINDOW_MS = 5 * 60 * 1000;

/**
 * Pull what changed at every connected bank, for opening or returning to the
 * app. Skips when a sync already started within PLAID_OPEN_SYNC_DEBOUNCE_MS.
 *
 * `followUp` is the second look a few seconds later, once the bank has had
 * time to answer the refresh request. It only reads; it asks for no refresh.
 */
export async function forceSyncPlaidForBudget(
  budgetId: string,
  options: { followUp?: boolean } = {},
): Promise<ForceSyncPlaidResult> {
  if (!budgetId) {
    return {
      skipped: true,
      reason: "No budget",
      notice: formatOpenSyncNotice({ skipped: true, reason: "No budget" }),
    };
  }
  if (!plaidConfigured()) {
    return {
      skipped: true,
      reason: "Plaid not configured",
      notice: formatOpenSyncNotice({ skipped: true, reason: "Plaid not configured" }),
    };
  }

  try {
    const supabase = createServiceClient();

    const { data: recentRuns, error: recentError } = await supabase
      .from("sync_runs")
      .select("started_at,finished_at,errors,source")
      .eq("budget_id", budgetId)
      .gte("started_at", new Date(Date.now() - PLAID_OPEN_SYNC_DEBOUNCE_MS).toISOString())
      .order("started_at", { ascending: false })
      .limit(50);
    const recent = (recentRuns ?? []) as RecentRun[];
    if (recentError) {
      console.error("[plaid-open-sync] recent check failed", recentError.message);
      return {
        skipped: true,
        reason: recentError.message,
        notice: formatOpenSyncNotice({ skipped: true, reason: recentError.message }),
      };
    }
    if (options.followUp) {
      // One follow-up per sync, and only while that sync is recent.
      const latest = recent[0];
      const allowed =
        latest != null &&
        latest.source !== "catchup" &&
        Date.now() - Date.parse(latest.started_at) < FOLLOW_UP_WINDOW_MS;
      if (!allowed) return { skipped: true, reason: "Nothing to follow up" };
      const pulled = await syncAllActivePlaidItems(supabase, {
        source: "catchup",
        budgetId,
        retries: 0,
      });
      return { skipped: false, ...pulled, notice: formatOpenSyncNotice(pulled) };
    }
    if (recent.some((run) => blocksOpenSync(run))) {
      return {
        skipped: true,
        reason: "Recent sync already in progress or finished",
        notice: formatOpenSyncNotice({
          skipped: true,
          reason: "Recent sync already in progress or finished",
        }),
      };
    }

    const { data: items, error: itemsError } = await supabase
      .from("plaid_items")
      .select(
        "id,budget_id,access_token_encrypted,sync_cursor,created_by,status,institution_name",
      )
      .eq("budget_id", budgetId)
      .neq("status", "disconnected");
    if (itemsError) {
      console.error("[plaid-open-sync] items load failed", itemsError.message);
      return {
        skipped: true,
        reason: itemsError.message,
        notice: formatOpenSyncNotice({ skipped: true, reason: itemsError.message }),
      };
    }

    if (!items?.length) {
      return {
        skipped: true,
        reason: "No bank connections",
        notice: formatOpenSyncNotice({
          skipped: true,
          reason: "No bank connections",
        }),
      };
    }

    console.info("[plaid-open-sync] forcing manual sync", {
      budgetId,
      count: items.length,
    });

    let inserted = 0;
    let updated = 0;
    let removed = 0;
    let runs = 0;
    const errors: string[] = [];
    const notices: string[] = [];

    let refreshRequested = false;

    await Promise.all(
      items.map(async (item) => {
        runs += 1;
        // Record the start first, so opening the app on a second device while
        // this one is still syncing doesn't start another sync.
        const start = {
          budget_id: budgetId,
          plaid_item_id: item.id,
          started_at: new Date().toISOString(),
        };
        let run = await supabase
          .from("sync_runs")
          .insert({ ...start, source: "open" })
          .select("id")
          .maybeSingle();
        // The "open" source needs its migration; without it, still keep a record.
        if (run.error) {
          run = await supabase
            .from("sync_runs")
            .insert({ ...start, source: "manual" })
            .select("id")
            .maybeSingle();
        }

        const result: ManualSyncResult = await manualSyncPlaidItem(supabase, item, {
          mode: "quick",
        });
        inserted += result.inserted;
        updated += result.updated;
        removed += result.removed;
        refreshRequested ||= result.refreshRequested;
        if (result.errors.length) {
          errors.push(`${item.institution_name || "Bank"}: ${result.errors.join("; ")}`);
        } else {
          notices.push(formatManualSyncNotice(result));
        }

        if (run.data?.id) {
          await supabase
            .from("sync_runs")
            .update({
              finished_at: new Date().toISOString(),
              inserted: result.inserted,
              updated: result.updated,
              errors: result.errors.length
                ? result.errors.join("\n").slice(0, 4000)
                : null,
            })
            .eq("id", run.data.id);
        }
      }),
    );

    const summary = {
      skipped: false as const,
      runs,
      inserted,
      updated,
      removed,
      errors,
      refreshRequested,
      notice: formatOpenSyncNotice({ inserted, updated, errors }),
    };

    console.info("[plaid-open-sync] done", {
      budgetId,
      runs,
      inserted,
      updated,
      errors: errors.length,
    });

    // Prefer the compact toast notice; keep a longer trail in logs only.
    if (notices.length) {
      console.info("[plaid-open-sync] detail", notices.join(" | "));
    }

    return summary;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Open sync failed";
    console.error("[plaid-open-sync] fatal", message);
    return {
      skipped: true,
      reason: message,
      notice: formatOpenSyncNotice({ skipped: true, reason: message }),
    };
  }
}

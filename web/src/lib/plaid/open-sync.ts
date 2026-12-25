/**
 * Client-safe open-app bank sync helpers (no server-only imports).
 */

/**
 * Open-app / resume auto-sync cooldown. Skip automatic bank syncs when a
 * sync already started within the last hour (manual Sync now is unaffected).
 */
export const PLAID_OPEN_SYNC_DEBOUNCE_MS = 60 * 60 * 1000;

/** Wait this long after a sync that failed or never finished. */
export const PLAID_RETRY_AFTER_MS = 5 * 60 * 1000;

export type RecentRun = {
  started_at: string;
  finished_at: string | null;
  errors: string | null;
  source: string;
};

/** Whether a recent sync means opening the app should not start another. */
export function blocksOpenSync(run: RecentRun, nowMs = Date.now()): boolean {
  const age = nowMs - Date.parse(run.started_at);
  const succeeded = run.finished_at != null && !run.errors;
  return age < (succeeded ? PLAID_OPEN_SYNC_DEBOUNCE_MS : PLAID_RETRY_AFTER_MS);
}

/** Compact status line for the open-app bank sync toast. */
export function formatOpenSyncNotice(input: {
  skipped?: boolean;
  reason?: string;
  inserted?: number;
  updated?: number;
  errors?: string[];
}): string {
  if (input.skipped) {
    if (input.reason === "No bank connections") return "No bank linked yet";
    if (input.reason === "Recent sync already in progress or finished") {
      return "Bank already synced";
    }
    return "Bank sync skipped";
  }
  if (input.errors?.length) {
    return input.errors[0] || "Bank sync finished with errors";
  }
  const inserted = input.inserted ?? 0;
  const updated = input.updated ?? 0;
  if (inserted > 0) {
    return `Imported ${inserted} new transaction${inserted === 1 ? "" : "s"}`;
  }
  if (updated > 0) {
    return `Updated ${updated} transaction${updated === 1 ? "" : "s"}`;
  }
  return "Bank is up to date";
}

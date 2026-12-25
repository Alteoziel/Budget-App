"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useNotifyBudgetChange } from "@/components/BudgetRealtimeProvider";
import { syncPlaidOnOpenAction } from "@/lib/actions";
import {
  PLAID_OPEN_SYNC_DEBOUNCE_MS,
  PLAID_RETRY_AFTER_MS,
} from "@/lib/plaid/open-sync";

type SyncStatus = "idle" | "syncing" | "done" | "error";

const CLIENT_DEBOUNCE_KEY = "alte-plaid-open-sync-at";
/** Fired after "Sync now" so the same follow-up runs. */
const FOLLOW_UP_EVENT = "alte:bank-follow-up";
/** Banks usually answer a refresh request within this time. */
const FOLLOW_UP_DELAY_MS = 15_000;

/** Render once after a sync that asked the bank for newer data. */
export function RequestBankFollowUp() {
  useEffect(() => {
    window.dispatchEvent(new Event(FOLLOW_UP_EVENT));
  }, []);
  return null;
}

function readLastClientSyncAt(budgetId: string): number {
  try {
    const raw = localStorage.getItem(`${CLIENT_DEBOUNCE_KEY}:${budgetId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLastClientSyncAt(budgetId: string, at: number) {
  try {
    const key = `${CLIENT_DEBOUNCE_KEY}:${budgetId}`;
    if (at <= 0) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, String(at));
  } catch {
    // Ignore quota / private-mode failures.
  }
}

/**
 * Syncs the bank when the app opens or returns to the foreground, unless a sync
 * ran in the last hour, then looks once more after the bank has had time to
 * deliver anything newer.
 */
export function BankSyncOnOpen({
  budgetId,
  enabled,
}: {
  budgetId: string;
  enabled: boolean;
}) {
  const router = useRouter();
  const notifyChange = useNotifyBudgetChange();
  const [status, setStatus] = useState<SyncStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const inFlight = useRef(false);
  const hideTimer = useRef<number | null>(null);
  const followUpTimer = useRef<number | null>(null);

  const scheduleFollowUp = useCallback(() => {
    if (followUpTimer.current != null) window.clearTimeout(followUpTimer.current);
    followUpTimer.current = window.setTimeout(async () => {
      followUpTimer.current = null;
      try {
        const result = await syncPlaidOnOpenAction(true);
        if (!result.inserted) return;
        notifyChange();
        router.refresh();
        setStatus("done");
        setMessage(result.notice ?? null);
        hideTimer.current = window.setTimeout(() => {
          setStatus("idle");
          setMessage(null);
        }, 4200);
      } catch {
        // Silent: the bank also notifies the server on its own.
      }
    }, FOLLOW_UP_DELAY_MS);
  }, [notifyChange, router]);

  useEffect(() => {
    window.addEventListener(FOLLOW_UP_EVENT, scheduleFollowUp);
    return () => {
      window.removeEventListener(FOLLOW_UP_EVENT, scheduleFollowUp);
      if (followUpTimer.current != null) window.clearTimeout(followUpTimer.current);
    };
  }, [scheduleFollowUp]);

  const runSync = useCallback(
    async (reason: "mount" | "resume") => {
      if (!enabled || !budgetId || inFlight.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      const now = Date.now();
      const last = readLastClientSyncAt(budgetId);
      if (now - last < PLAID_OPEN_SYNC_DEBOUNCE_MS) return;

      inFlight.current = true;
      // Stamp before the request so remounts don’t double-fire. Cleared on
      // error so a failed auto-sync can retry before the hour is up.
      writeLastClientSyncAt(budgetId, now);
      setStatus("syncing");
      setMessage(reason === "resume" ? "Refreshing bank…" : "Syncing with bank…");

      if (hideTimer.current != null) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }

      try {
        const result = await syncPlaidOnOpenAction();
        const notice = result.notice || "Bank sync finished";
        setMessage(notice);

        // "Already synced" and "no bank" are not worth interrupting anyone for.
        if (result.skipped && !result.errors?.length) {
          setStatus("idle");
          setMessage(null);
          return;
        }

        if (result.errors?.length) {
          // Try again after a few minutes instead of waiting out the hour.
          writeLastClientSyncAt(
            budgetId,
            now - PLAID_OPEN_SYNC_DEBOUNCE_MS + PLAID_RETRY_AFTER_MS,
          );
          setStatus("error");
        } else {
          setStatus("done");
        }

        if (result.refreshRequested) scheduleFollowUp();
        // The action's response already redrew this screen if anything changed;
        // tell other open devices.
        if (result.inserted || result.updated) notifyChange();
      } catch {
        writeLastClientSyncAt(budgetId, 0);
        setStatus("error");
        setMessage("Couldn’t reach the bank just now");
      } finally {
        inFlight.current = false;
        hideTimer.current = window.setTimeout(() => {
          setStatus("idle");
          setMessage(null);
          hideTimer.current = null;
        }, 4200);
      }
    },
    [budgetId, enabled, notifyChange, scheduleFollowUp],
  );

  useEffect(() => {
    // Defer so the effect itself doesn’t synchronously setState (lint + paint).
    const bootTimer = window.setTimeout(() => {
      void runSync("mount");
    }, 0);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void runSync("resume");
      }
    };
    const onFocus = () => {
      void runSync("resume");
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(bootTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      if (hideTimer.current != null) {
        window.clearTimeout(hideTimer.current);
      }
    };
  }, [runSync]);

  if (status === "idle" || !message) return null;

  const tone =
    status === "error"
      ? "border-coral-400/40 bg-coral-400/15 text-coral-700"
      : status === "syncing"
        ? "border-moss-400/35 bg-moss-500/10 text-ink-800"
        : "border-moss-400/40 bg-moss-500/15 text-ink-900";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 lg:bottom-6"
      role="status"
      aria-live="polite"
    >
      <div
        className={`animate-rise max-w-sm rounded-2xl border px-3.5 py-2.5 text-center text-xs font-bold shadow-soft backdrop-blur-sm ${tone}`}
      >
        {status === "syncing" ? (
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-moss-500"
              aria-hidden
            />
            {message}
          </span>
        ) : (
          message
        )}
      </div>
    </div>
  );
}

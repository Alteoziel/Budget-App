"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  enqueueOutboxItem,
  listOutbox,
  readOfflineSnapshot,
  removeOutboxItem,
  saveOfflineSnapshot,
} from "@/lib/offline/db";
import type { OfflineOutboxItem, OfflineSnapshot } from "@/lib/offline/types";
import { REAUTH_INTERVAL_MS } from "@/lib/auth/reauth";

const OFFLINE_COPY_DELAY_MS = 5_000;
const OFFLINE_COPY_MAX_AGE_MS = 5 * 60_000;

type OfflineContextValue = {
  online: boolean;
  snapshot: OfflineSnapshot | null;
  outboxCount: number;
  refreshSnapshot: () => Promise<void>;
  queueTransaction: (
    payload: OfflineOutboxItem["payload"],
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  flushOutbox: () => Promise<{ applied: number; failed: number }>;
};

const OfflineContext = createContext<OfflineContextValue | null>(null);

function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

function getOnlineServerSnapshot() {
  return true;
}

export function OfflineProvider({
  userId,
  budgetId,
  children,
}: {
  userId: string;
  budgetId: string;
  children: React.ReactNode;
}) {
  const online = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getOnlineServerSnapshot,
  );
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [outboxCount, setOutboxCount] = useState(0);
  const lastRefreshAt = useRef(0);

  const refreshOutboxCount = useCallback(async () => {
    try {
      const items = await listOutbox(userId, budgetId);
      setOutboxCount(items.length);
    } catch {
      setOutboxCount(0);
    }
  }, [budgetId, userId]);

  const readCurrentSnapshot = useCallback(async () => {
    const local = await readOfflineSnapshot(userId, budgetId);
    if (
      !local ||
      local.ownerUserId !== userId ||
      local.budget.id !== budgetId ||
      !Number.isFinite(Date.parse(local.reauthExpiresAt)) ||
      Date.now() >= Date.parse(local.reauthExpiresAt) ||
      Date.now() - Date.parse(local.savedAt) >= REAUTH_INTERVAL_MS
    ) {
      return null;
    }
    return local;
  }, [budgetId, userId]);

  const refreshSnapshot = useCallback(async () => {
    if (!navigator.onLine) {
      const local = await readCurrentSnapshot();
      setSnapshot(local);
      return;
    }
    lastRefreshAt.current = Date.now();
    try {
      const response = await fetch("/api/offline/snapshot", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const local = await readCurrentSnapshot();
        setSnapshot(local);
        return;
      }
      const data = (await response.json()) as OfflineSnapshot;
      await saveOfflineSnapshot(data);
      setSnapshot(data);
    } catch {
      const local = await readCurrentSnapshot();
      setSnapshot(local);
    }
  }, [readCurrentSnapshot]);

  const flushOutbox = useCallback(async () => {
    if (!navigator.onLine) return { applied: 0, failed: 0 };
    const items = await listOutbox(userId, budgetId);
    if (!items.length) return { applied: 0, failed: 0 };

    const response = await fetch("/api/offline/sync", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    if (!response.ok) return { applied: 0, failed: items.length };

    const result = (await response.json()) as {
      applied?: string[];
      failed?: Array<{ id: string; error: string }>;
    };

    for (const id of result.applied ?? []) {
      await removeOutboxItem(id);
    }
    await refreshOutboxCount();
    if ((result.applied ?? []).length) {
      await refreshSnapshot();
    }
    return {
      applied: result.applied?.length ?? 0,
      failed: result.failed?.length ?? 0,
    };
  }, [budgetId, refreshOutboxCount, refreshSnapshot, userId]);

  const queueTransaction = useCallback(
    async (payload: OfflineOutboxItem["payload"]) => {
      try {
        await enqueueOutboxItem({
          ownerUserId: userId,
          budgetId,
          kind: "create_transaction",
          payload,
        });
        await refreshOutboxCount();
        return { ok: true as const };
      } catch {
        return {
          ok: false as const,
          error: "Could not save this offline. Try again when you’re online.",
        };
      }
    },
    [budgetId, refreshOutboxCount, userId],
  );

  useEffect(() => {
    let cancelled = false;
    const boot = window.setTimeout(() => {
      void (async () => {
        const local = await readCurrentSnapshot();
        if (cancelled) return;
        setSnapshot(local);
        await refreshOutboxCount();
        if (!navigator.onLine || cancelled) return;
        await flushOutbox();
      })();
    }, 0);
    // The offline copy costs as much as loading two screens, so it waits until
    // the screen the user actually asked for has finished loading.
    const idle = window.setTimeout(() => {
      if (cancelled || !navigator.onLine) return;
      void refreshSnapshot();
      // Warm the Offline page in the service-worker page cache.
      void fetch("/offline", {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      }).catch(() => {});
    }, OFFLINE_COPY_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(boot);
      window.clearTimeout(idle);
    };
  }, [flushOutbox, readCurrentSnapshot, refreshOutboxCount, refreshSnapshot]);

  // Coming back online: send queued changes and update the offline copy.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    void flushOutbox();
    void refreshSnapshot();
  }, [online, flushOutbox, refreshSnapshot]);

  // Refresh the local cache after normal navigations while online.
  useEffect(() => {
    if (!online) return;
    const onFocus = () => {
      if (Date.now() - lastRefreshAt.current < OFFLINE_COPY_MAX_AGE_MS) return;
      void refreshSnapshot();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [online, refreshSnapshot]);

  const value = useMemo(
    () => ({
      online,
      snapshot,
      outboxCount,
      refreshSnapshot,
      queueTransaction,
      flushOutbox,
    }),
    [online, snapshot, outboxCount, refreshSnapshot, queueTransaction, flushOutbox],
  );

  return (
    <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>
  );
}

export function useOffline() {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error("useOffline must be used within OfflineProvider");
  }
  return ctx;
}

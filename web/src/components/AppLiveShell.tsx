"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { BankSyncOnOpen } from "@/components/BankSyncOnOpen";
import { BudgetRealtimeProvider } from "@/components/BudgetRealtimeProvider";

const STALE_AFTER_MS = 30_000;

/**
 * The service worker opens the app from a saved copy of the page, which can be
 * days old, and a phone can keep the app asleep for hours and miss live
 * updates. In both cases, load current numbers when the user is looking.
 */
function StaleScreenRefresh({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();
  const freshAt = useRef(0);
  useEffect(() => {
    freshAt.current = Math.max(freshAt.current, renderedAt);
    const refreshIfStale = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - freshAt.current < STALE_AFTER_MS) return;
      freshAt.current = Date.now();
      router.refresh();
    };
    refreshIfStale();
    document.addEventListener("visibilitychange", refreshIfStale);
    window.addEventListener("focus", refreshIfStale);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfStale);
      window.removeEventListener("focus", refreshIfStale);
    };
  }, [renderedAt, router]);
  return null;
}

/** Wraps authenticated chrome so header presence + page live refresh share one channel. */
export function AppLiveShell({
  budgetId,
  userId,
  displayName,
  bankSyncOnOpen = false,
  renderedAt,
  children,
}: {
  budgetId?: string | null;
  userId?: string | null;
  displayName?: string | null;
  /** When true, open/resume syncs the bank. */
  bankSyncOnOpen?: boolean;
  renderedAt: number;
  children: React.ReactNode;
}) {
  if (!budgetId || !userId) {
    return <>{children}</>;
  }

  return (
    <BudgetRealtimeProvider
      budgetId={budgetId}
      userId={userId}
      displayName={displayName || "You"}
    >
      <StaleScreenRefresh renderedAt={renderedAt} />
      {bankSyncOnOpen ? (
        <BankSyncOnOpen budgetId={budgetId} enabled />
      ) : null}
      {children}
    </BudgetRealtimeProvider>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { BankSyncOnOpen } from "@/components/BankSyncOnOpen";
import { BudgetRealtimeProvider } from "@/components/BudgetRealtimeProvider";

const STALE_AFTER_MS = 30_000;

/**
 * The service worker opens the app from a saved copy of the page, which can be
 * days old. Load current numbers right after that copy is on screen.
 */
function StaleScreenRefresh({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    if (Date.now() - renderedAt > STALE_AFTER_MS) router.refresh();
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

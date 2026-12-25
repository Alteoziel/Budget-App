"use client";

import { useBudgetRealtime } from "@/components/BudgetRealtimeProvider";

export function CollaboratorsBadge() {
  const { peers, live } = useBudgetRealtime();

  if (!live || peers.length === 0) return null;

  return (
    <p className="truncate text-xs font-semibold text-ink-500">
      {peers.map((peer) => peer.displayName).join(", ")} here now
    </p>
  );
}

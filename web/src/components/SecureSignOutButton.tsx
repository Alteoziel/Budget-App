"use client";

import { useTransition } from "react";
import { signOutAction } from "@/lib/actions";
import { purgePrivateOfflineData } from "@/lib/offline/db";

export function SecureSignOutButton() {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          try {
            await purgePrivateOfflineData();
          } finally {
            await signOutAction();
          }
        });
      }}
      className="card-surface min-h-12 w-full rounded-2xl text-sm font-semibold text-coral-600 disabled:opacity-60"
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}

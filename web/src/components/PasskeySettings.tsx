"use client";

import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";

export type PasskeyRow = {
  id: string;
  friendly_name?: string | null;
  created_at: string;
  last_used_at?: string | null;
};

function formatWhen(value?: string | null) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return value;
  }
}

export function PasskeySettings({
  initialPasskeys,
  initialError = null,
}: {
  initialPasskeys: PasskeyRow[];
  initialError?: string | null;
}) {
  const [passkeys, setPasskeys] = useState<PasskeyRow[]>(initialPasskeys);
  const [loadError, setLoadError] = useState<string | null>(initialError);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function refresh() {
    setLoadError(null);
    const supabase = createClient();
    const { data, error } = await supabase.auth.passkey.list();
    if (error) {
      setLoadError(error.message);
      setPasskeys([]);
      return;
    }
    setPasskeys((data ?? []) as PasskeyRow[]);
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-600">
        Sign in with your face, fingerprint or device PIN. Your password still works.
      </p>

      {loadError ? (
        <p className="text-sm font-semibold text-coral-500">{loadError}</p>
      ) : passkeys.length === 0 ? (
        null
      ) : (
        <ul className="divide-y divide-ink-900/5 ">
          {passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <div>
                <p className="font-semibold text-ink-900">
                  {passkey.friendly_name?.trim() || "Passkey"}
                </p>
                <p className="text-xs text-ink-600">
                  Added {formatWhen(passkey.created_at)}
                  {passkey.last_used_at
                    ? ` · Last used ${formatWhen(passkey.last_used_at)}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setActionError(null);
                  setActionMsg(null);
                  startTransition(async () => {
                    const supabase = createClient();
                    const { error } = await supabase.auth.passkey.delete({
                      passkeyId: passkey.id,
                    });
                    if (error) {
                      setActionError(error.message);
                      return;
                    }
                    setActionMsg("Passkey removed.");
                    await refresh();
                  });
                }}
                className="min-h-11 px-2 text-sm font-semibold text-coral-600 disabled:opacity-60"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setActionError(null);
          setActionMsg(null);
          startTransition(async () => {
            try {
              const supabase = createClient();
              const { error } = await supabase.auth.registerPasskey();
              if (error) {
                setActionError(error.message);
                return;
              }
              setActionMsg("Passkey added.");
              await refresh();
            } catch (err) {
              setActionError(
                err instanceof Error
                  ? err.message
                  : "Could not create a passkey on this device.",
              );
            }
          });
        }}
        className="min-h-11 rounded-lg bg-moss-500 px-4 text-sm font-semibold text-sand-50 disabled:opacity-60"
      >
        {pending ? "Working…" : "Add a passkey"}
      </button>

      {actionMsg ? (
        <p className="text-xs font-semibold text-moss-500">{actionMsg}</p>
      ) : null}
      {actionError ? (
        <p className="text-xs font-semibold text-coral-500">{actionError}</p>
      ) : null}
    </div>
  );
}

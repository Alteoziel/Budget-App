"use client";

import { useActions, useIsDemo } from "@/components/ActionsProvider";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { PlaidLinkButton } from "@/components/PlaidLinkButton";
import type { Flash } from "@/components/screens/AccountsView";
import type { BankRow } from "@/components/screens/SettingsHomeView";
import { Panel, SettingsScreen, dangerLinkClass, linkClass } from "@/components/SettingsUi";
import { timeAgo } from "@/lib/time-ago";

export function BankSettingsView({
  banks,
  canConnect,
  flash,
}: {
  banks: BankRow[];
  canConnect: boolean;
  flash?: Flash;
}) {
  const { disconnectPlaidItemAction, syncPlaidNowAction } = useActions();
  const isDemo = useIsDemo();
  return (
    <SettingsScreen title="Bank" flash={flash}>
      {banks.map((bank) => {
        const name = bank.institution_name || "Bank";
        return (
          <Panel key={bank.id} title={name}>
            <p suppressHydrationWarning className="text-sm text-ink-600">
              {bank.last_synced_at ? `Updated ${timeAgo(bank.last_synced_at)}` : "Not synced yet"}
            </p>
            {bank.last_error ? <p className="mt-1 text-sm text-coral-600">{bank.last_error}</p> : null}
            <details className="mt-1">
              <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-semibold text-moss-600">
                Something missing or wrong?
              </summary>
              <form action={syncPlaidNowAction}>
                <input type="hidden" name="item_id" value={bank.id} />
                <input type="hidden" name="full" value="1" />
                <PendingSubmitButton pendingLabel="Checking…" className={linkClass}>
                  Re-check everything
                </PendingSubmitButton>
                <p className="text-[13px] text-ink-600">
                  Finds missing transactions. Any you deleted will come back.
                </p>
              </form>
              <form action={disconnectPlaidItemAction}>
                <input type="hidden" name="item_id" value={bank.id} />
                <ConfirmSubmit
                  message={`Disconnect ${name}? Your transactions stay, but new ones stop coming in.`}
                  pendingLabel="Disconnecting…"
                  className={dangerLinkClass}
                >
                  Disconnect
                </ConfirmSubmit>
              </form>
            </details>
          </Panel>
        );
      })}
      {isDemo ? (
        <p className="text-sm text-ink-600">Connecting a real bank is turned off in the demo.</p>
      ) : canConnect ? (
        <PlaidLinkButton label={banks.length ? "Connect another bank" : "Connect a bank"} />
      ) : (
        <p className="text-sm text-ink-600">Bank connections aren’t set up on this version of the app.</p>
      )}
    </SettingsScreen>
  );
}

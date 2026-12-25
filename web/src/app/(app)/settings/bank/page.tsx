import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { PlaidLinkButton } from "@/components/PlaidLinkButton";
import { Panel, SettingsScreen, dangerLinkClass, linkClass } from "@/components/SettingsUi";
import { disconnectPlaidItemAction, syncPlaidNowAction } from "@/lib/actions";
import { requireBudget } from "@/lib/budget-context";
import { plaidConfigured } from "@/lib/plaid/client";
import { timeAgo } from "@/lib/time-ago";

export default async function BankSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const [flash, { supabase, budget }] = await Promise.all([searchParams, requireBudget("admin")]);
  const { data: banks } = await supabase
    .from("plaid_items")
    .select("id,institution_name,last_synced_at,last_error")
    .eq("budget_id", budget.id)
    .neq("status", "disconnected")
    .order("created_at");

  return (
    <SettingsScreen title="Bank" flash={flash}>
      {(banks ?? []).map((bank) => {
        const name = bank.institution_name || "Bank";
        return (
          <Panel key={bank.id} title={name}>
            <p className="text-sm text-ink-600">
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
      {plaidConfigured() ? (
        <PlaidLinkButton label={banks?.length ? "Connect another bank" : "Connect a bank"} />
      ) : (
        <p className="text-sm text-ink-600">Bank connections aren’t set up on this version of the app.</p>
      )}
    </SettingsScreen>
  );
}

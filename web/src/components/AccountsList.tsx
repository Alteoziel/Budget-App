"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Money } from "@/components/Money";
import { AppLink, useActions } from "@/components/ActionsProvider";

const ACCOUNT_LABELS: Record<string, string> = {
  checking: "Checking",
  savings: "Savings",
  credit: "Credit card",
  cash: "Cash",
  other: "Other",
};

type AccountRow = {
  id: string;
  name: string;
  account_type: string;
  balanceCents: number;
  include_in_total: boolean;
};

export function AccountsList({ accounts }: { accounts: AccountRow[] }) {
  const { setAccountIncludeInTotalAction } = useActions();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [choosing, setChoosing] = useState(false);

  if (accounts.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-ink-600">
        No accounts yet. Connect your bank in Settings, or add one below.
      </p>
    );
  }

  return (
    <>
    <ul className={`divide-y divide-ink-900/5 ${pending ? "opacity-80" : ""}`}>
      {accounts.map((account) => (
        <li
          key={account.id}
          className={`flex items-center gap-3 px-4 py-2 ${
            account.include_in_total ? "" : "opacity-60"
          }`}
        >
          {choosing ? (
          <label
            className="flex shrink-0 cursor-pointer items-center"
            title={
              account.include_in_total
                ? "Included in All accounts total"
                : "Excluded from All accounts total"
            }
          >
            <span className="sr-only">
              Include {account.name} in All accounts total
            </span>
            <input
              type="checkbox"
              className="size-5 rounded border-ink-900/20"
              checked={account.include_in_total}
              disabled={pending}
              onChange={(event) => {
                const include = event.target.checked;
                const formData = new FormData();
                formData.set("account_id", account.id);
                formData.set("include_in_total", include ? "true" : "false");
                startTransition(async () => {
                  await setAccountIncludeInTotalAction(formData);
                  router.refresh();
                });
              }}
            />
          </label>
          ) : null}
          <AppLink
            href={`/accounts/${account.id}`}
            className="flex min-h-14 min-w-0 flex-1 touch-manipulation items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink-900">{account.name}</p>
              <p className="text-[13px] text-ink-500">
                {ACCOUNT_LABELS[account.account_type] ?? "Account"}
                {!account.include_in_total ? " · not in total" : ""}
              </p>
            </div>
            <p className="shrink-0 text-base font-semibold text-ink-900">
              <Money cents={account.balanceCents} className="text-inherit" />
            </p>
          </AppLink>
        </li>
      ))}
    </ul>
    {accounts.length > 1 || accounts.some((a) => !a.include_in_total) ? (
      <button
        type="button"
        aria-pressed={choosing}
        onClick={() => setChoosing((on) => !on)}
        className="min-h-11 w-full touch-manipulation border-t border-ink-900/5 px-4 text-left text-sm font-semibold text-moss-600"
      >
        {choosing ? "Done" : "Choose which accounts count toward the total"}
      </button>
    ) : null}
    </>
  );
}

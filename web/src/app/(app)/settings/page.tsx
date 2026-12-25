import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { RequestBankFollowUp } from "@/components/BankSyncOnOpen";
import { FlashError } from "@/components/FlashError";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { SecureSignOutButton } from "@/components/SecureSignOutButton";
import { Panel, secondaryClass } from "@/components/SettingsUi";
import { ThemeToggle } from "@/components/ThemeToggle";
import { syncPlaidNowAction } from "@/lib/actions";
import { requireBudget, roleAtLeast } from "@/lib/budget-context";
import { timeAgo } from "@/lib/time-ago";

function Row({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
        <span className="min-w-0">
          <span className="block text-base font-semibold text-ink-900">{title}</span>
          <span className="block truncate text-[13px] text-ink-600">{detail}</span>
        </span>
        <span aria-hidden className="text-xl leading-none text-ink-500">
          ›
        </span>
      </Link>
    </li>
  );
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string; synced?: string }>;
}) {
  const params = await searchParams;
  const { supabase, budget, role, user } = await requireBudget("viewer");
  const canAdmin = roleAtLeast(role, "admin");
  const { data } = canAdmin
    ? await supabase
        .from("plaid_items")
        .select("id,institution_name,last_synced_at,last_error")
        .eq("budget_id", budget.id)
        .neq("status", "disconnected")
        .order("created_at")
    : { data: null };
  const banks = data ?? [];
  const problem = banks.find((bank) => bank.last_error);
  const oldest = banks.map((bank) => bank.last_synced_at as string | null).sort()[0];

  return (
    <AppShell title="Settings">
      <FlashError message={params.error} />
      <FlashError message={params.notice} tone="success" />
      {params.synced ? <RequestBankFollowUp key={params.synced} /> : null}

      <div className="space-y-4">
        {canAdmin ? (
          <section className="card-surface rounded-2xl">
            <ul>
              <Row
                href="/settings/bank"
                title="Bank"
                detail={
                  banks.length === 0
                    ? "Connect a bank to bring in transactions"
                    : banks.map((bank) => bank.institution_name || "Bank").join(", ")
                }
              />
            </ul>
            {banks.length > 0 ? (
              <form
                action={syncPlaidNowAction}
                className="flex items-center justify-between gap-3 border-t border-ink-900/10 px-4 py-2"
              >
                <p className={`text-sm ${problem ? "font-semibold text-coral-600" : "text-ink-600"}`}>
                  {problem
                    ? `${problem.institution_name || "Your bank"} needs attention`
                    : oldest
                      ? `Updated ${timeAgo(oldest)}`
                      : "Not synced yet"}
                </p>
                <PendingSubmitButton pendingLabel="Syncing…" className={secondaryClass}>
                  Sync now
                </PendingSubmitButton>
              </form>
            ) : null}
          </section>
        ) : null}

        <ul className="card-surface row-divide rounded-2xl">
          <Row href="/settings/budget" title="Budget" detail={`${budget.name} · rename, switch or import`} />
          <Row href="/settings/people" title="People" detail="Who can see and change this budget" />
          {roleAtLeast(role, "editor") ? (
            <Row href="/settings/changes" title="Undo a change" detail="Edits and deletes from the last 7 days" />
          ) : null}
          <Row href="/settings/account" title="Your account" detail={user.email ?? "Name, password and passkeys"} />
          <Row href="/settings/help" title="Help" detail="Install on iPhone, or send feedback" />
        </ul>

        <Panel title="Appearance">
          <ThemeToggle />
        </Panel>

        <SecureSignOutButton />
      </div>
    </AppShell>
  );
}

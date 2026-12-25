import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { RequestBankFollowUp } from "@/components/BankSyncOnOpen";
import { FeedbackSettings } from "@/components/FeedbackSettings";
import { FlashError } from "@/components/FlashError";
import { ImportForm } from "@/components/ImportForm";
import { InstallGuide } from "@/components/InstallGuide";
import { InviteRoleLink } from "@/components/InviteRoleLink";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { PlaidLinkButton } from "@/components/PlaidLinkButton";
import { PasskeySettings } from "@/components/PasskeySettings";
import { ProfileSettings } from "@/components/ProfileSettings";
import { RecentChangesOverlay } from "@/components/RecentChangesOverlay";
import { SecureSignOutButton } from "@/components/SecureSignOutButton";
import { SettingsCategory } from "@/components/SettingsCategory";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  createBudgetAction,
  deleteBudgetAction,
  deleteInviteAction,
  disconnectPlaidItemAction,
  leaveBudgetAction,
  removeMemberAction,
  renameBudgetAction,
  revokeInviteAction,
  switchBudgetAction,
  syncPlaidNowAction,
  updateMemberRoleAction,
} from "@/lib/actions";
import { listUserBudgets, requireBudget, roleAtLeast } from "@/lib/budget-context";
import { listRecentBudgetChanges } from "@/lib/change-log";
import { plaidConfigured } from "@/lib/plaid/client";

function SettingsCard({
  title,
  description,
  children,
  danger = false,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <div
      className={
        danger
          ? "space-y-3 rounded-2xl border border-coral-500/35 bg-coral-400/10 p-4"
          : "card-surface space-y-3 rounded-2xl p-4"
      }
    >
      <div>
        <h3 className="text-base font-bold text-ink-900">{title}</h3>
        {description ? <p className="mt-1 text-xs text-ink-600">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

type Passkey = {
  id: string;
  friendly_name?: string | null;
  created_at: string;
  last_used_at?: string | null;
};

async function listPasskeys(
  supabase: Awaited<ReturnType<typeof requireBudget>>["supabase"],
): Promise<{ list: Passkey[]; error: string | null }> {
  try {
    const { data, error } = await supabase.auth.passkey.list();
    return error ? { list: [], error: error.message } : { list: data ?? [], error: null };
  } catch (err) {
    return {
      list: [],
      error: err instanceof Error ? err.message : "Could not load passkeys.",
    };
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    invite?: string;
    kind?: string;
    notice?: string;
    import?: string;
    changes?: string;
    synced?: string;
  }>;
}) {
  const params = await searchParams;
  const { supabase, budget, role, user } = await requireBudget("viewer");
  const canAdmin = roleAtLeast(role, "admin");
  const isOwner = role === "owner";
  const canEdit = roleAtLeast(role, "editor");

  // Everything here is independent, so ask for it all at once.
  const [
    budgets,
    recentChanges,
    passkeys,
    { data: memberRows },
    { data: invites },
    { data: plaidItemRows },
    { data: lastSyncRow },
  ] = await Promise.all([
    listUserBudgets(),
    canEdit ? listRecentBudgetChanges(supabase, budget.id) : [],
    listPasskeys(supabase),
    supabase
      .from("budget_members")
      .select("id,user_id,role")
      .eq("budget_id", budget.id)
      .order("role"),
    canAdmin
      ? supabase
          .from("budget_invites")
          .select("id,kind,role,uses,max_uses,expires_at,revoked_at,created_at")
          .eq("budget_id", budget.id)
          .order("created_at", { ascending: false })
      : { data: [] as Array<Record<string, unknown>> },
    canAdmin
      ? supabase
          .from("plaid_items")
          .select("id,institution_name,status,last_synced_at,last_error,created_at,item_id")
          .eq("budget_id", budget.id)
          .neq("status", "disconnected")
          .order("created_at", { ascending: false })
      : { data: [] as Array<Record<string, unknown>> },
    canAdmin
      ? supabase
          .from("sync_runs")
          .select("errors")
          .eq("budget_id", budget.id)
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : { data: null },
  ]);
  const plaidItems: Array<Record<string, unknown>> = plaidItemRows ?? [];
  const lastSync = lastSyncRow as { errors: string | null } | null;

  // Names depend on who the members are. The signed-in user may not be listed.
  const memberIds = [...new Set([user.id, ...(memberRows ?? []).map((m) => m.user_id)])];
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id,display_name")
    .in("id", memberIds);
  const nameById = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  const plaidReady = plaidConfigured();

  return (
    <AppShell title="Settings">
      <FlashError message={params.error} />
      <FlashError message={params.notice} tone="success" />
      {params.synced ? <RequestBankFollowUp key={params.synced} /> : null}

      {canAdmin ? (
        <SettingsCategory
          title="Bank"
          description={
            plaidItems.length > 0
              ? plaidItems.map((item) => String(item.institution_name || "Bank")).join(", ")
              : "Connect a bank to bring in transactions"
          }
          defaultOpen={Boolean(params.notice || params.error)}
        >
          <div className="card-surface space-y-3 rounded-2xl p-4">
            {plaidReady ? (
              <PlaidLinkButton />
            ) : (
              <p className="text-sm text-ink-600">
                Bank connections aren’t set up on this version of the app.
              </p>
            )}

            {lastSync?.errors ? (
              <p className="text-sm text-coral-600">
                The last sync had a problem: {lastSync.errors}
              </p>
            ) : null}

            <ul className="divide-y divide-ink-900/5">
              {plaidItems.map((item) => (
                <li key={String(item.id)} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink-900">
                        {String(item.institution_name || "Bank")}
                      </p>
                      <p className="text-xs text-ink-600">
                        {item.last_synced_at
                          ? `Updated ${timeAgo(String(item.last_synced_at))}`
                          : "Not synced yet"}
                      </p>
                      {item.last_error ? (
                        <p className="text-xs text-coral-500">{String(item.last_error)}</p>
                      ) : null}
                    </div>
                    <div className="flex gap-2">
                      <form action={syncPlaidNowAction}>
                        <input type="hidden" name="item_id" value={String(item.id)} />
                        <PendingSubmitButton
                          pendingLabel="Syncing…"
                          className="min-h-11 rounded-lg px-2 text-sm font-semibold text-moss-600"
                        >
                          Sync now
                        </PendingSubmitButton>
                      </form>
                    </div>
                  </div>
                  <details>
                    <summary className="flex min-h-9 cursor-pointer list-none items-center text-[13px] font-semibold text-ink-500">
                      More options
                    </summary>
                    <form action={syncPlaidNowAction}>
                      <input type="hidden" name="item_id" value={String(item.id)} />
                      <input type="hidden" name="full" value="1" />
                      <PendingSubmitButton
                        pendingLabel="Checking…"
                        className="text-sm font-semibold text-moss-600"
                      >
                        Re-check full history
                      </PendingSubmitButton>
                      <p className="text-[13px] text-ink-500">
                        Finds anything missing. Bank transactions you deleted will come back.
                      </p>
                    </form>
                    <form action={disconnectPlaidItemAction}>
                      <input type="hidden" name="item_id" value={String(item.id)} />
                      <PendingSubmitButton
                        pendingLabel="Disconnecting…"
                        className="text-sm font-semibold text-coral-600"
                      >
                        Disconnect
                      </PendingSubmitButton>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          </div>
        </SettingsCategory>
      ) : null}

      <SettingsCategory
        title="You"
        description="Profile, sign-in, light or dark"
      >
        <SettingsCard title="Profile">
          <ProfileSettings
            email={user.email ?? ""}
            displayName={nameById.get(user.id) || user.user_metadata?.display_name || ""}
          />
        </SettingsCard>

        <SettingsCard
          title="Passkeys"
          description="Sign in with your face or fingerprint."
        >
          <PasskeySettings
            initialPasskeys={passkeys.list}
            initialError={passkeys.error}
          />
        </SettingsCard>

        <SettingsCard title="Appearance" description="Choose light, dark, or follow your device.">
          <ThemeToggle />
        </SettingsCard>

        <SettingsCard
          title="Install on iPhone"
          description="Use Alte' from your Home Screen, including offline."
        >
          <InstallGuide />
          <Link
            href="/offline"
            className="inline-flex min-h-11 items-center text-sm font-bold text-moss-500"
          >
            View the offline copy
          </Link>
        </SettingsCard>

        <SettingsCard
          title="Sign out"
          description="End your session on this device."
        >
          <SecureSignOutButton />
        </SettingsCard>
      </SettingsCategory>

      <SettingsCategory
        title="Budgets"
        description="Create, switch or rename"
      >
        <SettingsCard
          title="Budgets manager"
          description="Create and switch budgets. Rename the active budget below."
        >
          <ul className="divide-y divide-ink-900/5">
            {budgets.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <p className="font-semibold text-ink-900">
                    {b.name}
                    {b.id === budget.id ? (
                      <span className="ml-2 text-xs font-bold text-moss-500">active</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-ink-600">{b.role}</p>
                </div>
                {b.id !== budget.id ? (
                  <form action={switchBudgetAction}>
                    <input type="hidden" name="budget_id" value={b.id} />
                    <PendingSubmitButton
                      pendingLabel="Switching…"
                      className="rounded-xl bg-ink-900 px-3 py-2 text-xs font-bold text-sand-50"
                    >
                      Switch
                    </PendingSubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
          <form action={createBudgetAction} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              name="name"
              placeholder="New budget name"
              className="min-h-11 flex-1 touch-manipulation rounded-xl border border-ink-900/10 bg-white px-3 py-2 text-sm outline-none ring-moss-400 focus:ring-2"
            />
            <PendingSubmitButton
              pendingLabel="Creating…"
              className="rounded-xl bg-ink-900 px-3 py-2 text-sm font-bold text-sand-50"
            >
              Create budget
            </PendingSubmitButton>
          </form>
        </SettingsCard>

        {canAdmin ? (
          <SettingsCard title="Rename active budget">
            <form action={renameBudgetAction} className="flex flex-col gap-2 sm:flex-row">
              <input
                name="name"
                defaultValue={budget.name}
                className="min-h-11 flex-1 touch-manipulation rounded-xl border border-ink-900/10 bg-white px-3 py-2 text-sm outline-none ring-moss-400 focus:ring-2"
              />
              <PendingSubmitButton
                pendingLabel="Saving…"
                className="rounded-xl bg-moss-500 px-3 py-2 text-sm font-bold text-sand-50"
              >
                Save
              </PendingSubmitButton>
            </form>
          </SettingsCard>
        ) : null}
      </SettingsCategory>

      <SettingsCategory
        title="People"
        description="Sharing, and undoing recent changes"
        defaultOpen={Boolean(
          params.invite ||
            params.changes ||
            (params.error && /invite|undo|change/i.test(params.error)),
        )}
      >
        {canEdit ? (
          <SettingsCard
            title="Recent changes"
            description="Undo edits and deletes from the last 7 days."
          >
            <RecentChangesOverlay
              changes={recentChanges}
              defaultOpen={Boolean(params.changes)}
            />
          </SettingsCard>
        ) : null}

        <SettingsCard title="Members">
          <ul className="divide-y divide-ink-900/5">
            {(memberRows ?? []).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-semibold text-ink-900">
                    {nameById.get(m.user_id) || m.user_id.slice(0, 8)}
                  </p>
                  <p className="text-xs text-ink-600">{m.role}</p>
                </div>
                {canAdmin &&
                m.user_id !== user.id &&
                (isOwner || m.role !== "owner") ? (
                  <div className="flex flex-wrap gap-2">
                    <form action={updateMemberRoleAction} className="flex gap-1">
                      <input type="hidden" name="member_id" value={m.id} />
                      <select
                        name="role"
                        defaultValue={m.role}
                        className="min-h-11 touch-manipulation rounded-lg border border-ink-900/10 bg-white px-2 py-1 text-xs"
                      >
                        <option value="viewer">viewer</option>
                        <option value="editor">editor</option>
                        <option value="admin">admin</option>
                        {isOwner ? <option value="owner">owner</option> : null}
                      </select>
                      <PendingSubmitButton
                        pendingLabel="…"
                        className="min-h-11 px-2 text-xs font-bold text-moss-500"
                      >
                        Update
                      </PendingSubmitButton>
                    </form>
                    <form action={removeMemberAction}>
                      <input type="hidden" name="user_id" value={m.user_id} />
                      <PendingSubmitButton
                        pendingLabel="…"
                        className="min-h-11 px-2 text-xs font-bold text-coral-500"
                      >
                        Remove
                      </PendingSubmitButton>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </SettingsCard>

        {canAdmin ? (
          <SettingsCard
            title="Invite links"
            description="Create a single-use role invite (expires in 30 days or when accepted). Revoke early if needed, then delete revoked links from history."
          >
            <InviteRoleLink canInviteOwner={isOwner} />
            <ul className="space-y-2 border-t border-ink-900/5 pt-4 text-xs text-ink-600">
              {(invites ?? []).length === 0 ? (
                <li>No invite links yet.</li>
              ) : (
                (invites ?? []).map((invite) => {
                  const revoked = Boolean(invite.revoked_at);
                  const canManageInvite =
                    isOwner || String(invite.role || "editor") !== "owner";
                  return (
                    <li
                      key={String(invite.id)}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>
                        {String(invite.role || invite.kind)} · uses {String(invite.uses)}
                        {invite.max_uses != null
                          ? `/${String(invite.max_uses)}`
                          : " (unlimited)"}
                        {revoked ? " · revoked" : ""}
                        {invite.created_at
                          ? ` · ${new Date(String(invite.created_at)).toLocaleDateString()}`
                          : ""}
                      </span>
                      {!canManageInvite ? null : revoked ? (
                        <form action={deleteInviteAction}>
                          <input type="hidden" name="invite_id" value={String(invite.id)} />
                          <PendingSubmitButton
                            pendingLabel="…"
                            className="min-h-11 font-bold text-coral-500"
                          >
                            Delete
                          </PendingSubmitButton>
                        </form>
                      ) : (
                        <form action={revokeInviteAction}>
                          <input type="hidden" name="invite_id" value={String(invite.id)} />
                          <PendingSubmitButton
                            pendingLabel="…"
                            className="min-h-11 font-bold text-coral-500"
                          >
                            Revoke
                          </PendingSubmitButton>
                        </form>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          </SettingsCard>
        ) : null}
      </SettingsCategory>

      <SettingsCategory
        title="Import"
        description="Bring a budget over from YNAB"
        defaultOpen={Boolean(params.import)}
      >
        <SettingsCard
          title="YNAB import"
          description="Accounts and categories are created automatically. Assigned budget amounts stay at zero so you can set them in Budget."
        >
          <ImportForm />
        </SettingsCard>
        <SettingsCard title="Supported exports">
          <div className="space-y-2 text-sm text-ink-700">
            <p>
              <span className="font-semibold text-ink-900">Preferred:</span>{" "}
              YNAB Reflect → Income vs Expense CSV (
              <code className="rounded bg-sand-100 px-1.5 py-0.5 text-xs">
                Category, Jan 2025, …, Total
              </code>
              ).
            </p>
            <p>
              <span className="font-semibold text-ink-900">Also:</span> register
              CSV (
              <code className="rounded bg-sand-100 px-1.5 py-0.5 text-xs">
                Account, Date, Payee, Category Group/Category, Memo, Outflow,
                Inflow
              </code>
              ).
            </p>
          </div>
        </SettingsCard>
      </SettingsCategory>

      <SettingsCategory
        title="Feedback"
        description="Report a problem or ask for something"
      >
        <SettingsCard
          title="Send a note"
          description="Say what happened or what you’d like to see."
        >
          <FeedbackSettings />
        </SettingsCard>
      </SettingsCategory>

      <SettingsCategory
        title="Leave or delete"
        description="Leave this budget, or delete it for everyone"
      >
        <SettingsCard title="Leave budget" danger>
          <form action={leaveBudgetAction}>
            <PendingSubmitButton
              pendingLabel="Leaving…"
              className="rounded-xl bg-coral-500 px-4 py-2 text-sm font-bold text-sand-50"
            >
              Leave “{budget.name}”
            </PendingSubmitButton>
          </form>
        </SettingsCard>

        {isOwner ? (
          <SettingsCard
            title="Delete budget"
            description={`Permanently deletes “${budget.name}” and all of its data. Type the budget name, then DELETE, to confirm.`}
            danger
          >
            <form action={deleteBudgetAction} className="space-y-2">
              <input
                name="confirm_name"
                placeholder={budget.name}
                autoComplete="off"
                className="min-h-11 w-full touch-manipulation rounded-xl border border-ink-900/10 bg-white px-3 py-2 text-sm outline-none ring-moss-400 focus:ring-2"
              />
              <input
                name="confirm_delete"
                placeholder="Type DELETE"
                autoComplete="off"
                className="min-h-11 w-full touch-manipulation rounded-xl border border-ink-900/10 bg-white px-3 py-2 text-sm outline-none ring-moss-400 focus:ring-2"
              />
              <PendingSubmitButton
                pendingLabel="Deleting…"
                className="rounded-xl bg-coral-500 px-4 py-2 text-sm font-bold text-sand-50"
              >
                Delete budget
              </PendingSubmitButton>
            </form>
          </SettingsCard>
        ) : null}
      </SettingsCategory>
    </AppShell>
  );
}

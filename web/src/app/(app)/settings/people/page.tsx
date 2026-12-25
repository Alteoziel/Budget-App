import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { InviteRoleLink } from "@/components/InviteRoleLink";
import { MemberRoleSelect } from "@/components/MemberRoleSelect";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { Panel, SettingsScreen, dangerLinkClass } from "@/components/SettingsUi";
import { removeMemberAction, revokeInviteAction } from "@/lib/actions";
import { requireBudget, roleAtLeast } from "@/lib/budget-context";
import { formatBudgetDate } from "@/lib/money";
import { ROLE_LABELS } from "@/lib/roles";
import type { BudgetRole } from "@/lib/types";

export default async function PeopleSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const [flash, { supabase, budget, role, user }] = await Promise.all([searchParams, requireBudget("viewer")]);
  const canAdmin = roleAtLeast(role, "admin");
  const isOwner = role === "owner";
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from("budget_members").select("id,user_id,role").eq("budget_id", budget.id).order("created_at"),
    canAdmin
      ? supabase
          .from("budget_invites")
          .select("id,role,uses,max_uses,expires_at")
          .eq("budget_id", budget.id)
          .is("revoked_at", null)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
      : { data: [] },
  ]);
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id,display_name")
    .in("id", (members ?? []).map((member) => member.user_id));
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name]));
  const waiting = (invites ?? []).filter((invite) => invite.max_uses == null || invite.uses < invite.max_uses);

  return (
    <SettingsScreen title="People" flash={flash}>
      <Panel>
        <ul className="row-divide">
          {(members ?? []).map((member) => {
            const isYou = member.user_id === user.id;
            const name = names.get(member.user_id) || "Someone without a name yet";
            const canManage = canAdmin && !isYou && (isOwner || member.role !== "owner");
            return (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                <p className="min-w-0 text-base font-semibold text-ink-900">
                  {name}
                  {isYou ? <span className="font-normal text-ink-600"> (you)</span> : null}
                </p>
                {canManage ? (
                  <div className="flex items-center gap-3">
                    <MemberRoleSelect
                      key={member.role}
                      memberId={member.id}
                      name={name}
                      role={member.role as BudgetRole}
                      canMakeOwner={isOwner}
                    />
                    <form action={removeMemberAction}>
                      <input type="hidden" name="user_id" value={member.user_id} />
                      <ConfirmSubmit
                        message={`Remove ${name} from this budget?`}
                        pendingLabel="Removing…"
                        className={dangerLinkClass}
                      >
                        Remove
                      </ConfirmSubmit>
                    </form>
                  </div>
                ) : (
                  <p className="text-sm text-ink-600">{ROLE_LABELS[member.role as BudgetRole]}</p>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      {canAdmin ? (
        <Panel title="Invite someone">
          <InviteRoleLink canInviteOwner={isOwner} />
          {waiting.length > 0 ? (
            <ul className="row-divide mt-3 border-t border-ink-900/10">
              {waiting.map((invite) => (
                <li key={invite.id} className="flex items-center justify-between gap-3 text-sm text-ink-600">
                  <span>
                    Unused link · {ROLE_LABELS[(invite.role ?? "editor") as BudgetRole].toLowerCase()} · ends{" "}
                    {formatBudgetDate(String(invite.expires_at).slice(0, 10))}
                  </span>
                  {isOwner || invite.role !== "owner" ? (
                    <form action={revokeInviteAction}>
                      <input type="hidden" name="invite_id" value={invite.id} />
                      <PendingSubmitButton pendingLabel="…" className={dangerLinkClass}>
                        Turn off
                      </PendingSubmitButton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      ) : null}
    </SettingsScreen>
  );
}

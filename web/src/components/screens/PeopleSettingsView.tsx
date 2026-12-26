"use client";

import { useActions, useIsDemo } from "@/components/ActionsProvider";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { InviteRoleLink } from "@/components/InviteRoleLink";
import { MemberRoleSelect } from "@/components/MemberRoleSelect";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import type { Flash } from "@/components/screens/AccountsView";
import { Panel, SettingsScreen, dangerLinkClass } from "@/components/SettingsUi";
import { formatBudgetDate } from "@/lib/money";
import { ROLE_LABELS } from "@/lib/roles";
import type { BudgetRole } from "@/lib/types";

export function PeopleSettingsView({
  members,
  invites,
  userId,
  canAdmin,
  isOwner,
  flash,
}: {
  members: Array<{ id: string; user_id: string; role: BudgetRole; name: string }>;
  /** Links that can still be used. */
  invites: Array<{ id: string; role: BudgetRole | null; expires_at: string }>;
  userId: string;
  canAdmin: boolean;
  isOwner: boolean;
  flash?: Flash;
}) {
  const { removeMemberAction, revokeInviteAction } = useActions();
  const isDemo = useIsDemo();
  return (
    <SettingsScreen title="People" flash={flash}>
      <Panel>
        <ul className="row-divide">
          {members.map((member) => {
            const isYou = member.user_id === userId;
            const name = member.name || "Someone without a name yet";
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

      {canAdmin && isDemo ? (
        <p className="text-sm text-ink-600">Inviting people is turned off in the demo.</p>
      ) : canAdmin ? (
        <Panel title="Invite someone">
          <InviteRoleLink canInviteOwner={isOwner} />
          {invites.length > 0 ? (
            <ul className="row-divide mt-3 border-t border-ink-900/10">
              {invites.map((invite) => (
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

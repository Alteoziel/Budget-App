import type { Flash } from "@/components/screens/AccountsView";
import { PeopleSettingsView } from "@/components/screens/PeopleSettingsView";
import { requireBudget, roleAtLeast } from "@/lib/budget-context";
import type { BudgetRole } from "@/lib/types";

export default async function PeopleSettingsPage({ searchParams }: { searchParams: Promise<Flash> }) {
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
    <PeopleSettingsView
      members={(members ?? []).map((member) => {
        const isYou = member.user_id === user.id;
        const canManage = canAdmin && !isYou && (isOwner || member.role !== "owner");
        return {
          id: member.id,
          role: member.role as BudgetRole,
          name: names.get(member.user_id) ?? "",
          isYou,
          manageId: canManage ? member.user_id : null,
        };
      })}
      invites={waiting.map(({ id, role: invited, expires_at }) => ({ id, role: invited, expires_at }))}
      canAdmin={canAdmin}
      isOwner={isOwner}
      flash={flash}
    />
  );
}

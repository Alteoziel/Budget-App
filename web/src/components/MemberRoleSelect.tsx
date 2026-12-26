"use client";

import { useState, useTransition } from "react";
import { useActions } from "@/components/ActionsProvider";
import { ROLE_LABELS } from "@/lib/roles";
import type { BudgetRole } from "@/lib/types";

/** Saves as soon as a choice is made. */
export function MemberRoleSelect({
  memberId,
  name,
  role,
  canMakeOwner,
}: {
  memberId: string;
  name: string;
  role: BudgetRole;
  canMakeOwner: boolean;
}) {
  const { updateMemberRoleAction } = useActions();
  const [value, setValue] = useState(role);
  const [pending, startTransition] = useTransition();
  return (
    <select
      aria-label={`What ${name} can do`}
      value={value}
      disabled={pending}
      onChange={(event) => {
        const next = event.target.value as BudgetRole;
        if (next === "owner" && !confirm(`Make ${name} an owner? Owners can delete the budget.`)) return;
        setValue(next);
        const form = new FormData();
        form.set("member_id", memberId);
        form.set("role", next);
        startTransition(async () => {
          await updateMemberRoleAction(form);
        });
      }}
      className="min-h-11 rounded-lg border border-ink-900/15 bg-white px-2 text-sm text-ink-900 disabled:opacity-60"
    >
      {(["viewer", "editor", "admin", "owner"] as const)
        .filter((option) => canMakeOwner || option !== "owner")
        .map((option) => (
          <option key={option} value={option}>
            {ROLE_LABELS[option]}
          </option>
        ))}
    </select>
  );
}

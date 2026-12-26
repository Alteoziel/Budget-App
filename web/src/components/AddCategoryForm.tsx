"use client";

import { useState } from "react";
import { PendingSubmitButton } from "@/components/PendingSubmitButton";
import { useActions } from "@/components/ActionsProvider";

const field =
  "mt-1 min-h-11 w-full rounded-lg border border-ink-900/15 bg-white px-3 text-base text-ink-900 outline-none ring-moss-400 focus:ring-2";

type Props = { groups: Array<{ id: string; name: string }> };

export function AddCategoryForm({ groups }: Props) {
  // A fresh form after each one added, so what shows is always what is sent.
  const [added, setAdded] = useState(0);
  return <Fields key={added} groups={groups} onAdded={() => setAdded((count) => count + 1)} />;
}

function Fields({ groups, onAdded }: Props & { onAdded: () => void }) {
  const { createCategoryAction } = useActions();
  const [chosen, setChosen] = useState(groups[0]?.id ?? "");
  // Empty means “a new group”. A deleted group falls back to the first one.
  const groupId = chosen === "" || groups.some((group) => group.id === chosen) ? chosen : (groups[0]?.id ?? "");

  return (
    <form
      action={async (formData) => {
        await createCategoryAction(formData);
        onAdded();
      }}
      className="mt-2 space-y-3"
    >
      <label className="block text-[13px] text-ink-600">
        Name
        <input required name="category_name" placeholder="Groceries" className={field} />
      </label>
      {groups.length > 0 ? (
        <label className="block text-[13px] text-ink-600">
          Group
          <select name="group_id" value={groupId} onChange={(event) => setChosen(event.target.value)} className={field}>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
            <option value="">New group…</option>
          </select>
        </label>
      ) : null}
      {groupId === "" ? (
        <label className="block text-[13px] text-ink-600">
          {groups.length > 0 ? "New group name" : "Group"}
          <input required name="group_name" placeholder="Everyday" maxLength={80} className={field} />
        </label>
      ) : null}
      <PendingSubmitButton
        pendingLabel="Adding…"
        className="w-full rounded-lg bg-moss-500 px-4 text-sm font-semibold text-sand-50"
      >
        Add category
      </PendingSubmitButton>
    </form>
  );
}

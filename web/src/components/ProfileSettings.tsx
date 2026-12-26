"use client";

import { useState, useTransition } from "react";
import { fieldClass, primaryClass, secondaryClass } from "@/components/SettingsUi";
import { useActions } from "@/components/ActionsProvider";

export function ProfileSettings({
  email,
  displayName,
}: {
  email: string;
  displayName: string;
}) {
  const { requestPasswordResetAction, updateDisplayNameAction } = useActions();
  const [nameMsg, setNameMsg] = useState<string | null>(null);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [namePending, startName] = useTransition();
  const [passPending, startPass] = useTransition();

  return (
    <div className="space-y-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const formData = new FormData(event.currentTarget);
          setNameMsg(null);
          setNameErr(null);
          startName(async () => {
            const result = await updateDisplayNameAction(formData);
            if (result.ok) setNameMsg(result.message);
            else setNameErr(result.error);
          });
        }}
      >
        <label className="block text-sm text-ink-600" htmlFor="display-name">
          Your name
        </label>
        <div className="mt-1 flex gap-2">
          <input id="display-name" name="display_name" defaultValue={displayName} required maxLength={80} className={fieldClass} />
          <button type="submit" disabled={namePending} className={`shrink-0 ${primaryClass}`}>
            {namePending ? "Saving…" : "Save"}
          </button>
        </div>
        {nameMsg ? <p className="mt-1 text-sm text-moss-600">{nameMsg}</p> : null}
        {nameErr ? <p className="mt-1 text-sm font-semibold text-coral-600">{nameErr}</p> : null}
      </form>

      {email ? (
      <div className="border-t border-ink-900/10 pt-3">
        <button
          type="button"
          disabled={passPending}
          onClick={() => {
            setPassMsg(null);
            setPassErr(null);
            startPass(async () => {
              const result = await requestPasswordResetAction();
              if (result.ok) setPassMsg(result.message);
              else setPassErr(result.error);
            });
          }}
          className={secondaryClass}
        >
          {passPending ? "Sending…" : "Change password"}
        </button>
        <p className="mt-1 text-[13px] text-ink-600">We’ll email a link to {email}.</p>
        {passMsg ? <p className="mt-1 text-sm text-moss-600">{passMsg}</p> : null}
        {passErr ? <p className="mt-1 text-sm font-semibold text-coral-600">{passErr}</p> : null}
      </div>
      ) : null}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { fieldClass, primaryClass, secondaryClass } from "@/components/SettingsUi";
import { useActions } from "@/components/ActionsProvider";
import { ROLE_LABELS } from "@/lib/roles";

const ROLES = ["viewer", "editor", "admin", "owner"] as const;

async function shareInvite(url: string) {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: "Alte' Budgeting invite",
        text: "Join my budget",
        url,
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function InviteRoleLink({
  canInviteOwner = false,
}: {
  canInviteOwner?: boolean;
}) {
  const { generateRoleInviteAction } = useActions();
  const [role, setRole] = useState<(typeof ROLES)[number]>("editor");
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function generate() {
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const result = await generateRoleInviteAction(role);
      if (!result.ok) {
        setInviteUrl(null);
        setError(result.error);
        return;
      }
      const url = `${window.location.origin}${result.path}`;
      setInviteUrl(url);
      await shareInvite(url);
    });
  }

  async function copyLink() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setError("That didn’t copy. Press and hold the link instead.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <select
          aria-label="What they can do"
          value={role}
          onChange={(event) => {
            setRole(event.target.value as (typeof ROLES)[number]);
            setInviteUrl(null);
          }}
          className={fieldClass}
        >
          {ROLES.filter((option) => canInviteOwner || option !== "owner").map((option) => (
            <option key={option} value={option}>
              {ROLE_LABELS[option]}
            </option>
          ))}
        </select>
        <button type="button" onClick={generate} disabled={pending} className={`shrink-0 ${primaryClass}`}>
          {pending ? "Making…" : "Get a link"}
        </button>
      </div>
      {error ? <p className="text-sm font-semibold text-coral-600">{error}</p> : null}
      {inviteUrl ? (
        <div className="space-y-2">
          <p className="break-all rounded-lg bg-ink-900/5 px-3 py-2 text-[13px] text-ink-900">{inviteUrl}</p>
          <button type="button" onClick={() => void copyLink()} className={secondaryClass}>
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      ) : (
        <p className="text-[13px] text-ink-600">Each link works once, for 30 days.</p>
      )}
    </div>
  );
}

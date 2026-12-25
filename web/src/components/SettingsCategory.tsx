"use client";

import { useId, useState } from "react";

export function SettingsCategory({
  title,
  description,
  defaultOpen = false,
  children,
}: {
  title: string;
  description?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <section className="border-b border-ink-900/10 last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-16 w-full touch-manipulation items-center justify-between gap-3 rounded-lg py-2 text-left outline-none ring-moss-400 focus-visible:ring-2"
      >
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink-900">{title}</h2>
          {description ? <p className="truncate text-[13px] text-ink-500">{description}</p> : null}
        </div>
        <span
          aria-hidden
          className={`shrink-0 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`}
        >
          ▾
        </span>
      </button>
      {open ? (
        <div id={panelId} className="space-y-3 pb-4">
          {children}
        </div>
      ) : null}
    </section>
  );
}

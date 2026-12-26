import { AppLink } from "@/components/ActionsProvider";
import { AppShell } from "@/components/AppShell";
import { FlashError } from "@/components/FlashError";

export const fieldClass =
  "min-h-11 w-full rounded-lg border border-ink-900/15 bg-white px-3 text-base text-ink-900 outline-none ring-moss-400 focus:ring-2";
export const primaryClass =
  "min-h-11 rounded-lg bg-moss-500 px-4 text-sm font-semibold text-sand-50 disabled:opacity-60";
export const secondaryClass =
  "min-h-11 rounded-lg border border-ink-900/15 bg-white px-4 text-sm font-semibold text-ink-800 disabled:opacity-60";
export const linkClass = "min-h-11 text-sm font-semibold text-moss-600 disabled:opacity-60";
export const dangerLinkClass = "min-h-11 text-sm font-semibold text-coral-600 disabled:opacity-60";

/** One settings screen: a way back, a title, and messages about what just happened. */
export function SettingsScreen({
  title,
  flash,
  children,
}: {
  title: string;
  flash?: { error?: string; notice?: string };
  children: React.ReactNode;
}) {
  return (
    <>
      <AppLink href="/settings" className="-ml-1 inline-flex min-h-9 items-center px-1 text-sm font-semibold text-moss-600">
        ‹ Settings
      </AppLink>
      <AppShell title={title}>
        <FlashError message={flash?.error} />
        <FlashError message={flash?.notice} tone="success" />
        <div className="space-y-4">{children}</div>
      </AppShell>
    </>
  );
}

export function Panel({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card-surface rounded-2xl px-4 py-3">
      {title ? <h2 className="pb-2 text-base font-semibold text-ink-900">{title}</h2> : null}
      {children}
    </section>
  );
}

import { DesktopSideNav, MobileBottomNav } from "@/components/AppNav";

/** The app's layout: tabs, a header line and the one area that scrolls. */
export function ChromeFrame({
  header,
  uncategorizedCount,
  children,
}: {
  header: React.ReactNode;
  uncategorizedCount: number;
  children: React.ReactNode;
}) {
  // The tab bar sits in normal flow: `position: fixed` left a gap under it on iOS.
  return (
    <div data-app-shell className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-app-glow">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1">
        <DesktopSideNav uncategorizedCount={uncategorizedCount} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-y-contain">
          <header className="flex items-center justify-between gap-3 px-4 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 lg:px-8 lg:pt-6">
            {header}
          </header>
          <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-8 pt-2 sm:px-6 lg:mx-0 lg:max-w-3xl lg:px-8 lg:pb-10">
            {children}
          </main>
        </div>
      </div>
      <MobileBottomNav uncategorizedCount={uncategorizedCount} />
    </div>
  );
}

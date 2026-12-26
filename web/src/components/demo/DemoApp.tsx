"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DemoActionsProvider } from "@/components/ActionsProvider";
import { ChromeFrame } from "@/components/ChromeFrame";
import { DemoScreen } from "@/components/demo/DemoScreen";
import { FlashError } from "@/components/FlashError";
import { createDemoActions } from "@/lib/demo/actions";
import { createDemoState, type DemoState } from "@/lib/demo/data";
import { currentIsoDate } from "@/lib/money";

function createStore() {
  const fresh = () => createDemoState(currentIsoDate(), new Date().toISOString());
  let state: DemoState = fresh();
  const listeners = new Set<() => void>();
  const set = (next: DemoState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => state,
    set,
    reset: () => set(fresh()),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

type Notice = { id: number; message: string; tone: "error" | "success" };

const never = () => () => {};

/**
 * The whole app on made-up data. Everything lives in this component's memory,
 * so changes last while someone looks around and are gone after a reload.
 */
export function DemoApp() {
  // The data is built around today's date on this device, so only draw it here.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  return inBrowser ? (
    <Demo />
  ) : (
    <main className="flex min-h-dvh items-center justify-center bg-app-glow text-sm text-ink-600">
      Opening the demo…
    </main>
  );
}

function Demo() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [store] = useState(createStore);
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [round, setRound] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);

  const actions = useMemo(
    () =>
      createDemoActions({
        get: store.get,
        set: store.set,
        flash: (message, tone) => setNotice((last) => ({ id: (last?.id ?? 0) + 1, message, tone })),
        go: (path) => router.push(`/demo${path}`),
      }),
    [store, router],
  );

  useEffect(() => {
    document.title = "Demo · Alte' Budgeting";
  }, []);

  function startOver() {
    if (!confirm("Start over? This clears the changes you made to the demo.")) return;
    store.reset();
    setNotice(null);
    setRound((count) => count + 1);
    router.push("/demo/budget");
  }

  return (
    <DemoActionsProvider actions={actions}>
      <ChromeFrame
        uncategorizedCount={state.transactions.filter((txn) => !txn.category_id && txn.amount_cents < 0).length}
        header={
          <>
            <p className="min-w-0 text-[13px] leading-snug text-ink-600">
              <span className="font-semibold text-ink-900">Demo with made-up money.</span> Change anything; it resets
              when you reload.
            </p>
            <button
              type="button"
              onClick={startOver}
              className="min-h-11 shrink-0 text-sm font-semibold text-moss-600"
            >
              Start over
            </button>
          </>
        }
      >
        {notice ? <FlashError key={notice.id} message={notice.message} tone={notice.tone} /> : null}
        <DemoScreen
          key={round}
          state={state}
          path={pathname.replace(/^\/demo/, "")}
          search={search}
          saved={String(notice?.tone === "success" ? notice.id : "")}
        />
      </ChromeFrame>
    </DemoActionsProvider>
  );
}

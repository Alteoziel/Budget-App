"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

/** One kind of pop-up for the whole app: slides up on phones, centred on desktop. */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeRef.current();
      if (event.key !== "Tab" || !panelRef.current) return;
      const stops = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not([type="hidden"]):not(:disabled), select, textarea',
      );
      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      if (event.shiftKey && (at === first || at === panelRef.current)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && at === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="animate-rise flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-2xl bg-sand-50 outline-none sm:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-xl font-bold text-ink-900">
              {title}
            </h2>
            {subtitle ? <div className="mt-0.5 text-sm text-ink-600">{subtitle}</div> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 -mt-1.5 min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-moss-600"
          >
            Close
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

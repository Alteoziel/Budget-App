"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { MonthTotal } from "@/lib/insights/month";
import { formatBudgetMonth, formatCents } from "@/lib/money";

const shortMonth = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });

/** Every month side by side. Slides on its own, and keeps the chosen month in view. */
export function MonthChart({
  totals,
  selected,
  onSelect,
}: {
  totals: MonthTotal[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  const strip = useRef<HTMLUListElement>(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const el = strip.current;
    const item = el?.children[selected] as HTMLElement | undefined;
    if (!el || !item) return;
    const box = el.getBoundingClientRect();
    const at = item.getBoundingClientRect();
    if (placed.current && at.left >= box.left && at.right <= box.right) return;
    const still = !placed.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    placed.current = true;
    el.scrollTo({
      left: el.scrollLeft + at.left - box.left - (box.width - at.width) / 2,
      behavior: still ? "instant" : "smooth",
    });
  }, [selected]);

  // Pulling past the first or last month would otherwise count as the browser's
  // “go back” swipe, whatever overscroll-behavior says. React's own touch
  // listeners can't stop that, so this one is added by hand.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    let from = { x: 0, y: 0 };
    const start = (event: TouchEvent) => {
      from = { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY };
    };
    const move = (event: TouchEvent) => {
      const dx = event.touches[0]!.clientX - from.x;
      const dy = event.touches[0]!.clientY - from.y;
      if (Math.abs(dx) <= Math.abs(dy) || !event.cancelable) return;
      const atStart = el.scrollLeft <= 0;
      const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 1;
      if (dx > 0 ? atStart : atEnd) event.preventDefault();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
    };
  }, []);

  const tallest = Math.max(1, ...totals.map((t) => Math.max(t.spentCents, t.incomeCents)));
  const height = (cents: number) => ({ height: `${(Math.max(0, cents) / tallest) * 100}%` });

  return (
    <section className="card-surface rounded-2xl py-4">
      <h2 className="px-4 text-base font-semibold text-ink-900">Month by month</h2>
      <p className="mt-0.5 flex gap-4 px-4 text-[13px] text-ink-600">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm bg-coral-500" /> Spent
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm bg-moss-400" /> Came in
        </span>
      </p>
      <ul
        ref={strip}
        data-slides-itself
        className="mt-3 flex touch-pan-x touch-pan-y overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:thin]"
      >
        {totals.map((total, i) => (
          <li key={total.month} className="min-w-11 flex-1 sm:min-w-14">
            <button
              type="button"
              aria-current={i === selected ? "true" : undefined}
              aria-label={`${formatBudgetMonth(total.month)}: spent ${formatCents(total.spentCents)}, came in ${formatCents(total.incomeCents)}`}
              onClick={() => onSelect(i)}
              className={`w-full rounded-lg pb-1 pt-2 ${i === selected ? "bg-ink-900/5" : ""}`}
            >
              <span className="flex h-28 items-end justify-center gap-0.5">
                <span className="w-2.5 rounded-t-sm bg-coral-500 sm:w-4" style={height(total.spentCents)} />
                <span className="w-2.5 rounded-t-sm bg-moss-400 sm:w-4" style={height(total.incomeCents)} />
              </span>
              <span
                className={`mt-1 block text-[11px] leading-tight ${i === selected ? "font-bold text-ink-900" : "text-ink-600"}`}
              >
                {shortMonth(total.month)}
                {/* The year, where it starts, so far-apart months aren't mixed up. */}
                <span className="block">{i === 0 || total.month.endsWith("-01") ? total.month.slice(0, 4) : "\u00a0"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

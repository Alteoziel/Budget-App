import { useRef } from "react";

const COMMIT_PX = 56;
/** Phones use swipes that start at the very edge to go back. */
const EDGE_PX = 24;

/** Swipe right for the month before, left for the month after. */
export function useMonthSwipe({
  canGoBack,
  canGoForward,
  onSwipe,
}: {
  canGoBack: boolean;
  canGoForward: boolean;
  onSwipe: (step: -1 | 1) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; sideways: boolean } | null>(null);

  function slideFrom(px: number) {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate([{ transform: `translateX(${px}px)` }, { transform: "none" }], {
      duration: 200,
      easing: "ease-out",
    });
  }

  function cancel() {
    const current = drag.current;
    drag.current = null;
    if (current?.sideways) slideFrom(current.dx);
  }

  const handlers = {
    onTouchStart(event: React.TouchEvent) {
      if (event.touches.length > 1) return cancel();
      const { clientX: x, clientY: y } = event.touches[0]!;
      // A pop-up is part of this component but not of this element.
      const target = event.target as Element;
      // The month chart slides by itself.
      const inside = ref.current?.contains(target) && !target.closest("[data-slides-itself]");
      const atEdge = x < EDGE_PX || x > window.innerWidth - EDGE_PX;
      if (ref.current) ref.current.style.transform = "";
      const started = inside && !atEdge ? { x, y, dx: 0, sideways: false } : null;
      drag.current = started;
      if (!started) return;
      // If the touched row disappears mid-swipe (someone else's edit arriving),
      // only that row hears the finger lift. Let React's handler go first.
      const lifted = () =>
        setTimeout(() => {
          if (drag.current === started) cancel();
        });
      event.target.addEventListener("touchend", lifted, { once: true });
      event.target.addEventListener("touchcancel", lifted, { once: true });
    },
    onTouchMove(event: React.TouchEvent) {
      const current = drag.current;
      if (!current) return;
      const dx = event.touches[0]!.clientX - current.x;
      const dy = event.touches[0]!.clientY - current.y;
      if (!current.sideways) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.2) {
          drag.current = null; // scrolling the page
          return;
        }
        current.sideways = true;
      }
      // Follow the finger, and resist where there is no further month.
      const blocked = dx > 0 ? !canGoBack : !canGoForward;
      current.dx = blocked ? dx / 5 : dx;
      ref.current!.style.transform = `translateX(${current.dx}px)`;
    },
    onTouchEnd() {
      const current = drag.current;
      if (!current?.sideways) {
        drag.current = null;
        return;
      }
      const back = current.dx > 0;
      if (Math.abs(current.dx) < COMMIT_PX || !(back ? canGoBack : canGoForward)) return cancel();
      drag.current = null;
      onSwipe(back ? -1 : 1);
      // The new month comes in from the side it was pulled from.
      slideFrom(back ? -window.innerWidth / 2 : window.innerWidth / 2);
    },
    onTouchCancel: cancel,
  };
  return [ref, handlers] as const;
}

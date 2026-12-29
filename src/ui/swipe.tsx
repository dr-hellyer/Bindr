import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/**
 * Panels side by side, one in view. Touch and trackpads use the browser's own
 * scrolling, so a swipe follows the finger; a mouse can drag, and the arrow
 * keys turn pages too. Only the panel in view and its neighbours are drawn.
 */
export function Swipe({ page, count, go, panel }: { page: number; count: number; go: (n: number) => void; panel: (n: number) => ComponentChildren }) {
  const track = useRef<HTMLDivElement>(null);
  /** The panel last reported by scrolling; only other changes need a jump. */
  const seen = useRef(-1);
  const drag = useRef<{ x: number; left: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  useLayoutEffect(() => {
    const el = track.current!;
    if (seen.current !== page) { seen.current = page; el.scrollTo({ left: page * el.clientWidth, behavior: 'instant' }); }
  }, [page, count]);

  const turn = (n: number) => {
    const el = track.current!;
    el.scrollTo({ left: Math.max(0, Math.min(count - 1, n)) * el.clientWidth, behavior: smooth() });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (document.querySelector('dialog[open]') || (e.target as Element).closest?.('input, select, textarea')) return;
      e.preventDefault();
      turn(seen.current + (e.key === 'ArrowRight' ? 1 : -1));
    };
    // turning the phone changes the width: stay on the same page
    const resize = () => { const el = track.current; el?.scrollTo({ left: seen.current * el.clientWidth, behavior: 'instant' }); };
    // also when a sheet holding it opens: until then it has no width
    const watch = new ResizeObserver(resize); watch.observe(track.current!);
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); watch.disconnect(); };
  }, [count]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current, el = track.current!;
      if (!d) return;
      const by = e.clientX - d.x;
      if (!d.moved && Math.abs(by) < 6) return;
      d.moved = true;
      el.classList.add('dragging');
      el.scrollLeft = d.left - by;
    };
    const up = (e: PointerEvent) => {
      const d = drag.current, el = track.current!;
      drag.current = null;
      if (!d?.moved) return;
      dragged.current = true;
      setTimeout(() => { dragged.current = false; });
      const by = e.clientX - d.x;
      turn(d.from + (Math.abs(by) > Math.min(80, el.clientWidth / 5) ? -Math.sign(by) : 0));
      // snapping would cut the glide short, so it comes back afterwards
      setTimeout(() => el.classList.remove('dragging'), 450);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, [count]);

  return (
    <div class="swipe" ref={track}
      onScroll={(e) => {
        const el = e.currentTarget, n = Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / (el.clientWidth || 1))));
        if (n !== seen.current) { seen.current = n; go(n); }
      }}
      onPointerDown={(e) => { if (e.pointerType === 'mouse' && e.button === 0) drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, from: seen.current, moved: false }; }}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } }}>
      {Array.from({ length: count }, (_, n) => <section key={n} inert={n !== page}>{Math.abs(n - page) <= 1 && panel(n)}</section>)}
    </div>
  );
}

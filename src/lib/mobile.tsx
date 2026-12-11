import React, { useEffect, useRef, useState } from 'react';
import { Check, Play, RotateCcw } from 'lucide-react';

/** Reactive media-query hook for mobile/tablet breakpoint (< 1024px = single-column mobile UX) */
export function useIsMobile(maxWidth = 1023): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth <= maxWidth;
  });

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [maxWidth]);

  return mobile;
}

/** Check if touch started inside a horizontally scrollable strip or form control that handles its own drag */
function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el.closest('input[type="range"], input, textarea, select, [data-no-tab-swipe="true"]')) {
    return true;
  }
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    if (cur.scrollWidth > cur.clientWidth + 6) {
      const ovx = window.getComputedStyle(cur).overflowX;
      if (ovx === 'auto' || ovx === 'scroll') return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

/**
 * Horizontal swipe gesture hook (used for tab switching & swipe-right-to-go-back on mobile detail sheets).
 * Carefully locks axis so vertical scrolling is never hijacked.
 */
export function useHorizontalSwipe(opts: {
  enabled?: boolean;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  threshold?: number;
  ignoreNestedScroll?: boolean;
}) {
  const { enabled = true, onSwipeLeft, onSwipeRight, threshold = 64, ignoreNestedScroll = true } = opts;
  const startRef = useRef<{ x: number; y: number; t: number; locked: 'x' | 'y' | null } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  const onTouchStart = (e: React.TouchEvent) => {
    if (!enabled || e.touches.length !== 1) return;
    if (ignoreNestedScroll && shouldIgnoreSwipeTarget(e.target)) return;
    const touch = e.touches[0];
    startRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now(), locked: null };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const st = startRef.current;
    if (!st || !enabled || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - st.x;
    const dy = touch.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.35) {
        st.locked = 'x';
      } else {
        st.locked = 'y';
        startRef.current = null;
        setDragOffset(0);
        return;
      }
    }

    if (st.locked === 'x') {
      // Allow visual feedback only in directions that have a handler
      if (dx > 0 && !onSwipeRight) {
        setDragOffset(0);
        return;
      }
      if (dx < 0 && !onSwipeLeft) {
        setDragOffset(0);
        return;
      }
      setDragOffset(Math.max(-96, Math.min(96, dx * 0.42)));
    }
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const st = startRef.current;
    startRef.current = null;
    setDragOffset(0);
    if (!st || st.locked !== 'x' || !enabled) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - st.x;
    const dt = Math.max(1, Date.now() - st.t);
    const velocity = Math.abs(dx) / dt;
    const passed = Math.abs(dx) >= threshold || (Math.abs(dx) >= 38 && velocity > 0.42);
    if (!passed) return;
    if (dx < 0 && onSwipeLeft) onSwipeLeft();
    else if (dx > 0 && onSwipeRight) onSwipeRight();
  };

  const onTouchCancel = () => {
    startRef.current = null;
    setDragOffset(0);
  };

  return {
    dragOffset,
    handlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
    },
  };
}

/**
 * Swipeable task row:
 * - Swipe right -> toggle Done (green feedback)
 * - Swipe left  -> start Focus (orange feedback)
 * Prevents accidental tab-swipe via data-no-tab-swipe when row drag engages.
 */
export const SwipeableTaskRow: React.FC<{
  done: boolean;
  onToggleDone: () => void;
  onStartFocus?: () => void;
  children: React.ReactNode;
}> = ({ done, onToggleDone, onStartFocus, children }) => {
  const startRef = useRef<{ x: number; y: number; locked: 'x' | 'y' | null } | null>(null);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startRef.current = { x: t.clientX, y: t.clientY, locked: null };
  };

  const onTouchMove = (e: React.TouchEvent) => {
    const st = startRef.current;
    if (!st || e.touches.length !== 1) return;
    const t = e.touches[0];
    const diffX = t.clientX - st.x;
    const diffY = t.clientY - st.y;

    if (!st.locked) {
      if (Math.abs(diffX) < 12 && Math.abs(diffY) < 12) return;
      if (Math.abs(diffX) > Math.abs(diffY) * 1.4) {
        st.locked = 'x';
        setDragging(true);
      } else {
        st.locked = 'y';
        startRef.current = null;
        return;
      }
    }

    if (st.locked === 'x') {
      e.stopPropagation();
      const maxLeft = onStartFocus ? -96 : 0;
      setDx(Math.max(maxLeft, Math.min(96, diffX)));
    }
  };

  const finish = () => {
    const st = startRef.current;
    const finalDx = dx;
    startRef.current = null;
    setDragging(false);
    setDx(0);
    if (!st || st.locked !== 'x') return;
    if (finalDx >= 66) {
      onToggleDone();
    } else if (finalDx <= -66 && onStartFocus) {
      onStartFocus();
    }
  };

  const rightActive = dx > 12;
  const leftActive = dx < -12 && !!onStartFocus;

  return (
    <div
      className="relative overflow-hidden"
      data-no-tab-swipe={dragging ? 'true' : undefined}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={finish}
      onTouchCancel={finish}
    >
      {/* Background swipe action reveals */}
      {(rightActive || leftActive) && (
        <div
          className="absolute inset-0 flex items-center justify-between px-4 text-xs font-semibold pointer-events-none"
          style={{
            background: rightActive
              ? 'rgba(88, 214, 56, 0.22)'
              : 'rgba(255, 130, 0, 0.24)',
            borderLeft: rightActive ? '3px solid var(--bar-green)' : undefined,
            borderRight: leftActive ? '3px solid var(--orange)' : undefined,
          }}
        >
          <span
            className="flex items-center gap-1.5"
            style={{ color: 'var(--bar-green)', opacity: rightActive ? Math.min(1, dx / 60) : 0 }}
          >
            {done ? <RotateCcw size={15} /> : <Check size={16} />}
            {done ? 'Вернуть' : 'Выполнить'}
          </span>
          <span
            className="flex items-center gap-1.5"
            style={{ color: 'var(--orange)', opacity: leftActive ? Math.min(1, -dx / 60) : 0 }}
          >
            В фокус <Play size={14} />
          </span>
        </div>
      )}

      <div
        style={{
          transform: dx ? `translateX(${dx}px)` : undefined,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(.16, 1, .3, 1)',
        }}
      >
        {children}
      </div>
    </div>
  );
};

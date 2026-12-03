import { useEffect, useRef, useState } from 'react';
import { moveTo } from '../lib/order';

/** How long a finger has to rest on an item before it lifts, so a swipe still scrolls. */
const HOLD_MS = 350;
/** How far a mouse has to move before a press becomes a drag (a smaller move is a click). */
const MOUSE_SLOP = 5;
/** A finger that moves this far before the hold is over is scrolling, not dragging. */
const TOUCH_SLOP = 8;

/**
 * Drag to reorder a short list of buttons, with a mouse or a finger. The list reorders live
 * while dragging; on release `onDone` gets the new order. A press that turns into a drag does
 * not also count as a click.
 */
export function useReorder(ids: string[], onDone: (ids: string[]) => void) {
  const [live, setLive] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const liveRef = useRef<string[] | null>(null);
  const dragged = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const order = live ?? ids;

  const start = (id: string) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || ids.length < 2) return;
    const el = e.currentTarget;
    const container = el.parentElement;
    if (!container) return;
    const touch = e.pointerType !== 'mouse';
    const x0 = e.clientX;
    const y0 = e.clientY;
    let active = false;
    dragged.current = false;

    const lift = () => {
      active = true;
      dragged.current = true;
      liveRef.current = [...ids];
      setLive(liveRef.current);
      setDragId(id);
      document.body.classList.add('is-dragging');
      navigator.vibrate?.(10);
    };
    const timer = touch ? window.setTimeout(lift, HOLD_MS) : 0;

    const onMove = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - x0, ev.clientY - y0);
      if (!active) {
        if (touch && dist > TOUCH_SLOP) return end();
        if (!touch && dist > MOUSE_SLOP) lift();
        if (!active) return;
      }
      // The item under the pointer, by the middle of each one, decides the new place.
      const rows = [...container.querySelectorAll<HTMLElement>('[data-reorder-id]')];
      const horizontal = getComputedStyle(container).flexDirection.startsWith('row') && getComputedStyle(container).display.includes('flex');
      let to = rows.length;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect();
        if ((horizontal ? ev.clientX : ev.clientY) < (horizontal ? r.left + r.width / 2 : r.top + r.height / 2)) {
          to = i;
          break;
        }
      }
      const current = liveRef.current ?? ids;
      // `to` counts the dragged item itself; past its own place, the slot it leaves closes up.
      const next = moveTo(current, id, to > current.indexOf(id) ? to - 1 : to);
      if (next.join() !== current.join()) {
        liveRef.current = next;
        setLive(next);
      }
    };
    // While a finger drags, the page must not scroll under it.
    const onTouchMove = (ev: TouchEvent) => {
      if (active) ev.preventDefault();
    };
    const end = () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('touchmove', onTouchMove);
      document.body.classList.remove('is-dragging');
      cleanup.current = null;
    };
    const finish = () => {
      end();
      // The click that belongs to this release (if any) fires before a timer does; after
      // that, nothing is left to swallow, whatever element the release landed on.
      if (active) window.setTimeout(() => (dragged.current = false), 0);
      if (active && liveRef.current) onDone(liveRef.current);
      liveRef.current = null;
      setLive(null);
      setDragId(null);
    };
    const cancel = () => {
      end();
      liveRef.current = null;
      setLive(null);
      setDragId(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    cleanup.current = end;
  };

  /** Props for each draggable item. */
  const itemProps = (id: string) => ({
    'data-reorder-id': id,
    onPointerDown: start(id),
    // A drag is not a click.
    onClickCapture: (e: React.MouseEvent) => {
      if (dragged.current) {
        e.stopPropagation();
        e.preventDefault();
        dragged.current = false;
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      if (dragId) e.preventDefault();
    },
  });

  return { order, dragId, itemProps };
}

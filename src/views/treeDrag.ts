import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { placeBlocked } from '../lib/store';
import { childrenOf, parentOf, type Index } from '../lib/tree';
import type { Item } from '../lib/types';
import { setExpanded, store } from '../state';

/**
 * Where a dragged item lands: above or below a row (as its sibling), inside it as the last
 * child, or as the first child of an open branch (the gap just below an open parent).
 */
export type DropPos = 'before' | 'after' | 'inside' | 'first';

export interface DragState {
  id: string;
  title: string;
  x: number;
  y: number;
  target: { id: string; pos: DropPos } | null;
  /** Why the drop is not allowed here, or null when it is. */
  blocked: string | null;
}

/** The parent and position a drop means. */
export function dropPlace(ix: Index, dragged: Item, target: Item, pos: DropPos): { parentId: string | null; index: number } {
  if (pos === 'inside' || pos === 'first') {
    const kids = childrenOf(ix, target.id).filter((k) => k.id !== dragged.id);
    return { parentId: target.id, index: pos === 'first' ? 0 : kids.length };
  }
  const parent = parentOf(ix, target);
  const parentId = parent ? parent.id : null;
  const sibs = childrenOf(ix, parentId).filter((s) => s.id !== dragged.id);
  const at = sibs.findIndex((s) => s.id === target.id);
  return { parentId, index: pos === 'before' ? at : at + 1 };
}

const START_DISTANCE = 4;
const EDGE = 64;
const OPEN_AFTER_MS = 650;

/** Drag and drop for the outline, driven by pointer events so it works with mouse and touch. */
export function useTreeDrag(ix: Index) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const live = useRef<{ start: { x: number; y: number }; item: Item; state: DragState | null } | null>(null);
  const hover = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const raf = useRef(0);
  const ixRef = useRef(ix);
  ixRef.current = ix;

  const clearHover = () => {
    if (hover.current) clearTimeout(hover.current.timer);
    hover.current = null;
  };

  const locate = (x: number, y: number) => {
    const l = live.current;
    if (!l || !l.state) return;
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop-id]');
    let target: DragState['target'] = null;
    let blocked: string | null = null;
    const t = row ? ixRef.current.byId.get(row.dataset.dropId!) : undefined;
    if (row && t) {
      const r = row.getBoundingClientRect();
      const rel = (y - r.top) / r.height;
      const openWithKids = row.dataset.open === 'true';
      let pos: DropPos;
      if (t.kind === 'task') pos = rel < 0.5 ? 'before' : 'after';
      else if (rel < 0.28) pos = 'before';
      else if (rel > 0.72) pos = openWithKids ? 'first' : 'after';
      else pos = 'inside';
      target = { id: t.id, pos };
      if (t.id === l.item.id) blocked = '';
      else blocked = placeBlocked(ixRef.current, l.item, dropPlace(ixRef.current, l.item, t, pos).parentId);

      // Resting over a closed branch opens it, so deeper places can be reached.
      if (pos === 'inside' && row.dataset.closed === 'true') {
        if (hover.current?.id !== t.id) {
          clearHover();
          hover.current = { id: t.id, timer: setTimeout(() => setExpanded(t.id, true), OPEN_AFTER_MS) };
        }
      } else clearHover();
    } else clearHover();
    l.state = { ...l.state, x, y, target, blocked };
    setDrag(l.state);
  };

  // Scrolls the page while the pointer rests near its top or bottom edge.
  const tick = () => {
    const l = live.current;
    if (!l?.state) return;
    const main = document.querySelector<HTMLElement>('.main');
    if (main) {
      const r = main.getBoundingClientRect();
      const { y } = l.state;
      const step = y < r.top + EDGE ? -(r.top + EDGE - y) / 4 : y > r.bottom - EDGE ? (y - (r.bottom - EDGE)) / 4 : 0;
      if (step) {
        main.scrollTop += step;
        locate(l.state.x, l.state.y);
      }
    }
    raf.current = requestAnimationFrame(tick);
  };

  const finish = (commit: boolean) => {
    const l = live.current;
    live.current = null;
    cancelAnimationFrame(raf.current);
    clearHover();
    document.body.classList.remove('is-dragging');
    setDrag(null);
    const s = l?.state;
    if (!commit || !s?.target || s.blocked !== null) return;
    const target = ixRef.current.byId.get(s.target.id);
    if (!target) return;
    const { parentId, index } = dropPlace(ixRef.current, l!.item, target, s.target.pos);
    if (store.placeItem(l!.item.id, parentId, index) && parentId) setExpanded(parentId, true);
  };

  useEffect(() => {
    if (!drag) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag]);

  useEffect(() => () => finish(false), []);

  /** Spread onto the grip of a row. */
  const gripProps = (item: Item) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      live.current = { start: { x: e.clientX, y: e.clientY }, item, state: null };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const l = live.current;
      if (!l) return;
      if (!l.state) {
        if (Math.hypot(e.clientX - l.start.x, e.clientY - l.start.y) < START_DISTANCE) return;
        l.state = { id: item.id, title: item.title, x: e.clientX, y: e.clientY, target: null, blocked: null };
        document.body.classList.add('is-dragging');
        raf.current = requestAnimationFrame(tick);
      }
      locate(e.clientX, e.clientY);
    },
    onPointerUp: () => finish(true),
    onPointerCancel: () => finish(false),
    onClick: (e: ReactPointerEvent<HTMLElement> | React.MouseEvent) => e.stopPropagation(),
  });

  return { drag, gripProps };
}

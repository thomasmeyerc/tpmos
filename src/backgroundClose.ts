import { useEffect } from 'react';

/**
 * What a click in the middle column may land on without closing the item panel: anything that
 * does something itself (opens another item, ticks, types, drags, draws dates on the timeline).
 */
const ACTIVE = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  'label',
  'summary',
  '[contenteditable]',
  '[role]',
  '[tabindex]',
  '.row',
  '.trow',
  '.tl-track',
  '.tl-bar',
].join(', ');

/** True when a click on this element is a click on empty background. */
export function isBackground(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element) || !root.contains(target)) return false;
  const hit = target.closest(ACTIVE);
  return !hit || !root.contains(hit);
}

/**
 * Closes the item panel when the empty background of the middle column is clicked, the way a
 * click beside a sheet puts it away. Leaves it open when the click selected text, or when it only
 * closed a menu or dialog that was open.
 */
export function useCloseOnBackground(selector: string, open: boolean, close: () => void) {
  useEffect(() => {
    const root = document.querySelector(selector);
    if (!open || !root) return;
    let overlay = false;
    const down = () => {
      overlay = !!document.querySelector('.popover, .modal');
    };
    const click = (e: Event) => {
      if (overlay || !isBackground(e.target, root)) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && root.contains(sel.anchorNode)) return;
      close();
    };
    // On the window, so this runs before a menu's own outside-press handler takes the menu away.
    window.addEventListener('pointerdown', down, true);
    root.addEventListener('click', click);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      root.removeEventListener('click', click);
    };
  }, [selector, open, close]);
}

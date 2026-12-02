import { useEffect, useRef, useState } from 'react';
import { Icon } from './bits';

/** How far (px, after resistance) the page has to be pulled before letting go reloads it. */
const THRESHOLD = 70;
const MAX = 110;

/** Fetch a newer app version if one is out, but never hold up the reload for long. */
async function reload() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await Promise.race([reg.update(), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    // Offline or no worker: the reload below still works from the cache.
  }
  window.location.reload();
}

/**
 * Pull down at the top of the page to reload the app, as in most phone apps. A home-screen app
 * on iPhone has no browser reload button, so this is the way to get a fresh start there.
 */
export function PullToRefresh({ scroller }: { scroller: string }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const pullRef = useRef(0);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(scroller);
    if (!el) return;
    let startY: number | null = null;
    let startX = 0;
    let active = false;

    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };

    const onStart = (e: TouchEvent) => {
      startY = null;
      active = false;
      if (e.touches.length !== 1 || el.scrollTop > 0) return;
      if (document.querySelector('.modal') || document.body.classList.contains('is-dragging')) return;
      const t = e.target as HTMLElement;
      // Leave text fields alone, and inner areas that scroll on their own until they are at the top.
      if (t.closest('input, textarea, select, [contenteditable="true"], .grip, [draggable="true"]')) return;
      for (let n: HTMLElement | null = t; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
    };

    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (!active) {
        // Only a clear downward pull counts; a sideways swipe or an upward scroll does not.
        if (dy < 8 || Math.abs(dx) > dy || el.scrollTop > 0) {
          if (dy < 0 || Math.abs(dx) > 8) startY = null;
          return;
        }
        active = true;
      }
      e.preventDefault();
      set(Math.min(MAX, Math.max(0, (dy - 8) * 0.5)));
    };

    const onEnd = () => {
      if (!active) {
        startY = null;
        return;
      }
      active = false;
      startY = null;
      if (pullRef.current >= THRESHOLD) {
        setBusy(true);
        set(THRESHOLD);
        void reload();
      } else {
        set(0);
      }
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [scroller]);

  if (pull === 0 && !busy) return null;
  const ready = pull >= THRESHOLD;
  return (
    <div
      className={`ptr${busy ? ' is-busy' : ''}${ready ? ' is-ready' : ''}`}
      style={{ transform: `translate(-50%, ${pull}px)`, opacity: Math.min(1, pull / 40) }}
      role="status"
      aria-label={busy ? 'Reloading' : ready ? 'Release to reload' : 'Pull to reload'}
    >
      <span className="ptr-icon" style={busy ? undefined : { transform: `rotate(${(pull / THRESHOLD) * 270}deg)` }}>
        <Icon name="repeat" size={18} />
      </span>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';

/** How far (px, after resistance) the page has to be pulled before letting go reloads it. */
const THRESHOLD = 64;
/** Rubber band: the further you pull, the less the page follows, as on iOS. */
const BAND = 420;
const SPOKES = 12;
/** Keep the spinner on screen for a moment, so a fast reload does not look like a glitch. */
const MIN_SPIN_MS = 600;

const rubber = (dy: number) => (1 - 1 / ((dy * 0.55) / BAND + 1)) * BAND;

/** Fetch a newer app version if one is out, but never hold up the reload for long. */
async function reload() {
  const shown = new Promise((r) => setTimeout(r, MIN_SPIN_MS));
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await Promise.race([reg.update(), new Promise((r) => setTimeout(r, 1500))]);
  } catch {
    // Offline or no worker: the reload below still works from the cache.
  }
  await shown;
  window.location.reload();
}

/** The iOS-style activity indicator: spokes appear one by one while pulling, then it spins. */
function Spinner({ progress, spinning }: { progress: number; spinning: boolean }) {
  const shown = spinning ? SPOKES : Math.round(progress * SPOKES);
  return (
    <svg className="ptr-spinner" width="26" height="26" viewBox="-13 -13 26 26" aria-hidden="true">
      {Array.from({ length: SPOKES }, (_, i) => (
        <line
          key={i}
          x1="0"
          y1="-5.5"
          x2="0"
          y2="-11"
          transform={`rotate(${i * (360 / SPOKES)})`}
          // While spinning, the spokes fade around the circle like the native one.
          opacity={spinning ? 0.25 + (0.75 * i) / (SPOKES - 1) : i < shown ? 0.85 : 0}
        />
      ))}
    </svg>
  );
}

/**
 * Pull down at the top of the page to reload the app, as in most phone apps. A home-screen app
 * on iPhone has no browser reload button, so this is the way to get a fresh start there.
 * The page itself slides down and a spinner appears in the space above it.
 */
export function PullToRefresh({ scroller }: { scroller: string }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState<{ left: number; top: number } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>(scroller);
    if (!el) return;
    let startY: number | null = null;
    let startX = 0;
    let active = false;
    let settleTimer = 0;

    const set = (v: number, settle = false) => {
      pullRef.current = v;
      setPull(v);
      el.classList.toggle('ptr-settle', settle);
      if (v > 0) {
        el.classList.add('ptr-on');
        el.style.setProperty('--ptr-y', `${v}px`);
      } else if (settle) {
        // Let the page spring back before the transform is removed.
        el.style.setProperty('--ptr-y', '0px');
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(() => {
          if (pullRef.current === 0) el.classList.remove('ptr-on', 'ptr-settle');
        }, 400);
      } else {
        el.classList.remove('ptr-on');
      }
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
        const r = el.getBoundingClientRect();
        // The gap opens just above the first thing on the page (below the status bar).
        const first = [...el.children].find((c) => !c.classList.contains('ptr'));
        setBox({ left: r.left + r.width / 2, top: first ? first.getBoundingClientRect().top : r.top });
      }
      e.preventDefault();
      set(rubber(Math.max(0, dy - 8)));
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
        set(THRESHOLD, true);
        void reload();
      } else {
        set(0, true);
      }
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      window.clearTimeout(settleTimer);
      el.classList.remove('ptr-on', 'ptr-settle');
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [scroller]);

  if (pull === 0 && !busy) return null;
  const progress = Math.min(1, pull / THRESHOLD);
  const ready = pull >= THRESHOLD;
  const label = busy ? 'Refreshing' : ready ? 'Release to refresh' : 'Pull to refresh';
  return (
    <div
      className={`ptr${busy ? ' is-busy' : ''}${ready ? ' is-ready' : ''}`}
      // Sits in the space the page leaves behind, and drifts down a little with it.
      style={{
        left: box?.left ?? '50%',
        top: box?.top ?? 0,
        height: Math.max(pull, 0),
        opacity: busy ? 1 : Math.min(1, Math.max(0, (pull - 8) / 28)),
      }}
      role="status"
      aria-live="polite"
    >
      <Spinner progress={progress} spinning={busy} />
      {/* The words fade in once the spinner is fully out, so the two never crowd each other. */}
      <span className="ptr-label" style={{ opacity: busy ? 1 : Math.min(1, Math.max(0, (pull - 44) / 16)) }}>
        {label}
      </span>
    </div>
  );
}

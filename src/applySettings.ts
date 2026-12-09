import { setClock, setDateFormat, setWeekStartsOn } from './lib/dates';
import { DEFAULT_LEVEL_NAMES, getSettings, subscribeSettings, type Settings } from './lib/settings';
import { setStaleDays } from './lib/tree';
import { KINDS, KIND_LABEL } from './lib/types';

const systemDark = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolvedTheme(s: Settings): 'light' | 'dark' {
  if (s.theme !== 'system') return s.theme;
  return systemDark?.matches ? 'dark' : 'light';
}

/** Puts the settings into effect: on the page as attributes the stylesheet reads, and in the app's logic. */
function apply() {
  const s = getSettings();
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme(s);
  root.dataset.accent = s.accent;
  root.dataset.text = s.textSize;
  root.dataset.density = s.density;
  root.dataset.headings = s.expressiveHeadings ? 'expressive' : 'plain';
  root.dataset.motion = s.reduceMotion ? 'reduce' : 'auto';
  root.dataset.notefont = s.noteFont;
  const paper = getComputedStyle(root).getPropertyValue('--paper').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper || '#edf0f3');

  for (const k of KINDS) KIND_LABEL[k] = s.levelNames[k]?.trim() || DEFAULT_LEVEL_NAMES[k];
  setWeekStartsOn(s.weekStartsOn);
  setClock(s.clock);
  setDateFormat(s.dateFormat);
  setStaleDays(s.checkInDays);
}

export function initSettings() {
  apply();
  subscribeSettings(apply);
  systemDark?.addEventListener('change', apply);
}

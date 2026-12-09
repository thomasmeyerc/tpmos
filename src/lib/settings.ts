import { DATE_FORMATS, type DateFormat } from './dates';
import type { Kind } from './types';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Accent = 'blue' | 'amber' | 'violet' | 'graphite';
export type TextSize = 'small' | 'default' | 'large' | 'larger';
export type Density = 'comfortable' | 'compact';
export type NoteFont = 'sans' | 'serif' | 'mono';
/** The views that can be placed and ordered in the menu. */
export type MenuView = 'pyramid' | 'today' | 'habits' | 'timeline' | 'stats' | 'notes';

export interface Settings {
  theme: ThemeChoice;
  accent: Accent;
  textSize: TextSize;
  density: Density;
  reduceMotion: boolean;
  noteFont: NoteFont;

  /** The menu, in order. Views left out are hidden. */
  menu: MenuView[];
  /** The four views in the iPhone tab bar; the rest go under More. */
  tabs: MenuView[];
  /** Every view this copy of the settings has seen, so views added later join the menu once. */
  menuSeen: MenuView[];
  /** 'last' reopens the view that was open last time. */
  startView: MenuView | 'last';
  showCounts: boolean;

  /** How many levels of the outline are open until you open or close them yourself. */
  openDepth: number;
  showDates: boolean;
  showProgress: boolean;
  /** The path to the top under each task in lists. */
  showPaths: boolean;
  levelNames: Record<Kind, string>;

  showDoneToday: boolean;
  /** After this many days an ongoing rating asks for a new check-in. */
  checkInDays: number;
  /** 1 = Monday, 0 = Sunday. */
  weekStartsOn: 0 | 1;
  clock: '24h' | '12h';
  /** How dates are written in date fields. */
  dateFormat: DateFormat;

  /** Reminders on this device (push notifications, sent on a schedule). */
  reminders: boolean;
  /** "HH:MM" for the morning list of today's tasks, or null for none. */
  morningAt: string | null;
  /** "HH:MM" for the evening nudge about habits left, or null for none. */
  eveningAt: string | null;
}

export const MENU_VIEWS: MenuView[] = ['pyramid', 'today', 'habits', 'timeline', 'stats', 'notes'];
/** The views that existed before the menu remembered what it had seen. */
const FIRST_VIEWS: MenuView[] = ['pyramid', 'today', 'timeline', 'stats', 'notes'];

export const DEFAULT_LEVEL_NAMES: Record<Kind, string> = {
  goal: 'Goal',
  objective: 'Objective',
  initiative: 'Initiative',
  task: 'Task',
};

export const DEFAULTS: Settings = {
  theme: 'system',
  accent: 'blue',
  textSize: 'default',
  density: 'comfortable',
  reduceMotion: false,
  noteFont: 'sans',
  menu: [...MENU_VIEWS],
  tabs: ['pyramid', 'today', 'habits', 'notes'],
  menuSeen: [...MENU_VIEWS],
  startView: 'last',
  showCounts: true,
  openDepth: 2,
  showDates: true,
  showProgress: true,
  showPaths: true,
  levelNames: { ...DEFAULT_LEVEL_NAMES },
  showDoneToday: true,
  checkInDays: 7,
  weekStartsOn: 1,
  clock: '24h',
  dateFormat: 'dd/mm/yyyy',
  reminders: false,
  morningAt: '07:30',
  eveningAt: '20:00',
};

const KEY = 'lifeos.settings';

function load(): Settings {
  try {
    return readSettings(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    // Settings are a convenience; defaults are used without them.
    return readSettings({});
  }
}

/**
 * Turns a saved copy of the settings into valid settings, so an old copy never breaks the app:
 * settings and views that were removed are dropped, and views added since join the menu once.
 */
export function readSettings(stored: unknown): Settings {
  const saved = (stored && typeof stored === 'object' ? stored : {}) as Partial<Settings>;
  const s: Settings = { ...DEFAULTS, ...saved, levelNames: { ...DEFAULT_LEVEL_NAMES } };
  // Amber was the default before the Klar design. A copy saved back then (it still has the
  // heading switch that design removed) moves to the new default; amber chosen since is kept.
  if ('expressiveHeadings' in saved && saved.accent === 'amber') s.accent = 'blue';
  // Settings that no longer exist are dropped rather than carried along.
  for (const k of Object.keys(s)) if (!(k in DEFAULTS)) delete (s as unknown as Record<string, unknown>)[k];
  // Only the levels that exist; a name kept from a removed level (Area) is dropped.
  for (const k of Object.keys(DEFAULT_LEVEL_NAMES) as Kind[]) {
    const v = (saved.levelNames as Partial<Record<Kind, string>> | undefined)?.[k];
    if (typeof v === 'string') s.levelNames[k] = v;
  }
  s.menu = (Array.isArray(s.menu) ? s.menu : DEFAULTS.menu).filter((v) => MENU_VIEWS.includes(v));
  // A view added in a newer version appears once, right after its neighbour in the default order.
  const seen = Array.isArray(saved.menuSeen) ? saved.menuSeen : saved.menu ? FIRST_VIEWS : MENU_VIEWS;
  for (const v of MENU_VIEWS) {
    if (seen.includes(v) || s.menu.includes(v)) continue;
    const before = MENU_VIEWS.slice(0, MENU_VIEWS.indexOf(v)).reverse().find((b) => s.menu.includes(b));
    s.menu.splice(before ? s.menu.indexOf(before) + 1 : 0, 0, v);
  }
  s.menuSeen = [...MENU_VIEWS];
  if (!s.menu.length) s.menu = [...DEFAULTS.menu];
  if (!DATE_FORMATS.includes(s.dateFormat)) s.dateFormat = DEFAULTS.dateFormat;
  if (!MENU_VIEWS.includes(s.startView as MenuView) && s.startView !== 'last') s.startView = 'last';
  s.tabs = (Array.isArray(s.tabs) ? s.tabs : DEFAULTS.tabs).filter((v) => s.menu.includes(v)).slice(0, 4);
  return s;
}

let current = load();
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  return current;
}

export function subscribeSettings(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  // Hiding a view also takes it out of the tab bar.
  current.tabs = current.tabs.filter((v) => current.menu.includes(v));
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Not saved, but still applied for this session.
  }
  for (const fn of listeners) fn();
}

export function resetSettings() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
  current = { ...DEFAULTS, levelNames: { ...DEFAULT_LEVEL_NAMES } };
  for (const fn of listeners) fn();
}

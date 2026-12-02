import type { Kind } from './types';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Accent = 'amber' | 'blue' | 'violet' | 'graphite';
export type TextSize = 'small' | 'default' | 'large' | 'larger';
export type Density = 'comfortable' | 'compact';
export type NoteFont = 'sans' | 'serif' | 'mono';
/** The views that can be placed and ordered in the menu. */
export type MenuView = 'pyramid' | 'today' | 'timeline' | 'review' | 'stats' | 'inbox' | 'notes';

export interface Settings {
  theme: ThemeChoice;
  accent: Accent;
  textSize: TextSize;
  density: Density;
  /** Use the expressive heading typeface, or the reading face for everything. */
  expressiveHeadings: boolean;
  reduceMotion: boolean;
  noteFont: NoteFont;

  /** The menu, in order. Views left out are hidden. */
  menu: MenuView[];
  /** The four views in the iPhone tab bar; the rest go under More. */
  tabs: MenuView[];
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

  /** How many days ahead To do looks. */
  horizon: number;
  showDoneToday: boolean;
  /** After this many days an ongoing rating asks for a new check-in. */
  checkInDays: number;
  /** 1 = Monday, 0 = Sunday. */
  weekStartsOn: 0 | 1;
  clock: '24h' | '12h';
}

export const MENU_VIEWS: MenuView[] = ['pyramid', 'today', 'timeline', 'review', 'stats', 'inbox', 'notes'];

export const DEFAULT_LEVEL_NAMES: Record<Kind, string> = {
  goal: 'Goal',
  area: 'Area',
  objective: 'Objective',
  initiative: 'Initiative',
  task: 'Task',
};

export const DEFAULTS: Settings = {
  theme: 'system',
  accent: 'amber',
  textSize: 'default',
  density: 'comfortable',
  expressiveHeadings: true,
  reduceMotion: false,
  noteFont: 'sans',
  menu: [...MENU_VIEWS],
  tabs: ['pyramid', 'today', 'notes', 'inbox'],
  startView: 'last',
  showCounts: true,
  openDepth: 2,
  showDates: true,
  showProgress: true,
  showPaths: true,
  levelNames: { ...DEFAULT_LEVEL_NAMES },
  horizon: 7,
  showDoneToday: true,
  checkInDays: 7,
  weekStartsOn: 1,
  clock: '24h',
};

const KEY = 'lifeos.settings';

/** Reads saved settings, keeping only values that are still valid, so an old copy never breaks the app. */
function load(): Settings {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    // Settings are a convenience; defaults are used without them.
  }
  const s: Settings = { ...DEFAULTS, ...saved, levelNames: { ...DEFAULT_LEVEL_NAMES, ...(saved.levelNames ?? {}) } };
  s.menu = (Array.isArray(s.menu) ? s.menu : DEFAULTS.menu).filter((v) => MENU_VIEWS.includes(v));
  if (!s.menu.length) s.menu = [...DEFAULTS.menu];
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

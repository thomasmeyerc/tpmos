import { useSyncExternalStore } from 'react';
import { defaultPersistence } from './lib/db';
import { EMPTY_FILTER, type ItemFilter } from './lib/filter';
import { Store } from './lib/store';
import { getSettings, subscribeSettings } from './lib/settings';
import { getSyncState, subscribeSync } from './lib/sync';

export const store = new Store(defaultPersistence());

export function useData() {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** Set when a newer version of the app has been downloaded and is ready to show. */
let updateReady = false;
const updateListeners = new Set<() => void>();
export function markUpdateReady() {
  updateReady = true;
  for (const fn of updateListeners) fn();
}
export function useUpdateReady() {
  return useSyncExternalStore(
    (fn) => {
      updateListeners.add(fn);
      return () => updateListeners.delete(fn);
    },
    () => updateReady,
  );
}

export function useSettings() {
  return useSyncExternalStore(subscribeSettings, getSettings);
}

export function useSync() {
  return useSyncExternalStore(subscribeSync, getSyncState);
}

export type View = 'pyramid' | 'today' | 'habits' | 'timeline' | 'stats' | 'notes' | 'about' | 'settings';

export interface Ui {
  view: View;
  /** The item open in the detail panel. */
  selectedId: string | null;
  /** Branches the user opened or closed by hand; anything else follows the default. */
  expanded: Record<string, boolean>;
  /** How the Pyramid view draws the pyramid. */
  pyramidMode: 'nested' | 'overview';
  /** The note open in Notes. */
  noteId: string | null;
  /** The filter and sort on each screen that has one. */
  filters: Record<string, ItemFilter>;
  /** Filters saved under a name, per screen. */
  saved: Record<string, SavedFilter[]>;
  /** How the note list is sorted. */
  noteSort: 'edited' | 'created' | 'title';
}

export interface SavedFilter {
  id: string;
  name: string;
  filter: ItemFilter;
}

const KEY = 'workos.ui';

function load(): Ui {
  const start = getSettings().startView;
  const base: Ui = {
    view: 'pyramid',
    selectedId: null,
    expanded: {},
    pyramidMode: 'nested',
    noteId: null,
    filters: {},
    saved: {},
    noteSort: 'edited',
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    // Review and Inbox were removed; a saved view of either opens the pyramid.
    if (saved.view === 'review' || saved.view === 'inbox') saved.view = 'pyramid';
    // Outline is now called Nested. The drawn pyramid (once Stacked, once the Map) became the Overview.
    if (saved.pyramidMode === 'outline') saved.pyramidMode = 'nested';
    if (['stack', 'graph', 'pyramid'].includes(saved.pyramidMode)) saved.pyramidMode = 'overview';
    // Focus was removed; a saved focus is forgotten.
    delete saved.scopeId;
    return { ...base, ...saved, selectedId: null, ...(start !== 'last' ? { view: start } : {}), ...linkedView() };
  } catch {
    return { ...base, ...linkedView() };
  }
}

const VIEWS: View[] = ['pyramid', 'today', 'habits', 'timeline', 'stats', 'notes', 'about', 'settings'];

/** A view named in the address (?view=today), as a tapped reminder opens the app. Read once, then cleared. */
function linkedView(): { view?: View } {
  try {
    const url = new URL(location.href);
    const v = url.searchParams.get('view') as View | null;
    if (!v) return {};
    url.searchParams.delete('view');
    history.replaceState(null, '', url.href);
    return VIEWS.includes(v) ? { view: v } : {};
  } catch {
    return {};
  }
}

let ui = load();
const listeners = new Set<() => void>();

function setUi(patch: Partial<Ui>) {
  ui = { ...ui, ...patch };
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        view: ui.view,
        expanded: ui.expanded,
        pyramidMode: ui.pyramidMode,
        noteId: ui.noteId,
        filters: ui.filters,
        saved: ui.saved,
        noteSort: ui.noteSort,
      }),
    );
  } catch {
    // Remembering the last view is a convenience; the app works without it.
  }
  for (const fn of listeners) fn();
}

export function useUi() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => ui,
  );
}

export const go = (view: View) => setUi({ view });

/** Set when Settings should open at the sync form; Settings reads and clears it. */
let syncWanted = false;
export const goToSync = () => {
  syncWanted = true;
  setUi({ view: 'settings' });
};
export const takeSyncWanted = () => {
  const w = syncWanted;
  syncWanted = false;
  return w;
};
export const openItem = (id: string | null) => setUi({ selectedId: id });
export const setPyramidMode = (pyramidMode: Ui['pyramidMode']) => setUi({ pyramidMode });
export const openNote = (noteId: string | null) => setUi({ noteId });
export const setNoteSort = (noteSort: Ui['noteSort']) => setUi({ noteSort });

/** The filter on a screen; anything saved from an older version is filled in with defaults. */
export function filterFor(key: string): ItemFilter {
  return { ...EMPTY_FILTER, ...(ui.filters[key] ?? {}) };
}

export function setFilter(key: string, patch: Partial<ItemFilter>) {
  setUi({ filters: { ...ui.filters, [key]: { ...filterFor(key), ...patch } } });
}

/** Clears the conditions and the search; the sort stays as chosen. */
export function clearFilter(key: string) {
  const cur = filterFor(key);
  setUi({ filters: { ...ui.filters, [key]: { ...EMPTY_FILTER, sort: cur.sort, desc: cur.desc } } });
}

export function saveFilter(key: string, name: string) {
  const entry: SavedFilter = { id: Math.random().toString(36).slice(2), name: name.trim(), filter: filterFor(key) };
  setUi({ saved: { ...ui.saved, [key]: [...(ui.saved[key] ?? []), entry] } });
}

export function deleteSavedFilter(key: string, id: string) {
  setUi({ saved: { ...ui.saved, [key]: (ui.saved[key] ?? []).filter((s) => s.id !== id) } });
}

export function useFilter(key: string): ItemFilter {
  const { filters } = useUi();
  return { ...EMPTY_FILTER, ...(filters[key] ?? {}) };
}
export const setExpanded = (id: string, open: boolean) => setUi({ expanded: { ...ui.expanded, [id]: open } });
/** Opens every branch on the way to an item, so it can be seen in the nested list. */
export const revealPath = (ids: string[]) =>
  setUi({ expanded: { ...ui.expanded, ...Object.fromEntries(ids.map((id) => [id, true])) } });

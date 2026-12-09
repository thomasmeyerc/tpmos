import { addDays, endOfMonth } from './dates';
import { measuresOf } from './measures';
import { isOpen, pathOf, progress, type Index } from './tree';
import { RANK, type Day, type Item, type Kind, type Status } from './types';

/** Status as the filter sees it: an ongoing item has no status of its own, so it is its own state. */
export type StateKey = Status | 'ongoing';

/** When something is due (its end date), or whether it has dates at all. */
export type DateKey = 'any' | 'overdue' | 'today' | 'week' | 'month' | 'later' | 'none' | 'dated';

export const SORT_KEYS = ['manual', 'title', 'end', 'start', 'planned', 'status', 'kind', 'created', 'updated', 'progress'] as const;

export type SortKey = (typeof SORT_KEYS)[number];

export interface ItemFilter {
  text: string;
  kinds: Kind[];
  states: StateKey[];
  dates: DateKey;
  repeating: boolean;
  withNotes: boolean;
  /** Only items with key results, measures or KPIs. Missing in filters saved before measures. */
  measured?: boolean;
  sort: SortKey;
  /** Reverse the sort. */
  desc: boolean;
}

export const EMPTY_FILTER: ItemFilter = {
  text: '',
  kinds: [],
  states: [],
  dates: 'any',
  repeating: false,
  withNotes: false,
  measured: false,
  sort: 'manual',
  desc: false,
};

/**
 * A filter as saved, possibly by an older version, filled in with defaults. Conditions that no
 * longer exist (rating, needs a check-in) are dropped, and a sort that is gone falls back to the
 * pyramid order.
 */
export function withDefaults(saved: Partial<ItemFilter> | undefined): ItemFilter {
  const f = { ...EMPTY_FILTER, ...(saved ?? {}) } as ItemFilter & Record<string, unknown>;
  delete f.ratings;
  delete f.checkIn;
  if (!(SORT_KEYS as readonly string[]).includes(f.sort)) f.sort = 'manual';
  return f;
}

/** How many filter conditions are on (search and sort do not count). */
export function activeCount(f: ItemFilter): number {
  return (
    (f.kinds.length ? 1 : 0) +
    (f.states.length ? 1 : 0) +
    (f.dates !== 'any' ? 1 : 0) +
    Number(f.repeating) +
    Number(f.withNotes) +
    Number(!!f.measured)
  );
}

/** True when anything narrows the list: search text or a filter condition. */
export function isFiltering(f: ItemFilter): boolean {
  return f.text.trim() !== '' || activeCount(f) > 0;
}

export function stateOf(i: Item): StateKey {
  return i.ongoing ? 'ongoing' : i.status;
}

function dateMatch(i: Item, d: DateKey, now: Day): boolean {
  const open = i.ongoing || isOpen(i);
  switch (d) {
    case 'any':
      return true;
    case 'overdue':
      return open && !!i.end && i.end < now && !i.ongoing;
    case 'today':
      return open && ((!!i.end && i.end === now) || (!!i.planned && i.planned <= now));
    case 'week':
      return open && !!i.end && i.end >= now && i.end <= addDays(now, 6);
    case 'month':
      return open && !!i.end && i.end >= now && i.end <= endOfMonth(now);
    case 'later':
      return !!i.end && i.end > endOfMonth(now);
    case 'none':
      return !i.start && !i.end && !i.planned && !i.ongoing;
    case 'dated':
      return !!(i.start || i.end || i.planned);
  }
}

/** Does this one item meet every condition that is on? */
export function matches(i: Item, f: ItemFilter, now: Day): boolean {
  const q = f.text.trim().toLowerCase();
  if (q && !i.title.toLowerCase().includes(q) && !i.notes.toLowerCase().includes(q)) return false;
  if (f.kinds.length && !f.kinds.includes(i.kind)) return false;
  if (f.states.length && !f.states.includes(stateOf(i))) return false;
  if (!dateMatch(i, f.dates, now)) return false;
  if (f.repeating && !i.repeat) return false;
  if (f.withNotes && !i.notes.trim()) return false;
  if (f.measured && !measuresOf(i).length) return false;
  return true;
}

/**
 * For tree views: the items that match, plus everything above them, so a match is always shown
 * in its place in the pyramid. `context` holds the ones shown only for that reason.
 */
export function treeFilter(ix: Index, f: ItemFilter, now: Day): { keep: Set<string>; context: Set<string> } {
  const matched = new Set<string>();
  for (const it of ix.byId.values()) if (matches(it, f, now)) matched.add(it.id);
  const keep = new Set(matched);
  for (const id of matched) for (const p of pathOf(ix, id).slice(0, -1)) keep.add(p.id);
  const context = new Set([...keep].filter((id) => !matched.has(id)));
  return { keep, context };
}

const STATUS_ORDER: Record<StateKey, number> = { blocked: 0, active: 1, todo: 2, ongoing: 3, done: 4, dropped: 5 };

/**
 * How two items compare under a sort, or null for the manual (pyramid) order. Items missing the
 * value sorted on (no due date, no progress) always go last, whichever direction.
 */
export function comparator(ix: Index, sort: SortKey, desc: boolean): ((a: Item, b: Item) => number) | null {
  if (sort === 'manual') return null;
  const dir = desc ? -1 : 1;
  const missingLast = (a: string | number | null | undefined, b: string | number | null | undefined, cmp: number) => {
    const am = a === null || a === undefined || a === '';
    const bm = b === null || b === undefined || b === '';
    if (am || bm) return am === bm ? 0 : am ? 1 : -1;
    return cmp * dir;
  };
  const byTitle = (a: Item, b: Item) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  const ratio = (i: Item) => {
    const p = progress(ix, i.id);
    return p.total ? p.done / p.total : null;
  };
  const cmp = (a: Item, b: Item): number => {
    switch (sort) {
      case 'title':
        return byTitle(a, b) * dir;
      case 'end':
        return missingLast(a.end, b.end, (a.end ?? '').localeCompare(b.end ?? ''));
      case 'start':
        return missingLast(a.start, b.start, (a.start ?? '').localeCompare(b.start ?? ''));
      case 'planned':
        return missingLast(a.planned, b.planned, (a.planned ?? '').localeCompare(b.planned ?? ''));
      case 'status':
        return (STATUS_ORDER[stateOf(a)] - STATUS_ORDER[stateOf(b)]) * dir;
      case 'kind':
        return (RANK[a.kind] - RANK[b.kind]) * dir;
      case 'created':
        return a.createdAt.localeCompare(b.createdAt) * dir;
      case 'updated':
        return a.updatedAt.localeCompare(b.updatedAt) * dir;
      case 'progress': {
        const ra = ratio(a);
        const rb = ratio(b);
        return missingLast(ra, rb, (ra ?? 0) - (rb ?? 0));
      }
    }
    return 0;
  };
  // Ties fall back to the name, then the manual order, so the list never jumps around.
  return (a, b) => cmp(a, b) || byTitle(a, b) || a.sort - b.sort;
}

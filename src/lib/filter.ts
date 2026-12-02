import { addDays, endOfMonth } from './dates';
import { isOpen, needsCheckIn, pathOf, progress, type Index } from './tree';
import { RANK, type Day, type Item, type Kind, type Status } from './types';

/** Status as the filter sees it: an ongoing item has no status of its own, so it is its own state. */
export type StateKey = Status | 'ongoing';

/** When something is due (its end date), or whether it has dates at all. */
export type DateKey = 'any' | 'overdue' | 'today' | 'week' | 'month' | 'later' | 'none' | 'dated';

export type SortKey =
  | 'manual'
  | 'title'
  | 'end'
  | 'start'
  | 'planned'
  | 'status'
  | 'kind'
  | 'created'
  | 'updated'
  | 'progress'
  | 'rating';

export interface ItemFilter {
  text: string;
  kinds: Kind[];
  states: StateKey[];
  dates: DateKey;
  ratings: number[];
  /** Only ongoing items whose rating is due for a check-in. */
  checkIn: boolean;
  pinned: boolean;
  repeating: boolean;
  withNotes: boolean;
  sort: SortKey;
  /** Reverse the sort. */
  desc: boolean;
}

export const EMPTY_FILTER: ItemFilter = {
  text: '',
  kinds: [],
  states: [],
  dates: 'any',
  ratings: [],
  checkIn: false,
  pinned: false,
  repeating: false,
  withNotes: false,
  sort: 'manual',
  desc: false,
};

/** How many filter conditions are on (search and sort do not count). */
export function activeCount(f: ItemFilter): number {
  return (
    (f.kinds.length ? 1 : 0) +
    (f.states.length ? 1 : 0) +
    (f.dates !== 'any' ? 1 : 0) +
    (f.ratings.length ? 1 : 0) +
    Number(f.checkIn) +
    Number(f.pinned) +
    Number(f.repeating) +
    Number(f.withNotes)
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
  if (f.ratings.length && !(i.ongoing && i.rating && f.ratings.includes(i.rating))) return false;
  if (f.checkIn && !(i.ongoing && needsCheckIn(i, now))) return false;
  if (f.pinned && !i.pinned) return false;
  if (f.repeating && !i.repeat) return false;
  if (f.withNotes && !i.notes.trim()) return false;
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
 * value sorted on (no due date, no rating) always go last, whichever direction.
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
      case 'rating':
        return missingLast(a.rating ?? null, b.rating ?? null, (a.rating ?? 0) - (b.rating ?? 0));
    }
    return 0;
  };
  // Ties fall back to the name, then the manual order, so the list never jumps around.
  return (a, b) => cmp(a, b) || byTitle(a, b) || a.sort - b.sort;
}

/** Filters and sorts a flat list. */
export function applyFilter(ix: Index, items: Item[], f: ItemFilter, now: Day): Item[] {
  const out = items.filter((i) => matches(i, f, now));
  const cmp = comparator(ix, f.sort, f.desc);
  return cmp ? out.sort(cmp) : out;
}

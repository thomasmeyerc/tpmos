import { addDays, dayOf, diffDays, nextOccurrence } from './dates';
import type { Day, Item, Kind, LogEntry } from './types';

/** Live (not deleted) items, indexed for tree walks. Rebuilt whenever data changes. */
export interface Index {
  byId: Map<string, Item>;
  children: Map<string | null, Item[]>;
}

export function buildIndex(items: Iterable<Item>): Index {
  const byId = new Map<string, Item>();
  for (const it of items) if (!it.deleted) byId.set(it.id, it);
  const children = new Map<string | null, Item[]>();
  for (const it of byId.values()) {
    // An item whose parent is gone (possible after a sync conflict) surfaces at the top level
    // instead of disappearing.
    const key = it.parentId && byId.has(it.parentId) ? it.parentId : null;
    const list = children.get(key);
    if (list) list.push(it);
    else children.set(key, [it]);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
  }
  return { byId, children };
}

const NONE: Item[] = [];

export function childrenOf(ix: Index, id: string | null): Item[] {
  return ix.children.get(id) ?? NONE;
}

/** The effective parent, treating a missing parent as the top level. */
export function parentOf(ix: Index, item: Item): Item | null {
  return (item.parentId && ix.byId.get(item.parentId)) || null;
}

export function roots(ix: Index): Item[] {
  return childrenOf(ix, null).filter((i) => i.kind === 'goal');
}

/**
 * A habit: a task that repeats or runs on as a standard to keep, inside the pyramid or not.
 * Habits live in their own view and stay out of To do. A repeating chore is still a chore.
 */
export function isHabit(item: Item): boolean {
  return item.kind === 'task' && !item.chore && (!!item.repeat || !!item.ongoing);
}

/** A task that just needs doing. Chores stay outside the pyramid on purpose. */
export function isChore(item: Item): boolean {
  return item.kind === 'task' && !!item.chore && item.parentId === null;
}

/** Everything that has not been filed under the pyramid yet. Chores and habits have a home of their own. */
export function inbox(ix: Index): Item[] {
  return childrenOf(ix, null).filter((i) => i.kind !== 'goal' && !isChore(i) && !isHabit(i));
}

/** From the top of the pyramid down to the item itself. */
export function pathOf(ix: Index, id: string): Item[] {
  const path: Item[] = [];
  const seen = new Set<string>();
  let cur = ix.byId.get(id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    path.unshift(cur);
    cur = parentOf(ix, cur) ?? undefined;
  }
  return path;
}

export function descendants(ix: Index, id: string): Item[] {
  const out: Item[] = [];
  const walk = (pid: string, guard: number) => {
    if (guard > 64) return;
    for (const c of childrenOf(ix, pid)) {
      out.push(c);
      walk(c.id, guard + 1);
    }
  };
  walk(id, 0);
  return out;
}

export function isUnder(ix: Index, item: Item, ancestorId: string): boolean {
  return pathOf(ix, item.id).some((p) => p.id === ancestorId);
}

export function inScope(ix: Index, item: Item, scopeId: string | null): boolean {
  return scopeId === null || isUnder(ix, item, scopeId);
}

export function isOpen(item: Item): boolean {
  return item.status !== 'done' && item.status !== 'dropped';
}

export interface Progress {
  done: number;
  total: number;
}

/**
 * Progress rolls up from the leaves: the share of leaf items below this one that are done.
 * Dropped work is left out of the count entirely.
 */
export function progress(ix: Index, id: string): Progress {
  let done = 0;
  let total = 0;
  const walk = (pid: string, guard: number) => {
    if (guard > 64) return;
    for (const c of childrenOf(ix, pid)) {
      if (c.status === 'dropped') continue;
      if (childrenOf(ix, c.id).length === 0) {
        // Ongoing work never finishes, so it is rated instead of counted.
        if (c.ongoing) continue;
        total++;
        if (c.status === 'done') done++;
      } else if (c.status === 'done') {
        // A branch marked done counts as finished even if loose ends remain below it.
        const below = descendants(ix, c.id).filter(
          (d) => d.status !== 'dropped' && !d.ongoing && childrenOf(ix, d.id).length === 0,
        ).length;
        total += Math.max(below, 1);
        done += Math.max(below, 1);
      } else {
        walk(c.id, guard + 1);
      }
    }
  };
  walk(id, 0);
  return { done, total };
}

export function defaultChildKind(parent: Item | null): Kind {
  if (!parent) return 'task';
  switch (parent.kind) {
    case 'goal':
      return parent.parentId === null ? 'area' : 'objective';
    case 'area':
      return 'goal';
    case 'objective':
      return 'initiative';
    default:
      return 'task';
  }
}

export function nextSort(ix: Index, parentId: string | null): number {
  const sibs = childrenOf(ix, parentId);
  return sibs.length ? Math.max(...sibs.map((s) => s.sort)) + 1 : 0;
}

/** A task stops asking for attention once anything above it is dropped. */
function hasDroppedAncestor(ix: Index, item: Item): boolean {
  return pathOf(ix, item.id).some((p) => p.id !== item.id && p.status === 'dropped');
}

/** Open tasks that belong to the current scope. Unfiled tasks belong to every scope. */
export function openTasks(ix: Index, scopeId: string | null): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (it.kind !== 'task' || !isOpen(it) || it.ongoing) continue;
    const top = parentOf(ix, it) === null;
    if (!top && !inScope(ix, it, scopeId)) continue;
    if (hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out;
}

/** What To do lists: open tasks that move the pyramid, and chores. Habits are left out. */
export function todoTasks(ix: Index, scopeId: string | null): Item[] {
  return openTasks(ix, scopeId).filter((t) => !isHabit(t));
}

/** Habits in the focus, plus the ones outside the pyramid, which belong to every focus. */
export function habitItems(ix: Index, scopeId: string | null): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (!isHabit(it) || it.status === 'dropped') continue;
    if (parentOf(ix, it) !== null && !inScope(ix, it, scopeId)) continue;
    if (hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out.sort((a, b) => a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
}

export interface TodayBuckets {
  overdue: Item[];
  today: Item[];
  active: Item[];
  upcoming: Item[];
  doneToday: Item[];
  ongoing: Item[];
}

/** A rating older than this many days asks for a fresh check-in (set in Settings). */
let staleDays = 7;

export function setStaleDays(n: number) {
  staleDays = n;
}

export function ratingAge(it: Item, now: Day): number | null {
  return it.ratedAt ? diffDays(dayOf(it.ratedAt), now) : null;
}

export function needsCheckIn(it: Item, now: Day): boolean {
  const age = ratingAge(it, now);
  return age === null || age >= staleDays;
}

/**
 * Ongoing items in the focus that are still running, the ones most in need of attention first:
 * never rated, then the lowest rating, then the oldest check-in.
 */
export function ongoingItems(ix: Index, scopeId: string | null): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (!it.ongoing || !isOpen(it) || !inScope(ix, it, scopeId) || hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out.sort(
    (a, b) =>
      (a.rating ?? 0) - (b.rating ?? 0) || (a.ratedAt ?? '').localeCompare(b.ratedAt ?? '') || a.sort - b.sort,
  );
}

/** The day a task next asks for attention: the planned day, else the due day. */
export function attentionDay(it: Item): Day | null {
  if (it.planned && it.end) return it.planned < it.end ? it.planned : it.end;
  return it.planned ?? it.end;
}

/** A task that counts on the To do badge: its planned or due day is today or already past. */
export function needsAttention(it: Item, now: Day): boolean {
  const d = attentionDay(it);
  return d !== null && d <= now;
}

export function todayBuckets(ix: Index, scopeId: string | null, now: Day, horizonDays = 7): TodayBuckets {
  const b: TodayBuckets = { overdue: [], today: [], active: [], upcoming: [], doneToday: [], ongoing: ongoingItems(ix, scopeId) };
  const horizon = addDays(now, horizonDays);
  for (const it of openTasks(ix, scopeId)) {
    if (it.end && it.end < now) b.overdue.push(it);
    else if ((it.planned && it.planned <= now) || it.end === now) b.today.push(it);
    else if (it.status === 'active') b.active.push(it);
    else {
      const day = attentionDay(it);
      if (day && day <= horizon) b.upcoming.push(it);
    }
  }
  for (const it of ix.byId.values()) {
    if (it.kind !== 'task' || it.status !== 'done' || !it.completedAt) continue;
    if (dayOf(it.completedAt) !== now) continue;
    if (parentOf(ix, it) !== null && !inScope(ix, it, scopeId)) continue;
    b.doneToday.push(it);
  }
  const byDay = (a: Item, c: Item) =>
    (attentionDay(a) ?? '9999').localeCompare(attentionDay(c) ?? '9999') || a.sort - c.sort;
  b.overdue.sort(byDay);
  b.today.sort((a, c) => Number(c.status === 'active') - Number(a.status === 'active') || byDay(a, c));
  b.active.sort(byDay);
  b.upcoming.sort(byDay);
  b.doneToday.sort((a, c) => (c.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  return b;
}

/** New dates for a repeating task once the current occurrence is done. */
export function rollForward(it: Item, now: Day): Pick<Item, 'start' | 'end' | 'planned'> {
  if (!it.repeat) return { start: it.start, end: it.end, planned: it.planned };
  const base = it.planned ?? it.end ?? it.start ?? now;
  const next = nextOccurrence(base, it.repeat, now);
  const delta = diffDays(base, next);
  const shift = (d: Day | null) => (d ? addDays(d, delta) : null);
  return {
    start: shift(it.start),
    end: shift(it.end),
    planned: it.planned || !it.end ? next : null,
  };
}

export interface Row {
  item: Item;
  depth: number;
  hasChildren: boolean;
}

/** True when the outline leaves out the one top goal and starts at the areas below it. */
export function topSkipped(ix: Index, scopeId: string | null): boolean {
  const scope = scopeId ? ix.byId.get(scopeId) : undefined;
  const top = scope ? [scope] : roots(ix);
  // Several top goals (or a focus further down) keep their own row, so nothing gets mixed up.
  return top.length === 1 && top[0].kind === 'goal' && top[0].parentId === null;
}

/** The pyramid as visible rows, honouring which branches are expanded. */
export function visibleRows(
  ix: Index,
  scopeId: string | null,
  expanded: (id: string, depth: number) => boolean,
  keep: (item: Item) => boolean = () => true,
  /** Sorts each set of siblings; without it the pyramid's own order is kept. */
  order: ((a: Item, b: Item) => number) | null = null,
  /**
   * Leave out the one top goal and start at the level below it (the areas). The top goal is
   * the reason for everything, so it adds a level of indent without telling anything new.
   * Branches still open as if it were there, so the open-depth setting means the same.
   */
  skipTop = false,
): Row[] {
  const rows: Row[] = [];
  const scope = scopeId ? ix.byId.get(scopeId) : undefined;
  const top = scope ? [scope] : roots(ix);
  const skip = skipTop && topSkipped(ix, scopeId);
  const shift = skip ? 1 : 0;
  const walk = (list: Item[], depth: number) => {
    if (depth > 64) return;
    for (const item of order ? [...list].sort(order) : list) {
      if (!keep(item)) continue;
      const kids = childrenOf(ix, item.id);
      rows.push({ item, depth, hasChildren: kids.some(keep) });
      if (kids.length && expanded(item.id, depth + shift)) walk(kids, depth + 1);
    }
  };
  // The left-out top goal still decides what is shown below it, as its own row would.
  if (skip) {
    if (keep(top[0])) walk(childrenOf(ix, top[0].id), 0);
  } else walk(top, 0);
  return rows;
}

export interface WeekReview {
  ongoing: Item[];
  finished: Item[];
  repeatsDone: { item: Item; count: number }[];
  slipped: Item[];
  blocked: Item[];
  quiet: Item[];
  nextWeek: Item[];
  unplanned: Item[];
}

/**
 * What a weekly review needs to look at, for the week starting `monday`.
 * "Quiet" means work that is marked in progress but has shown no movement for two weeks.
 */
export function weekReview(
  ix: Index,
  logs: Iterable<LogEntry>,
  scopeId: string | null,
  monday: Day,
  now: Day,
): WeekReview {
  const sunday = addDays(monday, 6);
  const nextMon = addDays(monday, 7);
  const nextSun = addDays(monday, 13);
  const within = (it: Item) =>
    (parentOf(ix, it) === null && it.kind !== 'goal') || inScope(ix, it, scopeId);

  const finished: Item[] = [];
  const blocked: Item[] = [];
  const lastMove = new Map<string, string>();
  const touch = (id: string, iso: string) => {
    for (const p of pathOf(ix, id)) {
      if ((lastMove.get(p.id) ?? '') < iso) lastMove.set(p.id, iso);
    }
  };
  for (const it of ix.byId.values()) {
    if (it.completedAt) touch(it.id, it.completedAt);
    touch(it.id, it.createdAt);
    if (!within(it)) continue;
    if (it.status === 'done' && it.completedAt) {
      const d = dayOf(it.completedAt);
      if (d >= monday && d <= sunday) finished.push(it);
    }
    if (it.status === 'blocked') blocked.push(it);
  }

  const repeatCount = new Map<string, number>();
  for (const l of logs) {
    if (l.deleted) continue;
    const it = ix.byId.get(l.itemId);
    if (!it) continue;
    touch(it.id, l.at);
    if (l.kind === 'done' && within(it)) {
      const d = dayOf(l.at);
      if (d >= monday && d <= sunday) repeatCount.set(it.id, (repeatCount.get(it.id) ?? 0) + 1);
    }
  }

  const quietBefore = addDays(now, -14);
  const quiet: Item[] = [];
  for (const it of ix.byId.values()) {
    if (it.kind === 'task' || it.status !== 'active' || it.ongoing || !within(it)) continue;
    const moved = lastMove.get(it.id);
    if (moved && dayOf(moved) < quietBefore) quiet.push(it);
  }

  const open = openTasks(ix, scopeId);
  const slipped = open.filter((t) => (t.end && t.end < now) || (t.planned && t.planned < now));
  const nextWeek = open.filter((t) => {
    const d = attentionDay(t);
    return d !== null && d >= nextMon && d <= nextSun;
  });
  const unplanned = open
    .filter((t) => !t.planned && !t.end && parentOf(ix, t)?.status === 'active')
    .slice(0, 12);

  const byDay = (a: Item, c: Item) => (attentionDay(a) ?? '').localeCompare(attentionDay(c) ?? '');
  finished.sort((a, c) => (c.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  slipped.sort(byDay);
  nextWeek.sort(byDay);
  return {
    ongoing: ongoingItems(ix, scopeId),
    finished,
    repeatsDone: [...repeatCount].map(([id, count]) => ({ item: ix.byId.get(id)!, count })),
    slipped,
    blocked,
    quiet,
    nextWeek,
    unplanned,
  };
}

/** The most recent ratings of an ongoing item, oldest first. */
export function ratingHistory(logs: Iterable<LogEntry>, itemId: string, n = 12): { at: string; value: number }[] {
  const out: { at: string; value: number }[] = [];
  for (const l of logs) {
    if (l.deleted || l.kind !== 'rating' || l.itemId !== itemId) continue;
    const value = Number(l.text);
    if (value >= 1 && value <= 5) out.push({ at: l.at, value });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-n);
}

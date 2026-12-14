import { addDays, diffDays, nextOccurrence } from './dates';
import { latestReadings, measureScore, type Reading } from './measures';
import type { Day, Item, Kind, LogEntry } from './types';

/** Live (not deleted) items, indexed for tree walks. Rebuilt whenever data changes. */
export interface Index {
  byId: Map<string, Item>;
  children: Map<string | null, Item[]>;
  /** The latest reading of every measure, so progress can count measures without the log. */
  latest: Map<string, Reading>;
}

export function buildIndex(items: Iterable<Item>, logs: Iterable<LogEntry> = []): Index {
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
  return { byId, children, latest: latestReadings(logs) };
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
 * A habit: a task that repeats and is ticked off, inside the pyramid or not. Habits live in their
 * own view and stay out of To do. A repeating chore is still a chore.
 */
export function isHabit(item: Item): boolean {
  return item.kind === 'task' && !item.chore && !!item.repeat;
}

/** A task that just needs doing. Chores stay outside the pyramid on purpose. */
export function isChore(item: Item): boolean {
  return item.kind === 'task' && !!item.chore && item.parentId === null;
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

export function isOpen(item: Item): boolean {
  return item.status !== 'done' && item.status !== 'dropped';
}

export interface Progress {
  done: number;
  total: number;
  /** The item's own measures decide its progress: done is a share of total (1), not a count. */
  measured?: boolean;
}

/** The share of an item's measures reached, when it has measures and is not ongoing. */
function ownScore(ix: Index, item: Item): number | null {
  return item.ongoing ? null : measureScore(item, ix.latest);
}

/** Leaf items below an item that count towards progress. */
function countedLeaves(ix: Index, id: string): number {
  return descendants(ix, id).filter((d) => d.status !== 'dropped' && !d.ongoing && childrenOf(ix, d.id).length === 0).length;
}

/**
 * Progress rolls up from the leaves: the share of leaf items below this one that are done.
 * Dropped work is left out of the count entirely.
 *
 * Measures come first, as in OKRs: an item with key results (or measures) is as far along as its
 * measures are, whatever its tasks say. Higher up, such an item weighs as much as the tasks below
 * it (at least one), filled by its measures. Pass `useMeasures = false` for the tasks alone.
 */
export function progress(ix: Index, id: string, useMeasures = true): Progress {
  const self = ix.byId.get(id);
  const own = useMeasures && self ? ownScore(ix, self) : null;
  if (own !== null) return { done: own, total: 1, measured: true };
  let done = 0;
  let total = 0;
  const walk = (pid: string, guard: number) => {
    if (guard > 64) return;
    for (const c of childrenOf(ix, pid)) {
      if (c.status === 'dropped') continue;
      const leaf = childrenOf(ix, c.id).length === 0;
      const score = useMeasures && c.status !== 'done' ? ownScore(ix, c) : null;
      if (score !== null) {
        const w = Math.max(countedLeaves(ix, c.id), 1);
        total += w;
        done += w * score;
      } else if (leaf) {
        // Ongoing work never finishes, so it is rated instead of counted.
        if (c.ongoing) continue;
        total++;
        if (c.status === 'done') done++;
      } else if (c.status === 'done') {
        // A branch marked done counts as finished even if loose ends remain below it.
        const below = countedLeaves(ix, c.id);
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
      return 'objective';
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

/** Open tasks, leaving out those under something dropped. */
export function openTasks(ix: Index): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (it.kind !== 'task' || !isOpen(it) || it.ongoing) continue;
    if (hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out;
}

/** What To do lists: open tasks that move the pyramid, and chores. Habits are left out. */
export function todoTasks(ix: Index): Item[] {
  return openTasks(ix).filter((t) => !isHabit(t));
}

/** Every habit, in the pyramid or on its own. Paused ones only when asked for. */
export function habitItems(ix: Index, withPaused = false): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (!isHabit(it) || (it.status === 'dropped' && !withPaused)) continue;
    if (hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out.sort((a, b) => a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
}

/** Ongoing items that are still running, in pyramid order. */
export function ongoingItems(ix: Index): Item[] {
  const out: Item[] = [];
  for (const it of ix.byId.values()) {
    if (!it.ongoing || !isOpen(it) || hasDroppedAncestor(ix, it)) continue;
    out.push(it);
  }
  return out.sort((a, b) => a.sort - b.sort);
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

/**
 * The order of To do. A due date outranks a planned (working on) date: what is due today or
 * overdue comes first, earliest due first; then what is planned for today or earlier; then the
 * other dated tasks, earliest day first; then the rest. Within each group a task with a due date
 * comes before one without, the earlier due date first.
 */
export function todoOrder(now: Day): (a: Item, b: Item) => number {
  const due = (it: Item) => !!it.end && it.end <= now;
  const rank = (it: Item) => (due(it) ? 0 : needsAttention(it, now) ? 1 : 2);
  const day = (it: Item) => (due(it) ? it.end : attentionDay(it)) ?? '9999';
  return (a, b) =>
    rank(a) - rank(b) ||
    day(a).localeCompare(day(b)) ||
    (a.end ?? '9999').localeCompare(b.end ?? '9999') ||
    a.sort - b.sort ||
    a.createdAt.localeCompare(b.createdAt);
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

/** The pyramid as visible rows, honouring which branches are expanded. */
export function visibleRows(
  ix: Index,
  expanded: (id: string, depth: number) => boolean,
  keep: (item: Item) => boolean = () => true,
  /** Sorts each set of siblings; without it the pyramid's own order is kept. */
  order: ((a: Item, b: Item) => number) | null = null,
): Row[] {
  const rows: Row[] = [];
  const walk = (list: Item[], depth: number) => {
    if (depth > 64) return;
    for (const item of order ? [...list].sort(order) : list) {
      if (!keep(item)) continue;
      const kids = childrenOf(ix, item.id);
      rows.push({ item, depth, hasChildren: kids.some(keep) });
      if (kids.length && expanded(item.id, depth)) walk(kids, depth + 1);
    }
  };
  walk(roots(ix), 0);
  return rows;
}



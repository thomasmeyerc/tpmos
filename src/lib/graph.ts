import { addDays } from './dates';
import { childrenOf, isOpen, roots, type Index } from './tree';
import type { Day, Item } from './types';

/**
 * The pyramid seen from the front. The top goal spans the full width; each row below splits its
 * parent into its parts, and a block is as wide as the amount of work under it. Tasks are not
 * blocks of their own but small squares inside the block they belong to, so the map stays
 * readable however many tasks there are.
 */
export interface MapBlock {
  item: Item;
  depth: number;
  /** Position and width, in units of work. */
  x: number;
  w: number;
  /** The tasks directly under this item, shown as squares. */
  tasks: Item[];
}

export interface MapLayout {
  blocks: MapBlock[];
  /** Total width, in units of work. */
  total: number;
  rows: number;
}

/** Open work counts fully; finished work only a little, so the map is about what is going on. */
const taskWeight = (t: Item) => (t.status === 'done' ? 0.25 : 1);

/** Every block is at least this many units wide, so its name stays readable. */
export const MIN_WEIGHT = 3;

/** Units of work under an item: its own tasks plus each branch below it, never less than the minimum. */
function weight(ix: Index, item: Item, keep: (i: Item) => boolean, guard = 0): number {
  if (guard > 64) return MIN_WEIGHT;
  let w = 0;
  for (const c of childrenOf(ix, item.id)) {
    if (!keep(c)) continue;
    if (c.kind === 'task' && childrenOf(ix, c.id).length === 0) w += taskWeight(c);
    else w += weight(ix, c, keep, guard + 1);
  }
  return Math.max(MIN_WEIGHT, w);
}

export function layoutMap(ix: Index, scopeId: string | null, showFinished = true): MapLayout {
  const blocks: MapBlock[] = [];
  let rows = 0;
  const keep = (i: Item) => i.status !== 'dropped' && (showFinished || isOpen(i) || !!i.ongoing);

  const place = (item: Item, x: number, depth: number, guard: number) => {
    const kids = guard > 64 ? [] : childrenOf(ix, item.id).filter(keep);
    const tasks = kids.filter((k) => k.kind === 'task' && childrenOf(ix, k.id).length === 0);
    const branches = kids.filter((k) => !tasks.includes(k));
    const w = weight(ix, item, keep);
    blocks.push({ item, depth, x, w, tasks });
    rows = Math.max(rows, depth + 1);
    // Branches share the row below, from the left; the block's own tasks account for the rest.
    let cursor = x;
    for (const b of branches) {
      place(b, cursor, depth + 1, guard + 1);
      cursor += weight(ix, b, keep);
    }
  };

  const scope = scopeId ? ix.byId.get(scopeId) : undefined;
  let x = 0;
  for (const top of scope ? [scope] : roots(ix).filter(keep)) {
    place(top, x, 0, 0);
    x += weight(ix, top, keep);
  }
  return { blocks, total: x, rows };
}

export type TaskState = 'done' | 'active' | 'blocked' | 'late' | 'todo' | 'ongoing';

/** What a task's square shows, overdue first since that is what needs attention. */
export function taskState(t: Item, now: Day): TaskState {
  if (t.ongoing) return 'ongoing';
  if (t.status === 'done') return 'done';
  if (t.status === 'blocked') return 'blocked';
  if (t.end && t.end < now) return 'late';
  if (t.status === 'active') return 'active';
  return 'todo';
}

export interface MapSummary {
  open: number;
  late: number;
  blocked: number;
  dueSoon: number;
  ongoing: number;
  struggling: number;
}

/** The handful of numbers shown above the map. */
export function mapSummary(layout: MapLayout, now: Day): MapSummary {
  const soon = addDays(now, 7);
  const s: MapSummary = { open: 0, late: 0, blocked: 0, dueSoon: 0, ongoing: 0, struggling: 0 };
  const seen = new Set<string>();
  const look = (i: Item) => {
    if (seen.has(i.id)) return;
    seen.add(i.id);
    if (i.ongoing) {
      s.ongoing++;
      if (i.rating && i.rating <= 2) s.struggling++;
      return;
    }
    if (i.kind !== 'task' || !isOpen(i)) {
      if (i.status === 'blocked') s.blocked++;
      return;
    }
    s.open++;
    if (i.status === 'blocked') s.blocked++;
    if (i.end && i.end < now) s.late++;
    else if (i.end && i.end <= soon) s.dueSoon++;
  };
  for (const b of layout.blocks) {
    look(b.item);
    b.tasks.forEach(look);
  }
  return s;
}

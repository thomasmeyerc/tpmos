import { childrenOf, descendants, isOpen, needsAttention, roots, type Index } from './tree';
import type { Day, Item } from './types';

/** How a piece of work stands, worst first: what needs a look comes before what is fine. */
export type Health = 'done' | 'late' | 'today' | 'active' | 'todo';

export const HEALTHS: Health[] = ['done', 'late', 'today', 'active', 'todo'];

export const HEALTH_LABEL: Record<Health, string> = {
  done: 'Done',
  late: 'Late or blocked',
  today: 'Due now',
  active: 'In progress',
  todo: 'Not started',
};

/**
 * How one task (or an item with nothing below it) stands. Blocked and past its due day are red;
 * planned or due today (or earlier) is what To do counts; in progress comes next.
 */
export function health(it: Item, now: Day): Health {
  if (it.status === 'done') return 'done';
  if (it.status === 'blocked' || (it.end && it.end < now)) return 'late';
  if (needsAttention(it, now)) return 'today';
  if (it.status === 'active') return 'active';
  return 'todo';
}

export type Breakdown = Record<Health, number> & { total: number };

/**
 * The work below an item split by how it stands. Counts the same things as `progress` without
 * measures (`progress(ix, id, false)`), so `done` and `total` always match it: leaves only, dropped and ongoing work left out, and a
 * branch marked done counted as finished whatever is left below it.
 */
export function breakdown(ix: Index, id: string, now: Day): Breakdown {
  const b: Breakdown = { done: 0, late: 0, today: 0, active: 0, todo: 0, total: 0 };
  const walk = (pid: string, guard: number) => {
    if (guard > 64) return;
    for (const c of childrenOf(ix, pid)) {
      if (c.status === 'dropped') continue;
      if (childrenOf(ix, c.id).length === 0) {
        if (c.ongoing) continue;
        b[health(c, now)]++;
        b.total++;
      } else if (c.status === 'done') {
        const below = descendants(ix, c.id).filter(
          (d) => d.status !== 'dropped' && !d.ongoing && childrenOf(ix, d.id).length === 0,
        ).length;
        b.done += Math.max(below, 1);
        b.total += Math.max(below, 1);
      } else walk(c.id, guard + 1);
    }
  };
  walk(id, 0);
  return b;
}

/** "12 of 20 done · 2 late or blocked · 3 due now", leaving out what is zero. */
export function summary(b: Breakdown): string {
  if (!b.total) return 'Nothing below it yet';
  const parts = [`${b.done} of ${b.total} done`];
  if (b.late) parts.push(`${b.late} late or blocked`);
  if (b.today) parts.push(`${b.today} due now`);
  return parts.join(' · ');
}

/**
 * Which items the overview shows. Dropped work never; finished work only when asked for, unless
 * something open still hangs below it.
 */
export function shownIn(ix: Index, showFinished: boolean) {
  const openBelow = (i: Item): boolean => childrenOf(ix, i.id).some((c) => c.status !== 'dropped' && (isOpen(c) || openBelow(c)));
  return (i: Item) => i.status !== 'dropped' && (showFinished || isOpen(i) || openBelow(i));
}

/** One branch of the overview: an item that holds (or can hold) work, with what is under it. */
export interface Branch {
  item: Item;
  breakdown: Breakdown;
  /** The tasks right under it, as dots. */
  tasks: Item[];
  /** The items under it that hold work of their own, in the pyramid's order. */
  branches: Branch[];
}

/** Everything under each goal at the top, ready to draw. */
export function overview(ix: Index, showFinished: boolean, now: Day): Branch[] {
  const show = shownIn(ix, showFinished);
  const build = (item: Item, guard: number): Branch => {
    const kids = guard > 64 ? [] : childrenOf(ix, item.id).filter(show);
    // A task with work below it (rare, but possible from older data) is a branch like any other.
    const isDot = (c: Item) => c.kind === 'task' && !childrenOf(ix, c.id).some(show);
    return {
      item,
      breakdown: breakdown(ix, item.id, now),
      tasks: kids.filter(isDot),
      branches: kids.filter((c) => !isDot(c)).map((c) => build(c, guard + 1)),
    };
  };
  return roots(ix)
    .filter(show)
    .map((g) => build(g, 0));
}

/** Nothing below it that counts. */
export function isEmpty(b: Breakdown): boolean {
  return b.total === 0;
}

import { childrenOf, isOpen, progress, roots, type Index } from './tree';
import type { Day, Item } from './types';

export type TaskState = 'done' | 'active' | 'blocked' | 'late' | 'todo' | 'ongoing';

/** How a task at the base stands, overdue first since that is what needs attention. */
export function taskState(t: Item, now: Day): TaskState {
  if (t.ongoing) return 'ongoing';
  if (t.status === 'done') return 'done';
  if (t.status === 'blocked') return 'blocked';
  if (t.end && t.end < now) return 'late';
  if (t.status === 'active') return 'active';
  return 'todo';
}

/**
 * The pyramid drawn as a real triangle. Each row of the triangle is one level; a row is split
 * into the items on that level, each as wide as the amount of work under it, and every item
 * sits right under the item it belongs to. An item with nothing below it reaches down to the
 * base, so the triangle is always whole.
 */
export interface StackBlock {
  item: Item;
  /** The row it starts on (0 = top). Tasks are always on the last row, the base. */
  row: number;
  /** The row it ends on; deeper than `row` for an item with nothing below it. */
  lastRow: number;
  /** Left and right edge, as a share of the width (0 to 1). */
  f0: number;
  f1: number;
  /** Share of the work below that is done, 0 to 1. */
  done: number;
  /** Leaf items below it (or 1 for a leaf), for the label. */
  total: number;
}

export interface StackLayout {
  blocks: StackBlock[];
  rows: number;
}

/** The deepest a branch is drawn; deeper items are folded into the row above. */
export const MAX_ROWS = 6;

/** Whether an item is drawn: anything not dropped that is open, or has open work below, unless finished work is shown too. */
function keeper(ix: Index, showFinished: boolean) {
  const hasOpenBelow = (i: Item): boolean => childrenOf(ix, i.id).some((c) => c.status !== 'dropped' && (isOpen(c) || hasOpenBelow(c)));
  return (i: Item) => i.status !== 'dropped' && (showFinished || isOpen(i) || hasOpenBelow(i));
}

/** One pyramid for each goal at the top that has anything to show. */
export function layoutStacks(ix: Index, showFinished: boolean): { goal: Item; layout: StackLayout }[] {
  const keep = keeper(ix, showFinished);
  return roots(ix)
    .filter(keep)
    .map((goal) => ({ goal, layout: layoutStack(ix, goal, showFinished) }));
}

/** The pyramid under one goal, with the goal as its tip. */
export function layoutStack(ix: Index, goal: Item, showFinished: boolean): StackLayout {
  const keep = keeper(ix, showFinished);
  const kids = (i: Item, row: number) => (row + 1 >= MAX_ROWS ? [] : childrenOf(ix, i.id).filter(keep));

  const weights = new Map<string, number>();
  const weight = (i: Item, row: number): number => {
    const k = kids(i, row);
    const w = k.length ? k.reduce((n, c) => n + weight(c, row + 1), 0) : 1;
    weights.set(i.id, w);
    return w;
  };

  const total = weight(goal, 0);

  const blocks: StackBlock[] = [];
  const isLeafTask = (i: Item, row: number) => i.kind === 'task' && kids(i, row).length === 0;
  const place = (i: Item, row: number, f0: number) => {
    const share = weights.get(i.id)! / total;
    const p = progress(ix, i.id);
    const leaf = kids(i, row).length === 0;
    blocks.push({
      item: i,
      row,
      lastRow: row,
      f0,
      f1: f0 + share,
      // Something with nothing below it is done or not, unless its measures say how far it is.
      done: leaf && (!p.measured || i.status === 'done') ? (i.status === 'done' ? 1 : 0) : p.total ? p.done / p.total : 0,
      total: leaf ? 1 : p.total,
    });
    let x = f0;
    for (const c of kids(i, row)) {
      place(c, row + 1, x);
      x += weights.get(c.id)! / total;
    }
  };
  place(goal, 0, 0);
  // Tasks form the base, whatever level they hang from; everything else keeps its own row.
  const tasks = blocks.filter((b) => isLeafTask(b.item, b.row));
  const others = blocks.filter((b) => !tasks.includes(b));
  const rows = (others.length ? Math.max(...others.map((b) => b.row)) + 1 : 0) + (tasks.length ? 1 : 0);
  const base = rows - 1;
  for (const b of tasks) b.row = b.lastRow = base;
  // An item with nothing below it reaches down as far as the base, so the triangle stays whole.
  const parents = new Set(blocks.map((b) => b.item.parentId));
  for (const b of others) if (!parents.has(b.item.id)) b.lastRow = base;
  return { blocks, rows };
}

import { describe, expect, it } from 'vitest';
import { addDays, addMonths, diffDays, formatDay, nextOccurrence, today, weekStart } from './dates';
import { MemoryPersistence } from './db';
import { EMPTY_FILTER, comparator, matches, treeFilter, withDefaults, type ItemFilter } from './filter';
import { computeStats, niceMax } from './stats';
import { Store } from './store';
import { syncOnce, type Remote } from './syncCore';
import {
  habitItems,
  isChore,
  isHabit,
  needsAttention,
  ongoingItems,
  pathOf,
  progress,
  rollForward,
  roots,
  todoOrder,
  todoTasks,
  visibleRows,
} from './tree';
import { dayScores, habitDays, habitStats, periodsBetween } from './habits';
import { breakdown, health, overview, summary } from './overview';
import { childKinds, parentKinds, type Item, type LogEntry, type Note } from './types';
import { backspaceAtStart, indentRange, newBlock, numbering, orderPoints, parseLine, pasteLines, rangeText, replaceRange, setTypeRange, shortcut, splitBlock } from './notes';
import { kindBlocked, logsFor } from './store';

/** A store whose clock only moves when the test says so. */
function device(startMs = Date.parse('2026-12-02T09:00:00Z')) {
  let t = startMs;
  const store = new Store(new MemoryPersistence(), () => new Date(t));
  return { store, tick: (ms = 1000) => (t += ms), at: (ms: number) => (t = ms) };
}

/** Stands in for the database: newest edit wins, and every write gets a rising server stamp. */
function fakeServer() {
  let n = 0;
  const items = new Map<string, { row: Item; stamp: number }>();
  const logs = new Map<string, { row: LogEntry; stamp: number }>();
  const notes = new Map<string, { row: Note; stamp: number }>();
  const pull = <T>(table: Map<string, { row: T; stamp: number }>, cursor: string | null) => {
    const since = cursor ? Number(cursor) : 0;
    const hits = [...table.values()].filter((v) => v.stamp > since);
    const max = hits.reduce((m, v) => Math.max(m, v.stamp), since);
    return { rows: hits.map((v) => v.row), cursor: max ? String(max) : null };
  };
  const push = <T extends { id: string; updatedAt: string }>(table: Map<string, { row: T; stamp: number }>, rows: T[]) => {
    for (const row of rows) {
      const cur = table.get(row.id);
      if (cur && row.updatedAt < cur.row.updatedAt) continue;
      table.set(row.id, { row: { ...row }, stamp: ++n });
    }
  };
  const remote: Remote = {
    pullItems: async (c) => pull(items, c),
    pullLogs: async (c) => pull(logs, c),
    pushItems: async (rows) => push(items, rows),
    pushLogs: async (rows) => push(logs, rows),
    pullNotes: async (c) => pull(notes, c),
    pushNotes: async (rows) => push(notes, rows),
  };
  return { remote, items, logs, notes };
}

describe('dates', () => {
  it('writes a day in each date format, European by default', () => {
    expect(formatDay('2026-12-31')).toBe('31/12/2026');
    expect(formatDay('2026-03-05', 'dd.mm.yyyy')).toBe('05.03.2026');
    expect(formatDay('2026-03-05', 'dd-mm-yyyy')).toBe('05-03-2026');
    expect(formatDay('2026-03-05', 'mm/dd/yyyy')).toBe('03/05/2026');
    expect(formatDay('2026-03-05', 'yyyy-mm-dd')).toBe('2026-03-05');
  });

  it('does day arithmetic across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-12-02', '2027-01-02')).toBe(31);
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('finds the Monday of the week', () => {
    expect(weekStart('2026-12-02')).toBe('2026-11-30');
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
  });

  it('moves repeating work to the next occurrence after today', () => {
    expect(nextOccurrence('2026-12-02', 'daily', '2026-12-02')).toBe('2026-12-03');
    expect(nextOccurrence('2026-11-20', 'daily', '2026-12-02')).toBe('2026-12-03');
    expect(nextOccurrence('2026-12-04', 'weekdays', '2026-12-04')).toBe('2026-12-07');
    expect(nextOccurrence('2026-11-18', 'weekly', '2026-12-02')).toBe('2026-12-09');
    expect(nextOccurrence('2026-10-31', 'monthly', '2026-12-02')).toBe('2026-12-31');
  });
});

describe('pyramid', () => {
  function build() {
    const { store, tick } = device();
    store.seedStarter();
    const job = [...store.items.values()].find((i) => i.title === 'Current job')!;
    // Current job is an objective; this one is a smaller objective inside it.
    const objective = store.createItem({ title: 'Cut reporting time', parentId: job.id, kind: 'objective' });
    const initiative = store.createItem({ title: 'Automate reports', parentId: objective.id });
    const t1 = store.createItem({ title: 'Check October report', parentId: initiative.id });
    const t2 = store.createItem({ title: 'Check November report', parentId: initiative.id });
    const loose = store.createItem({ title: 'Call the dentist', parentId: null });
    return { store, tick, job, objective, initiative, t1, t2, loose };
  }

  it('gives each level a sensible default kind', () => {
    const { objective, initiative, t1, loose } = build();
    expect([objective.kind, initiative.kind, t1.kind, loose.kind]).toEqual(['objective', 'initiative', 'task', 'task']);
  });

  it('keeps a task without a place out of the pyramid', () => {
    const { store, loose } = build();
    expect(roots(store.ix).map((r) => r.title)).toEqual(['Happy life']);
    expect(store.ix.byId.get(loose.id)!.parentId).toBeNull();
  });

  it('finds the path from the top goal to a task', () => {
    const { store, t1 } = build();
    expect(pathOf(store.ix, t1.id).map((p) => p.title)).toEqual([
      'Happy life', 'Wealth', 'Current job', 'Cut reporting time', 'Automate reports', 'Check October report',
    ]);
  });

  it('rolls progress up from tasks and leaves dropped work out', () => {
    const { store, job, t1, t2, initiative } = build();
    expect(progress(store.ix, job.id)).toEqual({ done: 0, total: 2 });
    store.toggleDone(t1.id);
    expect(progress(store.ix, job.id)).toEqual({ done: 1, total: 2 });
    store.setStatus(t2.id, 'dropped');
    expect(progress(store.ix, initiative.id)).toEqual({ done: 1, total: 1 });
  });

  it('refuses to move an item underneath itself', () => {
    const { store, objective, t1, initiative, loose } = build();
    expect(store.moveItem(objective.id, initiative.id)).toBe(false);
    expect(store.moveItem(objective.id, t1.id)).toBe(false);
    expect(store.moveItem(loose.id, initiative.id)).toBe(true);
    expect(store.ix.byId.get(loose.id)!.parentId).toBe(initiative.id);
  });

  it('deletes a branch with everything below it', () => {
    const { store, objective, t1 } = build();
    store.deleteItem(objective.id);
    expect(store.ix.byId.has(t1.id)).toBe(false);
    expect(store.items.get(t1.id)!.deleted).toBe(true);
  });

  it('reorders siblings', () => {
    const { store, initiative, t2 } = build();
    store.reorder(t2.id, -1);
    expect(store.ix.children.get(initiative.id)!.map((c) => c.title)).toEqual(['Check November report', 'Check October report']);
  });

  it('lists only expanded branches', () => {
    const { store, job } = build();
    const all = visibleRows(store.ix, () => true);
    expect(all[0].item.title).toBe('Happy life');
    const shallow = visibleRows(store.ix, (_id, depth) => depth < 1);
    expect(shallow.map((r) => r.item.title)).not.toContain(job.title);
    expect(shallow[0].item.title).toBe('Happy life');
  });
});

describe('today', () => {
  it('puts what is planned or due by today on top of To do', () => {
    const { store } = device();
    const now = today();
    const mk = (title: string, patch: Partial<Item>) => store.createItem({ title, parentId: null, ...patch });
    mk('late', { end: addDays(now, -2) });
    mk('planned', { planned: now });
    mk('carried', { planned: addDays(now, -1) });
    mk('due', { end: now });
    mk('running', { status: 'active' });
    mk('soon', { planned: addDays(now, 3) });
    mk('someday', {});
    const now_ = todoTasks(store.ix).filter((t) => needsAttention(t, now)).map((t) => t.title).sort();
    expect(now_).toEqual(['carried', 'due', 'late', 'planned']);
  });

  it('ranks a due date above a planned date on To do', () => {
    const { store } = device();
    const now = today();
    const mk = (title: string, patch: Partial<Item>) => store.createItem({ title, parentId: null, ...patch });
    mk('carried', { planned: addDays(now, -5) });
    mk('planned', { planned: now });
    mk('planned, due Fri', { planned: now, end: addDays(now, 4) });
    mk('due', { end: now });
    mk('late', { end: addDays(now, -1) });
    mk('due, planned earlier', { planned: addDays(now, -3), end: now });
    mk('soon', { planned: addDays(now, 3) });
    mk('due later', { planned: addDays(now, 1), end: addDays(now, 10) });
    mk('someday', {});
    expect(todoTasks(store.ix).sort(todoOrder(now)).map((t) => t.title)).toEqual([
      'late',
      'due, planned earlier',
      'due',
      'planned, due Fri',
      'carried',
      'planned',
      'due later',
      'soon',
      'someday',
    ]);
  });

  it('lists open tasks from every branch, and unplaced ones, but not those under something dropped', () => {
    const { store } = device();
    store.seedStarter();
    const now = today();
    const find = (t: string) => [...store.items.values()].find((i) => i.title === t)!;
    store.createItem({ title: 'Run 5 km', parentId: find('Health').id, kind: 'task', planned: now });
    store.createItem({ title: 'Send report', parentId: find('Current job').id, kind: 'task', planned: now });
    store.createItem({ title: 'Loose end', parentId: null, planned: now });
    store.createItem({ title: 'Update CV', parentId: find('Job search').id, kind: 'task' });
    store.setStatus(find('Job search').id, 'dropped');
    expect(todoTasks(store.ix).map((t) => t.title).sort()).toEqual(['Loose end', 'Run 5 km', 'Send report']);
  });

  it('moves a finished repeating task to its next day and logs the completion', () => {
    const { store } = device(Date.now());
    const now = today();
    const t = store.createItem({ title: 'Weekly report', parentId: null, planned: now, repeat: 'weekly' });
    store.toggleDone(t.id);
    const after = store.items.get(t.id)!;
    expect(after.status).toBe('todo');
    expect(after.planned).toBe(addDays(now, 7));
    expect([...store.logs.values()].filter((l) => l.itemId === t.id && l.kind === 'done')).toHaveLength(1);
    expect(rollForward({ ...t, planned: null, end: now, repeat: 'daily' }, now)).toMatchObject({ end: addDays(now, 1), planned: null });
  });

});

describe('sync between two devices', () => {
  it('carries edits both ways', async () => {
    const server = fakeServer();
    const mac = device();
    const phone = device();
    mac.store.seedStarter();
    const task = mac.store.createItem({ title: 'Written on the Mac', parentId: null });
    await syncOnce(mac.store, server.remote);
    expect(mac.store.pendingCount()).toBe(0);

    await syncOnce(phone.store, server.remote);
    expect(phone.store.ix.byId.get(task.id)?.title).toBe('Written on the Mac');
    expect(roots(phone.store.ix)).toHaveLength(1);

    phone.tick();
    phone.store.toggleDone(task.id);
    phone.store.addLog(task.id, 'Finished on the train');
    await syncOnce(phone.store, server.remote);
    await syncOnce(mac.store, server.remote);
    expect(mac.store.items.get(task.id)!.status).toBe('done');
    expect([...mac.store.logs.values()].map((l) => l.text)).toEqual(['Finished on the train']);
  });

  it('keeps the newest edit when both devices changed the same item offline', async () => {
    const server = fakeServer();
    const mac = device();
    const phone = device();
    const task = mac.store.createItem({ title: 'Original', parentId: null });
    await syncOnce(mac.store, server.remote);
    await syncOnce(phone.store, server.remote);

    mac.tick(5_000);
    mac.store.updateItem(task.id, { title: 'Mac edit, earlier' });
    phone.tick(60_000);
    phone.store.updateItem(task.id, { title: 'Phone edit, later' });

    await syncOnce(phone.store, server.remote);
    await syncOnce(mac.store, server.remote);
    expect(mac.store.items.get(task.id)!.title).toBe('Phone edit, later');
    expect(mac.store.pendingCount()).toBe(0);

    await syncOnce(phone.store, server.remote);
    expect(phone.store.items.get(task.id)!.title).toBe('Phone edit, later');
    expect(server.items.get(task.id)!.row.title).toBe('Phone edit, later');
  });

  it('does not duplicate the starter pyramid when both devices create it', async () => {
    const server = fakeServer();
    const mac = device();
    const phone = device();
    mac.store.seedStarter();
    phone.store.seedStarter();
    await syncOnce(mac.store, server.remote);
    await syncOnce(phone.store, server.remote);
    await syncOnce(mac.store, server.remote);
    expect(roots(mac.store.ix)).toHaveLength(1);
    expect(mac.store.ix.byId.size).toBe(7);
    expect(phone.store.ix.byId.size).toBe(7);
  });

  it('spreads a deletion to the other device', async () => {
    const server = fakeServer();
    const mac = device();
    const phone = device();
    const task = mac.store.createItem({ title: 'Short lived', parentId: null });
    await syncOnce(mac.store, server.remote);
    await syncOnce(phone.store, server.remote);
    phone.tick();
    phone.store.deleteItem(task.id);
    await syncOnce(phone.store, server.remote);
    await syncOnce(mac.store, server.remote);
    expect(mac.store.ix.byId.has(task.id)).toBe(false);
  });

  it('survives a restart with unsent edits', async () => {
    const disk = new MemoryPersistence();
    const first = new Store(disk);
    await first.init();
    const task = first.createItem({ title: 'Typed offline', parentId: null });
    const second = new Store(disk);
    await second.init();
    expect(second.ix.byId.get(task.id)?.title).toBe('Typed offline');
    expect(second.pendingCount()).toBe(1);
    const server = fakeServer();
    await syncOnce(second, server.remote);
    expect(server.items.has(task.id)).toBe(true);
    expect(second.pendingCount()).toBe(0);
  });
});

describe('pyramid overview', () => {
  const NOW = '2026-12-02';
  function life() {
    const { store } = device();
    const g = store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    const health = store.createItem({ title: 'Health', parentId: g.id, kind: 'objective' });
    const run = store.createItem({ title: 'Run', parentId: health.id, kind: 'initiative' });
    const done = store.createItem({ title: 'Buy shoes', parentId: run.id, kind: 'task' });
    store.toggleDone(done.id);
    const late = store.createItem({ title: 'Book physio', parentId: run.id, kind: 'task', end: '2026-11-30' });
    const today = store.createItem({ title: 'Long run', parentId: run.id, kind: 'task', planned: NOW });
    const active = store.createItem({ title: 'Plan the route', parentId: run.id, kind: 'task' });
    store.setStatus(active.id, 'active');
    const waiting = store.createItem({ title: 'Stretch', parentId: health.id, kind: 'task' });
    const dropped = store.createItem({ title: 'Swim', parentId: health.id, kind: 'task' });
    store.setStatus(dropped.id, 'dropped');
    const wealth = store.createItem({ title: 'Wealth', parentId: g.id, kind: 'objective' });
    return { store, g, health, run, done, late, today, active, waiting, dropped, wealth };
  }

  it('says how each task stands, red before due before in progress', () => {
    const { store, done, late, today, active, waiting } = life();
    const at = (i: Item) => health(store.ix.byId.get(i.id)!, NOW);
    expect([at(done), at(late), at(today), at(active), at(waiting)]).toEqual(['done', 'late', 'today', 'active', 'todo']);
    // Blocked is red too, even with nothing overdue; a done task is done whatever its dates say.
    expect(health({ ...store.ix.byId.get(waiting.id)!, status: 'blocked' }, NOW)).toBe('late');
    expect(health({ ...store.ix.byId.get(late.id)!, status: 'done' }, NOW)).toBe('done');
  });

  it('splits the work below an item, counting exactly what progress counts', () => {
    const { store, g, health: h, run, wealth } = life();
    const b = breakdown(store.ix, h.id, NOW);
    expect(b).toEqual({ done: 1, late: 1, today: 1, active: 1, todo: 1, total: 5 });
    for (const id of [g.id, h.id, run.id, wealth.id]) {
      const p = progress(store.ix, id);
      const x = breakdown(store.ix, id, NOW);
      expect([x.done, x.total]).toEqual([p.done, p.total]);
      expect(x.done + x.late + x.today + x.active + x.todo).toBe(x.total);
    }
    // A branch marked done counts as finished, loose ends and all.
    store.setStatus(run.id, 'done');
    expect(breakdown(store.ix, h.id, NOW)).toMatchObject({ done: 4, late: 0, total: 5 });
    expect(summary(breakdown(store.ix, h.id, NOW))).toBe('4 of 5 done');
    expect(summary(breakdown(store.ix, wealth.id, NOW))).toBe('Nothing below it yet');
  });

  it('puts objectives under the goal, tasks as dots, and leaves dropped and finished work out', () => {
    const { store, g, health: h, run, done, late, today, active, waiting } = life();
    const [top] = overview(store.ix, false, NOW);
    expect(top.item.id).toBe(g.id);
    expect(top.branches.map((b) => b.item.title)).toEqual(['Health', 'Wealth']);
    const healthB = top.branches[0];
    expect(healthB.tasks.map((t) => t.id)).toEqual([waiting.id]);
    expect(healthB.branches.map((b) => b.item.id)).toEqual([run.id]);
    expect(healthB.branches[0].tasks.map((t) => t.id)).toEqual([late.id, today.id, active.id]);
    expect(summary(healthB.breakdown)).toBe('1 of 5 done · 1 late or blocked · 1 due now');
    // Finished work comes back when asked for.
    const [all] = overview(store.ix, true, NOW);
    expect(all.branches[0].branches[0].tasks.map((t) => t.id)).toContain(done.id);
    // A finished branch leaves with its tasks, unless something open still hangs below it.
    for (const t of [late, today, active]) store.toggleDone(t.id);
    store.setStatus(run.id, 'done');
    expect(overview(store.ix, false, NOW)[0].branches.find((b) => b.item.id === h.id)!.branches).toEqual([]);
  });

  it('gives every goal at the top its own overview', () => {
    const { store } = life();
    store.createItem({ title: 'Side project', parentId: null, kind: 'goal' });
    store.createItem({ title: 'not in the pyramid', parentId: null, kind: 'task' });
    expect(overview(store.ix, false, NOW).map((x) => x.item.title)).toEqual(['Happy life', 'Side project']);
  });
});

describe('statistics', () => {
  /** Midday, so a completion never lands on a different day in another time zone. */
  const at = (day: string) => new Date(`${day}T12:00:00`).getTime();

  function history() {
    const d = device(at('2026-11-02'));
    d.store.seedStarter();
    const find = (t: string) => [...d.store.items.values()].find((i) => i.title === t)!;
    const add = (title: string, parent: string, extra: Partial<Item> = {}) =>
      d.store.createItem({ title, parentId: find(parent).id, kind: 'task', ...extra });
    const run = add('Run', 'Health');
    const report = add('Report', 'Current job', { end: '2026-11-20' });
    const late = add('Late one', 'Current job', { end: '2026-11-10' });
    const weekly = add('Weekly mail', 'Current job', { repeat: 'weekly', planned: '2026-11-02' });
    add('Still open', 'Current job');
    d.at(at('2026-11-17')); // a Tuesday
    d.store.toggleDone(report.id);
    d.store.toggleDone(late.id);
    d.at(at('2026-11-18'));
    d.store.toggleDone(run.id);
    d.store.toggleDone(weekly.id);
    d.at(at('2026-11-19'));
    d.store.toggleDone(weekly.id);
    return { store: d.store, find };
  }

  it('counts finished tasks, and counts habit ticks with the habits instead', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'month', '2026-11-30');
    expect(s.done).toBe(3);
    expect(s.added).toBe(4);
    expect(s.series).toHaveLength(30);
    expect(s.series.reduce((n, b) => n + b.value, 0)).toBe(3);
    expect(s.series.find((b) => b.from === '2026-11-17')!.value).toBe(2);
    expect(s.mix).toEqual({ goals: 3, chores: 0, unfiled: 0, habits: 2 });
    expect(s.habits.map((h) => h.item.title)).toEqual(['Weekly mail']);
  });

  it('compares with the period before and only counts what falls inside the period', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'week', '2026-11-25');
    expect(s.done).toBe(0); // only the weekly habit was ticked on 19 Nov
    expect(s.donePrev).toBe(3); // 17 and 18 Nov
  });

  it('measures on-time finishing only for tasks that had a due date', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'month', '2026-11-30');
    expect(s.onTime).toEqual({ met: 1, total: 2 });
    expect(s.medianDays).toBe(15);
  });

  it('finds the busiest weekday and the longest run of days', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'month', '2026-11-30');
    expect(s.byWeekday).toEqual([0, 2, 1, 0, 0, 0, 0]);
    expect(s.byHour[12]).toBe(3);
    expect(s.streak).toEqual({ current: 0, best: 2 });
    expect(computeStats(store.ix, store.logs.values(), 'month', '2026-11-19').streak.current).toBe(2);
  });

  it('ranks the branches below the top goal by what got done', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'month', '2026-11-30');
    expect(s.branches.map((b) => [b.item.title, b.done])).toEqual([['Wealth', 2], ['Health', 1], ['Happiness', 0]]);
  });

  it('lists the tasks that have been open the longest', () => {
    const { store } = history();
    const s = computeStats(store.ix, store.logs.values(), 'month', '2026-11-30');
    expect(s.oldest.map((o) => [o.item.title, o.days])).toEqual([['Still open', 28]]);
  });

  it('builds weekly and monthly columns for the longer periods', () => {
    const { store } = history();
    const quarter = computeStats(store.ix, store.logs.values(), 'quarter', '2026-11-30');
    expect(quarter.series).toHaveLength(13);
    expect(quarter.series[12].to).toBe('2026-11-30');
    expect(quarter.series.reduce((n, b) => n + b.value, 0)).toBe(3);
    const year = computeStats(store.ix, store.logs.values(), 'year', '2026-11-30');
    expect(year.series.map((b) => b.label).slice(-2)).toEqual(['Oct', 'Nov']);
    expect(year.series[11].value).toBe(3);
  });

  it('picks round axis tops that split in two', () => {
    expect([1, 3, 5, 7, 9, 14, 37, 90, 250].map(niceMax)).toEqual([2, 4, 6, 8, 10, 20, 40, 100, 400]);
  });
});

describe('types of item', () => {
  it('offers lower levels under an item, and smaller objectives and initiatives; never a second goal', () => {
    expect(childKinds('goal')).toEqual(['objective', 'initiative', 'task']);
    expect(childKinds('objective')).toEqual(['objective', 'initiative', 'task']);
    expect(childKinds('initiative')).toEqual(['initiative', 'task']);
    expect(childKinds('task')).toEqual([]);
    expect(parentKinds('goal')).toEqual([]);
    expect(parentKinds('objective')).toEqual(['goal', 'objective']);
    expect(parentKinds('task')).toEqual(['goal', 'objective', 'initiative']);
  });

  it('changes the type of an item, except where it would break the pyramid', () => {
    const { store } = device();
    store.seedStarter();
    const find = (t: string) => [...store.items.values()].find((i) => i.title === t)!;
    const job = find('Current job');
    expect(store.setKind(job.id, 'initiative')).toBe(true);
    expect(store.items.get(job.id)!.kind).toBe('initiative');
    expect(store.setKind(job.id, 'goal')).toBe(false);
    expect(kindBlocked(store.ix, find('Wealth'), 'task')).toMatch(/items below/);
    expect(store.setKind(find('Wealth').id, 'task')).toBe(false);
    expect(store.setKind(find('Happy life').id, 'objective')).toBe(false);
    const loose = store.createItem({ title: 'Loose', parentId: null });
    expect(store.setKind(loose.id, 'initiative')).toBe(true);
  });
});

describe('note editing', () => {
  const blocks = (...texts: string[]) => texts.map((t) => newBlock('p', t));

  it('recognises list and heading markers', () => {
    expect(parseLine('- milk')).toMatchObject({ type: 'bullet', text: 'milk', indent: 0 });
    expect(parseLine('    * eggs')).toMatchObject({ type: 'bullet', text: 'eggs', indent: 2 });
    expect(parseLine('3. third')).toMatchObject({ type: 'number', text: 'third' });
    expect(parseLine('[x] done')).toMatchObject({ type: 'check', text: 'done', checked: true });
    expect(parseLine('- [ ] open')).toMatchObject({ type: 'check', text: 'open', checked: false });
    expect(parseLine('## Plan')).toMatchObject({ type: 'h', text: 'Plan' });
    expect(parseLine('Just text 🙂')).toMatchObject({ type: 'p', text: 'Just text 🙂' });
    expect(shortcut(newBlock(), '- ')).toMatchObject({ type: 'bullet', text: '' });
    expect(shortcut(newBlock(), '[] ')).toMatchObject({ type: 'check', text: '' });
    expect(shortcut(newBlock(), 'no marker')).toBeNull();
    expect(shortcut(newBlock('bullet'), '- nested')).toBeNull();
  });

  it('splits a line at the cursor and keeps the list going', () => {
    const b = [newBlock('bullet', 'buy milk')];
    const e = splitBlock(b, 0, 4);
    expect(e.blocks.map((x) => [x.type, x.text])).toEqual([['bullet', 'buy '], ['bullet', 'milk']]);
    expect(e.focus).toEqual({ id: e.blocks[1].id, caret: 0 });
  });

  it('steps out of a list on Enter in an empty list line', () => {
    const nested = [newBlock('bullet', '', 1)];
    expect(splitBlock(nested, 0, 0).blocks[0]).toMatchObject({ type: 'bullet', indent: 0 });
    const flat = [newBlock('check', '')];
    expect(splitBlock(flat, 0, 0).blocks[0]).toMatchObject({ type: 'p' });
  });

  it('keeps a pyramid link on its line when a new line opens above it', () => {
    const linked = { ...newBlock('p', 'Hire colleague'), itemId: 'x' };
    const e = splitBlock([linked], 0, 0);
    expect(e.blocks.map((x) => [x.text, x.itemId])).toEqual([['', null], ['Hire colleague', 'x']]);
  });

  it('joins a line with the one above on Backspace at its start', () => {
    const b = blocks('Hello ', 'world');
    const e = backspaceAtStart(b, 1)!;
    expect(e.blocks.map((x) => x.text)).toEqual(['Hello world']);
    expect(e.focus).toEqual({ id: b[0].id, caret: 6 });
    expect(backspaceAtStart(b, 0)).toBeNull();
    const list = [newBlock('bullet', 'item')];
    expect(backspaceAtStart(list, 0)!.blocks[0]).toMatchObject({ type: 'p', text: 'item' });
  });

  it('turns pasted lines into separate lines', () => {
    const b = blocks('Start:  end');
    const e = pasteLines(b, 0, 7, 7, 'one\n- two\n[ ] three')!;
    expect(e.blocks.map((x) => [x.type, x.text])).toEqual([['p', 'Start: one'], ['bullet', 'two'], ['check', 'three end']]);
    expect(e.focus.caret).toBe(5);
    expect(pasteLines(b, 0, 0, 0, 'single line')).toBeNull();
  });

  it('numbers each numbered list from 1 and restarts after other text', () => {
    const b = [newBlock('number', 'a'), newBlock('number', 'b'), newBlock('number', 'b1', 1), newBlock('number', 'c'), newBlock('p', 'x'), newBlock('number', 'd')];
    expect(numbering(b)).toEqual([1, 2, 1, 3, 0, 1]);
  });

  describe('a selection over several lines', () => {
    const note = () => [newBlock('p', 'Agenda'), newBlock('bullet', 'carriers'), newBlock('number', 'pricing'), newBlock('p', 'next steps')];

    it('orders its two ends, whichever way it was dragged', () => {
      const a = { index: 2, offset: 1 };
      const b = { index: 0, offset: 4 };
      expect(orderPoints(a, b)).toEqual([b, a]);
      expect(orderPoints(b, a)).toEqual([b, a]);
      expect(orderPoints({ index: 1, offset: 5 }, { index: 1, offset: 2 })).toEqual([{ index: 1, offset: 2 }, { index: 1, offset: 5 }]);
    });

    it('copies as text, with markers on whole lines only', () => {
      const b = note();
      expect(rangeText(b, { index: 0, offset: 2 }, { index: 2, offset: 4 })).toBe('enda\n• carriers\n1. pric');
      expect(rangeText(b, { index: 3, offset: 4 }, { index: 1, offset: 0 })).toBe('• carriers\n1. pricing\nnext');
      expect(rangeText(b, { index: 1, offset: 1 }, { index: 1, offset: 4 })).toBe('arr');
    });

    it('deletes across lines and joins what is left, keeping the first line\'s kind', () => {
      const b = note();
      const e = replaceRange(b, { index: 1, offset: 3 }, { index: 3, offset: 5 }, '');
      expect(e.blocks.map((x) => [x.type, x.text])).toEqual([['p', 'Agenda'], ['bullet', 'carsteps']]);
      expect(e.focus).toEqual({ id: b[1].id, caret: 3 });
    });

    it('replaces the selection with what is typed, or with pasted lines', () => {
      const b = note();
      const typed = replaceRange(b, { index: 2, offset: 7 }, { index: 0, offset: 0 }, 'X');
      expect(typed.blocks.map((x) => x.text)).toEqual(['X', 'next steps']);
      expect(typed.focus).toEqual({ id: b[0].id, caret: 1 });
      const pasted = replaceRange(b, { index: 0, offset: 6 }, { index: 3, offset: 0 }, ':\n- one\n- two');
      expect(pasted.blocks.map((x) => [x.type, x.text])).toEqual([['p', 'Agenda:'], ['bullet', 'one'], ['bullet', 'twonext steps']]);
    });

    it('keeps a pyramid link when lines are joined', () => {
      const b = [newBlock('p', 'one'), { ...newBlock('p', 'two'), itemId: 'x' }];
      expect(replaceRange(b, { index: 0, offset: 3 }, { index: 1, offset: 0 }, '').blocks).toMatchObject([{ text: 'onetwo', itemId: 'x' }]);
    });

    it('always leaves at least one line', () => {
      const b = note();
      const e = replaceRange(b, { index: 0, offset: 0 }, { index: 3, offset: 10 }, '');
      expect(e.blocks).toHaveLength(1);
      expect(e.blocks[0].text).toBe('');
    });

    it('formats every selected line at once, and back to text when they all have the format', () => {
      const b = note();
      const listed = setTypeRange(b, 3, 1, 'bullet');
      expect(listed.map((x) => x.type)).toEqual(['p', 'bullet', 'bullet', 'bullet']);
      expect(setTypeRange(listed, 1, 3, 'bullet').map((x) => x.type)).toEqual(['p', 'p', 'p', 'p']);
      expect(indentRange(listed, 1, 3, 1).map((x) => x.indent)).toEqual([0, 1, 1, 1]);
    });
  });
});

describe('notes sync', () => {
  it('carries notes and their edits between devices', async () => {
    const server = fakeServer();
    const mac = device();
    const phone = device();
    const note = mac.store.createNote('Ideas');
    mac.store.updateNote(note.id, { blocks: [newBlock('bullet', 'Hire a colleague 💡')] });
    await syncOnce(mac.store, server.remote);
    await syncOnce(phone.store, server.remote);
    expect(phone.store.notes.get(note.id)!.blocks[0].text).toBe('Hire a colleague 💡');
    phone.tick(10_000);
    phone.store.deleteNote(note.id);
    await syncOnce(phone.store, server.remote);
    await syncOnce(mac.store, server.remote);
    expect(mac.store.notes.get(note.id)!.deleted).toBe(true);
    expect(mac.store.pendingCount()).toBe(0);
  });

  it('keeps notes in a backup', () => {
    const { store } = device();
    store.createNote('Kept');
    const other = device().store;
    expect(other.importData(store.exportData())).toBe(1);
    expect([...other.notes.values()][0].title).toBe('Kept');
  });
});

describe('drag and drop', () => {
  function tree() {
    const { store } = device();
    store.seedStarter();
    const find = (t: string) => [...store.items.values()].find((i) => i.title === t)!;
    const job = find('Current job');
    const a = store.createItem({ title: 'A', parentId: job.id, kind: 'objective' });
    const b = store.createItem({ title: 'B', parentId: job.id, kind: 'objective' });
    const c = store.createItem({ title: 'C', parentId: job.id, kind: 'objective' });
    const t = store.createItem({ title: 'T', parentId: a.id, kind: 'task' });
    const titles = (id: string) => store.ix.children.get(id)!.map((x) => x.title);
    return { store, find, job, a, b, c, t, titles };
  }

  it('reorders among siblings', () => {
    const { store, job, c, titles } = tree();
    expect(store.placeItem(c.id, job.id, 0)).toBe(true);
    expect(titles(job.id)).toEqual(['C', 'A', 'B']);
    expect(store.placeItem(c.id, job.id, 2)).toBe(true);
    expect(titles(job.id)).toEqual(['A', 'B', 'C']);
  });

  it('moves into another branch at the chosen position', () => {
    const { store, find, a, b, titles } = tree();
    const health = find('Health');
    store.createItem({ title: 'Run', parentId: health.id, kind: 'task' });
    expect(store.placeItem(b.id, health.id, 0)).toBe(true);
    expect(titles(health.id)).toEqual(['B', 'Run']);
    expect(store.items.get(b.id)!.parentId).toBe(health.id);
    expect(titles(a.id)).toEqual(['T']);
  });

  it('refuses moves that would break the pyramid', () => {
    const { store, a, t, job } = tree();
    expect(store.placeItem(a.id, t.id, 0)).toBe(false); // into a task
    expect(store.placeItem(job.id, a.id, 0)).toBe(false); // into its own branch
    expect(store.placeItem(a.id, a.id, 0)).toBe(false); // into itself
    expect(store.placeItem(a.id, null, 0)).toBe(false); // non-goal to the top
    expect(store.placeItem(job.id, null, 1)).toBe(false); // only the one goal sits at the top
  });
});

describe('filter and sort', () => {
  const now = '2026-12-02';
  function data() {
    const { store } = device();
    store.seedStarter();
    const find = (t: string) => [...store.items.values()].find((i) => i.title === t)!;
    const job = find('Current job');
    const o = store.createItem({ title: 'Reporting', parentId: job.id, kind: 'objective' });
    const late = store.createItem({ title: 'Send report', parentId: o.id, kind: 'task', end: '2026-11-28' });
    const soon = store.createItem({ title: 'Book room', parentId: o.id, kind: 'task', end: '2026-12-05', notes: 'big room' });
    const none = store.createItem({ title: 'alpha idea', parentId: o.id, kind: 'task' });
    const steady = store.createItem({ title: 'Eat well', parentId: find('Health').id, kind: 'initiative' });
    store.setOngoing(steady.id, true);
    return { store, find, job, o, late, soon, none, steady: store.items.get(steady.id)! };
  }
  const f = (patch: Partial<ItemFilter>): ItemFilter => ({ ...EMPTY_FILTER, ...patch });

  it('matches on text in the name or the notes', () => {
    const { store, soon } = data();
    expect(matches(soon, f({ text: 'ROOM' }), now)).toBe(true);
    expect(matches(store.items.get(soon.id)!, f({ text: 'big' }), now)).toBe(true);
    expect(matches(soon, f({ text: 'nothing' }), now)).toBe(false);
  });

  it('combines type, status and dates', () => {
    const { store, late, soon, none, steady } = data();
    const all = [...store.ix.byId.values()];
    const names = (x: ItemFilter) => all.filter((i) => matches(i, x, now)).map((i) => i.title).sort();
    expect(names(f({ dates: 'overdue' }))).toEqual([late.title]);
    expect(names(f({ dates: 'week' }))).toEqual([soon.title]);
    expect(names(f({ kinds: ['task'], dates: 'none' }))).toEqual([none.title]);
    expect(names(f({ states: ['ongoing'] }))).toEqual([steady.title]);
    expect(names(f({ withNotes: true }))).toEqual([soon.title]);
  });

  it('drops the old rating conditions and sort from a saved filter', () => {
    const old = { ...EMPTY_FILTER, ratings: [1, 2], checkIn: true, sort: 'rating', desc: true, repeating: true } as unknown as ItemFilter;
    const out = withDefaults(old);
    expect(out).toEqual({ ...EMPTY_FILTER, sort: 'manual', desc: true, repeating: true });
    expect(withDefaults({ sort: 'end' }).sort).toBe('end');
  });

  it('keeps the path above a match in tree views, marked as context', () => {
    const { store, late, o, job } = data();
    const { keep, context } = treeFilter(store.ix, f({ dates: 'overdue' }), now);
    expect(keep.has(late.id) && keep.has(o.id) && keep.has(job.id)).toBe(true);
    expect(context.has(o.id)).toBe(true);
    expect(context.has(late.id)).toBe(false);
  });

  it('sorts by name, date and status, with missing values last either way', () => {
    const { store, late, soon, none } = data();
    const list = [none, soon, late];
    const by = (sort: ItemFilter['sort'], desc = false) => [...list].sort(comparator(store.ix, sort, desc)!).map((i) => i.title);
    expect(by('title')).toEqual(['alpha idea', 'Book room', 'Send report']);
    expect(by('title', true)).toEqual(['Send report', 'Book room', 'alpha idea']);
    expect(by('end')).toEqual(['Send report', 'Book room', 'alpha idea']);
    expect(by('end', true)).toEqual(['Book room', 'Send report', 'alpha idea']);
    expect(comparator(store.ix, 'manual', false)).toBeNull();
  });
});

describe('first sign-in', () => {
  it('sends everything on the device, even rows not marked as changed', async () => {
    const server = fakeServer();
    const disk = new MemoryPersistence();
    const old = new Store(disk);
    await old.init();
    old.seedStarter();
    old.createNote('Ting jeg skal huske');
    // A device whose list of unsent changes was lost or never kept.
    old.dirtyItems.clear();
    old.dirtyNotes.clear();
    await syncOnce(old, server.remote);
    expect(server.items.size).toBe(0);
    old.markAllDirty();
    await syncOnce(old, server.remote);
    expect(server.items.size).toBe(7);
    expect(server.notes.size).toBe(1);
    const fresh = device().store;
    await syncOnce(fresh, server.remote);
    expect(fresh.ix.byId.size).toBe(7);
    expect([...fresh.notes.values()][0].title).toBe('Ting jeg skal huske');
  });
});

describe('three kinds of task', () => {
  function setup() {
    const d = device(Date.parse('2026-12-02T12:00:00'));
    d.store.seedStarter();
    const find = (t: string) => [...d.store.items.values()].find((i) => i.title === t)!;
    const goal = d.store.createItem({ title: 'Send report', parentId: find('Current job').id, kind: 'task' });
    const chore = d.store.createItem({ title: 'Fix the tap', parentId: null, kind: 'task', chore: true });
    const loose = d.store.createItem({ title: 'Look into a course', parentId: null, kind: 'task' });
    const habit = d.store.createItem({ title: 'Stretch', parentId: null, kind: 'task', repeat: 'daily', planned: '2026-12-02' });
    return { ...d, find, goal, chore, loose, habit };
  }

  it('keeps habits out of To do, and chores and habits out of the pyramid', () => {
    const { store, goal, chore, loose, habit } = setup();
    const todo = todoTasks(store.ix).map((t) => t.id);
    expect(todo).toEqual(expect.arrayContaining([goal.id, chore.id, loose.id]));
    expect(todo).not.toContain(habit.id);
    // Only the goal is a root of the pyramid; the loose task, the chore and the habit are not in it.
    expect(roots(store.ix).map((i) => i.kind)).toEqual(['goal']);
    expect(habitItems(store.ix).map((h) => h.id)).toEqual([habit.id]);
    expect(isChore(chore) && !isHabit(chore) && isHabit(habit)).toBe(true);
  });

  it('keeps chores out of the pyramid', () => {
    const { store, find, goal, chore } = setup();
    store.setChore(goal.id, true);
    expect(store.items.get(goal.id)!.parentId).toBeNull();
    expect(isChore(store.items.get(goal.id)!)).toBe(true);
    store.moveItem(chore.id, find('Health').id);
    expect(store.items.get(chore.id)!.chore).toBe(false);
  });

  it('counts streaks per period and lets today\'s tick be undone', () => {
    const { store, habit, at } = setup();
    for (const day of ['2026-11-29', '2026-11-30', '2026-12-01']) {
      at(Date.parse(`${day}T08:00:00`));
      store.addLog(habit.id, 'Done', 'done');
    }
    at(Date.parse('2026-12-02T12:00:00'));
    const item = () => store.items.get(habit.id)!;
    // Created on 2 Dec, but the ticks before count: it was kept three days running.
    expect(habitStats(item(), store.logs.values(), '2026-12-02').current).toBe(3);
    store.toggleDone(habit.id);
    let s = habitStats(item(), store.logs.values(), '2026-12-02');
    expect(s.current).toBe(4);
    expect(s.doneToday).toBe(true);
    expect(item().planned).toBe('2026-12-03');
    store.undoHabitToday(habit.id);
    s = habitStats(item(), store.logs.values(), '2026-12-02');
    expect(s.doneToday).toBe(false);
    expect(s.current).toBe(3);
    expect(item().planned).toBe('2026-12-02');
    // A missed day breaks it.
    expect(habitStats(item(), store.logs.values(), '2026-12-04').current).toBe(0);
  });

  it('treats a week as one period for a weekly habit', () => {
    const { store, at } = setup();
    at(Date.parse('2026-11-02T12:00:00'));
    const h = store.createItem({ title: 'Long run', parentId: null, kind: 'task', repeat: 'weekly', planned: '2026-11-02' });
    for (const day of ['2026-11-04', '2026-11-12', '2026-11-13', '2026-11-18']) {
      at(Date.parse(`${day}T08:00:00`));
      store.addLog(h.id, 'Done', 'done');
    }
    const s = habitStats(h, store.logs.values(), '2026-11-24', 30);
    // Weeks of 2, 9 and 16 Nov kept; the week of 23 Nov is still open and does not count yet.
    expect(s.current).toBe(3);
    expect(s.kept).toBe(3);
    expect(s.total).toBe(3);
    expect(periodsBetween('2026-11-02', '2026-11-24', 'weekly')).toHaveLength(4);
  });
});

describe('habits always repeat', () => {
  it('never makes a task ongoing; that stays for objectives and initiatives', () => {
    const { store } = device();
    const t = store.createItem({ title: 'Keep the garage tidy', parentId: null, kind: 'task', chore: true });
    store.setOngoing(t.id, true);
    expect(store.items.get(t.id)!.ongoing).toBeFalsy();
    const i = store.createItem({ title: 'Answer within a day', parentId: null, kind: 'initiative' });
    store.setOngoing(i.id, true);
    expect(store.items.get(i.id)!.ongoing).toBe(true);
  });

  it('turns an ongoing item made a task into a daily habit, due today', () => {
    const { store } = device(Date.parse('2026-12-02T12:00:00'));
    const top = store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    const i = store.createItem({ title: 'Walk every day', parentId: top.id, kind: 'initiative' });
    store.setOngoing(i.id, true);
    expect(store.setKind(i.id, 'task')).toBe(true);
    const after = store.items.get(i.id)!;
    expect([after.ongoing, after.repeat, after.planned, after.status]).toEqual([false, 'daily', '2026-12-02', 'todo']);
    expect(isHabit(after)).toBe(true);
  });

  it('moves a rated standard from an older version over to a daily habit, keeping its ratings in the log', () => {
    const { store } = device(Date.parse('2026-12-02T12:00:00'));
    const at = '2026-11-30T10:00:00.000Z';
    const old = { ...store.createItem({ title: 'Habit-to-be', parentId: null, kind: 'task' }), ongoing: true, status: 'active' as const, rating: 4, ratedAt: at };
    const paused = { ...store.createItem({ title: 'Paused standard', parentId: null, kind: 'task' }), ongoing: true, status: 'dropped' as const };
    store.applyRemote({ items: [{ ...old, updatedAt: '2099-01-01T00:00:00.000Z' }, { ...paused, updatedAt: '2099-01-01T00:00:00.000Z' }], logs: [{ id: 'r1', itemId: old.id, kind: 'rating', text: '4', at, updatedAt: at, deleted: false }] });
    const a = store.items.get(old.id)!;
    expect([a.ongoing, a.repeat, a.planned, a.status]).toEqual([false, 'daily', '2026-12-02', 'todo']);
    expect(store.items.get(paused.id)!.status).toBe('dropped');
    expect(store.logs.has('r1')).toBe(true);
    expect(habitItems(store.ix).map((h) => h.id)).toEqual([old.id]);
    expect(habitItems(store.ix, true).map((h) => h.id)).toEqual([old.id, paused.id]);
  });
});

describe('ongoing objectives and initiatives', () => {
  it('lists the running ones in pyramid order, and switching back gives a status again', () => {
    const { store } = device(Date.parse('2026-12-01T09:00:00'));
    const top = store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    const mk = (title: string) => {
      const i = store.createItem({ title, parentId: top.id, kind: 'initiative' });
      store.setOngoing(i.id, true);
      return i;
    };
    const calm = mk('Answer within a day');
    const fit = mk('Stay fit');
    store.createItem({ title: 'Finish the course', parentId: top.id, kind: 'initiative' });
    expect(ongoingItems(store.ix).map((i) => i.title)).toEqual([calm.title, fit.title]);
    store.setOngoing(calm.id, false);
    expect(store.items.get(calm.id)!.status).toBe('todo');
    expect(ongoingItems(store.ix).map((i) => i.id)).toEqual([fit.id]);
  });
});

describe('recently deleted', () => {
  it('brings back a whole deleted pyramid, and only what went with it', () => {
    const { store, tick } = device();
    const top = store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    const area = store.createItem({ title: 'Health', parentId: top.id, kind: 'objective' });
    const task = store.createItem({ title: 'Run', parentId: area.id, kind: 'task' });
    const old = store.createItem({ title: 'Old task', parentId: area.id, kind: 'task' });
    tick();
    store.deleteItem(old.id); // deleted on its own, earlier
    tick(60_000);
    store.deleteItem(top.id); // the accident
    expect(store.ix.byId.size).toBe(0);

    const groups = store.deletedGroups();
    expect(groups.map((g) => [g.item.title, g.count])).toEqual([
      ['Happy life', 2],
      ['Old task', 0],
    ]);

    tick();
    expect(store.restoreItem(top.id)).toBe(3);
    expect([...store.ix.byId.values()].map((i) => i.title).sort()).toEqual(['Happy life', 'Health', 'Run']);
    expect(pathOf(store.ix, task.id).map((i) => i.title)).toEqual(['Happy life', 'Health', 'Run']);
    expect(store.deletedGroups().map((g) => g.item.title)).toEqual(['Old task']);
  });

  it('a restore wins over the delete on other devices', async () => {
    const server = fakeServer();
    const a = device();
    const top = a.store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    await syncOnce(a.store, server.remote);
    a.tick();
    a.store.deleteItem(top.id);
    await syncOnce(a.store, server.remote);
    a.tick();
    a.store.restoreItem(top.id);
    await syncOnce(a.store, server.remote);
    const b = device(Date.parse('2026-12-02T10:00:00Z'));
    await syncOnce(b.store, server.remote);
    expect(b.store.ix.byId.get(top.id)?.title).toBe('Happy life');
  });
});

describe('outline with the top goal', () => {
  it('starts at the top goal, and a finished top goal hides its branch', () => {
    const { store } = device();
    const top = store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
    store.createItem({ title: 'Health', parentId: top.id, kind: 'objective' });
    const open = (i: Item) => i.status !== 'done';
    expect(visibleRows(store.ix, () => true, open).map((r) => [r.item.title, r.depth])).toEqual([['Happy life', 0], ['Health', 1]]);
    store.setStatus(top.id, 'done');
    expect(visibleRows(store.ix, () => true, open)).toEqual([]);
  });
});

describe('moving to one goal without areas', () => {
  /** A pyramid as it looked with areas, built without running the move. */
  function oldPyramid(store: Store) {
    const mk = (title: string, kind: string, parentId: string | null, extra: Partial<Item> = {}) =>
      store.createItem({ title, parentId, kind: kind as Item['kind'], ...extra });
    const top = mk('Happy life', 'goal', null);
    const health = mk('Health', 'area', top.id);
    const wealth = mk('Wealth', 'area', top.id);
    const run = mk('Run a marathon', 'goal', health.id);
    const read = mk('Read 20 pages', 'task', health.id);
    const job = mk('Success in current job', 'goal', wealth.id);
    const hub = mk('Get a hub up and running', 'goal', job.id);
    const arco = mk('Find alternatives to ARCO', 'objective', hub.id);
    const survey = mk('Customer survey', 'initiative', arco.id);
    const task = mk('Call ARCO', 'task', arco.id);
    return { top, health, wealth, run, read, job, hub, arco, survey, task };
  }
  const kindOf = (store: Store, id: string) => store.items.get(id)!.kind;

  it('removes areas, lifts what was in them, and shifts goals and objectives down one level', () => {
    const { store } = device();
    const p = oldPyramid(store);
    store.migrateLevels();
    expect(store.ix.byId.has(p.health.id)).toBe(false);
    expect(store.ix.byId.has(p.wealth.id)).toBe(false);
    // What was in the areas takes their place under the goal, in the same order.
    expect(store.ix.children.get(p.top.id)!.map((i) => i.title)).toEqual(['Run a marathon', 'Read 20 pages', 'Success in current job']);
    expect(kindOf(store, p.top.id)).toBe('goal');
    expect(kindOf(store, p.run.id)).toBe('objective');
    expect(kindOf(store, p.job.id)).toBe('objective');
    expect(kindOf(store, p.hub.id)).toBe('objective');
    expect(kindOf(store, p.arco.id)).toBe('initiative');
    expect(kindOf(store, p.survey.id)).toBe('initiative');
    expect(kindOf(store, p.task.id)).toBe('task');
    expect(pathOf(store.ix, p.task.id).map((i) => i.title)).toEqual([
      'Happy life',
      'Success in current job',
      'Get a hub up and running',
      'Find alternatives to ARCO',
      'Call ARCO',
    ]);
    // The removed areas are not offered for restore, and a note on the goal says what happened.
    expect(store.deletedGroups()).toEqual([]);
    expect(logsFor(store.logs, p.top.id).map((l) => l.text).join()).toMatch(/Areas were removed/);
  });

  it('never shifts twice, and later only tidies stray areas and goals', () => {
    const { store } = device();
    const p = oldPyramid(store);
    store.migrateLevels();
    store.migrateLevels();
    expect(kindOf(store, p.job.id)).toBe('objective');
    expect(kindOf(store, p.arco.id)).toBe('initiative');
    // An old version of the app on another device adds an area with a goal in it.
    const stray = store.createItem({ title: 'Hobbies', parentId: p.top.id, kind: 'area' as Item['kind'] });
    const goal = store.createItem({ title: 'Learn guitar', parentId: stray.id, kind: 'goal' });
    store.migrateLevels();
    expect(store.ix.byId.has(stray.id)).toBe(false);
    expect(kindOf(store, goal.id)).toBe('objective');
    expect(store.items.get(goal.id)!.parentId).toBe(p.top.id);
    expect(kindOf(store, p.job.id)).toBe('objective'); // not shifted again
    expect(kindOf(store, p.hub.id)).toBe('objective');
  });

  it('two devices that both move the same old pyramid end up the same after sync', async () => {
    const server = fakeServer();
    const a = device();
    const p = oldPyramid(a.store);
    await syncOnce(a.store, server.remote);
    const b = device();
    await syncOnce(b.store, server.remote); // b has the old pyramid too, not yet moved
    a.tick();
    a.store.migrateLevels();
    b.tick(2000);
    b.store.migrateLevels();
    await syncOnce(a.store, server.remote);
    await syncOnce(b.store, server.remote);
    await syncOnce(a.store, server.remote);
    for (const s of [a.store, b.store]) {
      expect(kindOf(s, p.job.id)).toBe('objective');
      expect(kindOf(s, p.arco.id)).toBe('initiative');
      expect(s.ix.byId.has(p.health.id)).toBe(false);
    }
  });
});

describe('ticking habits on earlier days', () => {
  it('records a forgotten day, counts it in the streak, and can take it back', () => {
    const { store } = device(Date.parse('2026-12-07T09:00:00'));
    const h = store.createItem({ title: 'Stretch', parentId: null, kind: 'task', repeat: 'daily', planned: '2026-12-07' });
    store.setHabitDay(h.id, '2026-12-07', true);
    store.setHabitDay(h.id, '2026-12-06', true);
    store.setHabitDay(h.id, '2026-12-06', true); // a second tap on a ticked day changes nothing
    expect(habitStats(store.ix.byId.get(h.id)!, store.logs.values(), '2026-12-07').current).toBe(2);
    expect(store.ix.byId.get(h.id)!.planned).toBe('2026-12-08');
    store.setHabitDay(h.id, '2026-12-06', false);
    expect(habitStats(store.ix.byId.get(h.id)!, store.logs.values(), '2026-12-07').current).toBe(1);
    store.setHabitDay(h.id, '2026-12-09', true); // the future cannot be ticked
    expect([...store.logs.values()].filter((l) => !l.deleted && l.kind === 'done')).toHaveLength(1);
    store.setHabitDay(h.id, '2026-12-07', false);
    expect(store.ix.byId.get(h.id)!.planned).toBe('2026-12-07');
  });

  it('scores each day by the daily and weekday habits that were kept', () => {
    const { store } = device(Date.parse('2026-12-07T09:00:00'));
    const made = { createdAt: '2026-12-01T08:00:00.000Z' };
    const a = store.createItem({ title: 'Daily', parentId: null, kind: 'task', repeat: 'daily', ...made });
    store.createItem({ title: 'Weekdays', parentId: null, kind: 'task', repeat: 'weekdays', ...made });
    store.createItem({ title: 'Weekly', parentId: null, kind: 'task', repeat: 'weekly', ...made });
    store.setHabitDay(a.id, '2026-12-05', true);
    const habits = [...store.ix.byId.values()];
    const s = dayScores(habits, store.logs.values(), ['2026-12-04', '2026-12-05', '2026-11-30']);
    expect(s.get('2026-12-04')).toEqual({ due: 2, kept: 0 }); // Friday: daily and weekdays
    expect(s.get('2026-12-05')).toEqual({ due: 1, kept: 1 }); // Saturday: only daily
    expect(s.get('2026-11-30')).toEqual({ due: 0, kept: 0 }); // before they existed
  });

  it('counts a weekday habit ticked at the weekend on that day', () => {
    const { store } = device(Date.parse('2026-12-13T09:00:00'));
    const made = { createdAt: '2026-12-01T08:00:00.000Z' };
    store.createItem({ title: 'Train', parentId: null, kind: 'task', repeat: 'daily', ...made });
    const b = store.createItem({ title: 'No sugar', parentId: null, kind: 'task', repeat: 'weekdays', ...made });
    const c = store.createItem({ title: 'One plate', parentId: null, kind: 'task', repeat: 'weekdays', ...made });
    const w = store.createItem({ title: 'Weekly', parentId: null, kind: 'task', repeat: 'weekly', ...made });
    for (const id of [b.id, c.id, w.id]) store.setHabitDay(id, '2026-12-12', true);
    const s = dayScores([...store.ix.byId.values()], store.logs.values(), ['2026-12-12', '2026-12-06']);
    expect(s.get('2026-12-12')).toEqual({ due: 3, kept: 2 }); // Saturday: two of three, not 0 of 1
    expect(s.get('2026-12-06')).toEqual({ due: 1, kept: 0 }); // a weekend without ticks: only the daily one
  });

  it('shades the rest of a kept week for a weekly habit', () => {
    const { store } = device(Date.parse('2026-12-09T09:00:00'));
    const w = store.createItem({ title: 'Plan', parentId: null, kind: 'task', repeat: 'weekly', createdAt: '2026-11-01T08:00:00.000Z' });
    store.setHabitDay(w.id, '2026-12-08', true);
    const days = habitDays(store.ix.byId.get(w.id)!, store.logs.values(), '2026-12-07', '2026-12-13', '2026-12-09');
    expect(days.map((d) => (d.done ? 'x' : d.covered ? '~' : d.future ? '.' : '-')).join('')).toBe('~x~~~~~');
    expect(days.filter((d) => d.future).length).toBe(4);
  });
});

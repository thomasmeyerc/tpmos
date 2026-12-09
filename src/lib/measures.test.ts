import { describe, expect, it } from 'vitest';
import { MemoryPersistence } from './db';
import { EMPTY_FILTER, matches } from './filter';
import {
  canMeasure,
  currentValue,
  formatValue,
  goalText,
  isMet,
  latestReadings,
  measureProgress,
  measureScore,
  measuresLabel,
  metCount,
  parseNumber,
  parseReading,
  readingsOf,
} from './measures';
import { layoutStack } from './stack';
import { measureReview } from './stats';
import { Store } from './store';
import { itemFromRow, itemToRow, syncOnce, type Remote } from './syncCore';
import { buildIndex, progress } from './tree';
import type { Item, LogEntry, Measure, Note } from './types';

const DAY = 86_400_000;

function device(startMs = Date.parse('2026-12-02T09:00:00Z')) {
  let t = startMs;
  const store = new Store(new MemoryPersistence(), () => new Date(t));
  return { store, tick: (ms = 1000) => (t += ms) };
}

const target = (start: number, to: number, extra: Partial<Measure> = {}): Omit<Measure, 'id'> => ({
  name: 'Revenue',
  unit: 'm kr',
  type: 'target',
  start,
  target: to,
  ...extra,
});

const keep = (limit: number, side: 'above' | 'below'): Omit<Measure, 'id'> => ({
  name: 'Sleep',
  unit: 'hours',
  type: 'keep',
  start: 0,
  target: limit,
  keep: side,
});

/** The starter shape: one goal with an objective and an initiative below. */
function pyramid() {
  const d = device();
  const goal = d.store.createItem({ title: 'Happy life', parentId: null, kind: 'goal' });
  const obj = d.store.createItem({ title: 'Wealth', parentId: goal.id, kind: 'objective' });
  const ini = d.store.createItem({ title: 'Grow the hub', parentId: obj.id, kind: 'initiative' });
  return { ...d, goal, obj, ini };
}

describe('measure rules', () => {
  const m = (x: Omit<Measure, 'id'>): Measure => ({ ...x, id: 'm1' });

  it('counts a target as the share of the way from the baseline, in either direction', () => {
    expect(measureProgress(m(target(4, 6)), 5)).toBe(0.5);
    expect(measureProgress(m(target(4, 6)), 3)).toBe(0);
    expect(measureProgress(m(target(4, 6)), 9)).toBe(1);
    // Down is progress when the target is lower: weight from 82 to 76.
    expect(measureProgress(m(target(82, 76)), 79)).toBe(0.5);
    expect(measureProgress(m(target(82, 76)), 84)).toBe(0);
    // A target equal to the start is reached only on the value itself.
    expect(measureProgress(m(target(5, 5)), 5)).toBe(1);
    expect(measureProgress(m(target(5, 5)), 4)).toBe(0);
    expect(measureProgress(m(target(4, 6)), null)).toBe(0);
  });

  it('counts a limit as kept or not, and unknown until there is a value', () => {
    expect(isMet(m(keep(7, 'above')), 7.5)).toBe(true);
    expect(isMet(m(keep(7, 'above')), 6)).toBe(false);
    expect(isMet(m(keep(75, 'below')), 74)).toBe(true);
    expect(isMet(m(keep(75, 'below')), 76)).toBe(false);
    expect(isMet(m(keep(75, 'below')), null)).toBe(null);
    expect(measureProgress(m(keep(7, 'above')), 8)).toBe(1);
    expect(measureProgress(m(keep(7, 'above')), 6)).toBe(0);
    expect(isMet(m(target(0, 10)), 10)).toBe(true);
  });

  it('reads numbers the way people type them, with a comma or a point', () => {
    expect(parseNumber('4,5')).toBe(4.5);
    expect(parseNumber('4.5')).toBe(4.5);
    expect(parseNumber(' 1 000 ')).toBe(1000);
    expect(parseNumber('1.000,5')).toBe(1000.5);
    expect(parseNumber('1,000.5')).toBe(1000.5);
    expect(parseNumber('1.000.000')).toBe(1000000);
    expect(parseNumber('1,000,000')).toBe(1000000);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('−3')).toBe(-3);
    expect(parseNumber('+7')).toBe(7);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('')).toBe(null);
    expect(parseNumber('abc')).toBe(null);
    expect(parseNumber('4 kg')).toBe(null);
  });

  it('writes values with their unit', () => {
    expect(formatValue(45, '%', 'en-GB')).toBe('45%');
    expect(formatValue(4.25, 'm kr', 'en-GB')).toBe('4.25 m kr');
    expect(formatValue(1234.6, '', 'en-GB')).toBe('1,235');
    expect(formatValue(null, 'kg', 'en-GB')).toBe('–');
    expect(goalText(m(target(4, 6)), 'en-GB')).toBe('From 4 to 6 m kr');
    expect(goalText(m(keep(75, 'below')), 'en-GB')).toBe('At most 75 hours');
    expect(goalText(m(keep(7, 'above')), 'en-GB')).toBe('At least 7 hours');
  });

  it('names the measures after the framework that fits the level, and only where they fit', () => {
    const base = { id: 'x', parentId: null, title: '', notes: '', status: 'todo', start: null, end: null, planned: null, repeat: null, sort: 0, createdAt: '', updatedAt: '', completedAt: null, deleted: false } as const;
    expect(measuresLabel({ ...base, kind: 'objective' }).many).toBe('Key results');
    expect(measuresLabel({ ...base, kind: 'initiative' }).many).toBe('Measures');
    expect(measuresLabel({ ...base, kind: 'initiative', ongoing: true }).many).toBe('KPIs');
    expect(canMeasure({ ...base, kind: 'goal' })).toBe(false);
    expect(canMeasure({ ...base, kind: 'task' })).toBe(false);
    expect(canMeasure({ ...base, kind: 'objective' })).toBe(true);
  });

  it('ignores log entries that are not valid readings', () => {
    const l = (text: string, kind: LogEntry['kind'] = 'measure'): LogEntry => ({ id: text, itemId: 'i', kind, text, at: '2026-12-01T00:00:00Z', updatedAt: '', deleted: false });
    expect(parseReading(l('{"m":"a","v":3}'))).toEqual({ measureId: 'a', value: 3, at: '2026-12-01T00:00:00Z' });
    expect(parseReading(l('not json'))).toBe(null);
    expect(parseReading(l('{"m":"a","v":"3"}'))).toBe(null);
    expect(parseReading(l('{"m":"a","v":3}', 'note'))).toBe(null);
  });
});

describe('measures in the store', () => {
  it('adds measures only to objectives and initiatives, and tidies what is typed', () => {
    const { store, goal, obj } = pyramid();
    const task = store.createItem({ title: 'Call', parentId: obj.id, kind: 'task' });
    expect(store.addMeasure(goal.id, target(0, 1))).toBe(null);
    expect(store.addMeasure(task.id, target(0, 1))).toBe(null);
    const m = store.addMeasure(obj.id, { ...target(4, 6), name: '  Revenue ', unit: ' m kr ' })!;
    expect(store.items.get(obj.id)!.measures).toEqual([{ id: m.id, name: 'Revenue', unit: 'm kr', type: 'target', start: 4, target: 6 }]);
    const k = store.addMeasure(obj.id, { ...keep(7, 'below'), name: '' })!;
    expect(store.items.get(obj.id)!.measures![1]).toMatchObject({ name: 'Untitled', type: 'keep', keep: 'below' });
    store.updateMeasure(obj.id, k.id, { type: 'target', start: 1, target: 2 });
    expect(store.items.get(obj.id)!.measures![1].keep).toBeUndefined();
    expect(store.items.get(obj.id)!.measures![1].type).toBe('target');
    store.updateMeasure(obj.id, 'nope', { name: 'x' });
    expect(store.items.get(obj.id)!.measures!.map((x) => x.id)).toEqual([m.id, k.id]);
  });

  it('keeps one reading a day per measure, a history across days, and the latest as the value', () => {
    const { store, tick, obj } = pyramid();
    const m = store.addMeasure(obj.id, target(4, 6))!;
    expect(currentValue(store.items.get(obj.id)!.measures![0], store.ix.latest)).toBe(4);
    store.recordReading(obj.id, m.id, 4.5);
    tick(60_000);
    store.recordReading(obj.id, m.id, 4.8);
    expect(readingsOf(store.logs.values(), m.id).map((r) => r.value)).toEqual([4.8]);
    tick(DAY);
    store.recordReading(obj.id, m.id, 5);
    expect(readingsOf(store.logs.values(), m.id).map((r) => r.value)).toEqual([4.8, 5]);
    expect(store.ix.latest.get(m.id)!.value).toBe(5);
    expect(measureScore(store.items.get(obj.id)!, store.ix.latest)).toBe(0.5);
    expect(store.recordReading(obj.id, 'unknown', 1)).toBe(null);
    expect(store.recordReading(obj.id, m.id, Number.NaN)).toBe(null);
  });

  it('removing a measure takes its readings with it', () => {
    const { store, tick, obj } = pyramid();
    const a = store.addMeasure(obj.id, target(0, 10))!;
    const b = store.addMeasure(obj.id, target(0, 10))!;
    store.recordReading(obj.id, a.id, 3);
    store.recordReading(obj.id, b.id, 4);
    tick();
    store.removeMeasure(obj.id, a.id);
    expect(store.items.get(obj.id)!.measures!.map((m) => m.id)).toEqual([b.id]);
    expect(readingsOf(store.logs.values(), a.id)).toEqual([]);
    expect(readingsOf(store.logs.values(), b.id).length).toBe(1);
    expect(store.ix.latest.has(a.id)).toBe(false);
  });

  it('counts how many are reached or kept', () => {
    const { store, obj } = pyramid();
    const a = store.addMeasure(obj.id, target(0, 10))!;
    const b = store.addMeasure(obj.id, keep(7, 'above'))!;
    expect(metCount(store.items.get(obj.id)!, store.ix.latest)).toEqual({ met: 0, total: 2 });
    store.recordReading(obj.id, a.id, 10);
    store.recordReading(obj.id, b.id, 8);
    expect(metCount(store.items.get(obj.id)!, store.ix.latest)).toEqual({ met: 2, total: 2 });
  });
});

describe('progress follows measures', () => {
  it('an item with measures is as far as its measures, and its tasks show on their own', () => {
    const { store, ini } = pyramid();
    const t1 = store.createItem({ title: 'A', parentId: ini.id, kind: 'task' });
    store.createItem({ title: 'B', parentId: ini.id, kind: 'task' });
    store.toggleDone(t1.id);
    expect(progress(store.ix, ini.id)).toEqual({ done: 1, total: 2 });
    const m = store.addMeasure(ini.id, target(0, 4))!;
    store.recordReading(ini.id, m.id, 1);
    expect(progress(store.ix, ini.id)).toEqual({ done: 0.25, total: 1, measured: true });
    expect(progress(store.ix, ini.id, false)).toEqual({ done: 1, total: 2 });
  });

  it('higher up, a measured item weighs as much as the tasks below it, filled by its measures', () => {
    const { store, obj, ini } = pyramid();
    store.createItem({ title: 'A', parentId: ini.id, kind: 'task' });
    store.createItem({ title: 'B', parentId: ini.id, kind: 'task' });
    const loose = store.createItem({ title: 'C', parentId: obj.id, kind: 'task' });
    store.toggleDone(loose.id);
    const m = store.addMeasure(ini.id, target(0, 10))!;
    store.recordReading(ini.id, m.id, 5);
    // Initiative: weight 2 (its tasks), half way. Loose task: 1 of 1.
    expect(progress(store.ix, obj.id)).toEqual({ done: 2, total: 3 });
    // A measured item with nothing below weighs one.
    const solo = store.createItem({ title: 'Solo', parentId: obj.id, kind: 'initiative' });
    store.addMeasure(solo.id, target(0, 1));
    expect(progress(store.ix, obj.id)).toEqual({ done: 2, total: 4 });
  });

  it('a branch marked done counts in full whatever its measures say, and dropped work leaves the count', () => {
    const { store, obj, ini } = pyramid();
    store.createItem({ title: 'A', parentId: ini.id, kind: 'task' });
    store.addMeasure(ini.id, target(0, 10));
    expect(progress(store.ix, obj.id)).toEqual({ done: 0, total: 1 });
    store.setStatus(ini.id, 'done');
    expect(progress(store.ix, obj.id)).toEqual({ done: 1, total: 1 });
    store.setStatus(ini.id, 'dropped');
    expect(progress(store.ix, obj.id)).toEqual({ done: 0, total: 0 });
  });

  it('KPIs on an ongoing item are kept or not, and never turn into progress', () => {
    const { store, obj, ini } = pyramid();
    store.createItem({ title: 'A', parentId: obj.id, kind: 'task' });
    store.setOngoing(ini.id, true);
    const k = store.addMeasure(ini.id, keep(8, 'below'))!;
    store.recordReading(ini.id, k.id, 6);
    expect(progress(store.ix, ini.id).measured).toBeUndefined();
    expect(progress(store.ix, obj.id)).toEqual({ done: 0, total: 1 });
    expect(metCount(store.items.get(ini.id)!, store.ix.latest)).toEqual({ met: 1, total: 1 });
  });

  it('measures on an item that turns into a task are kept but no longer count', () => {
    const { store, obj } = pyramid();
    const ini2 = store.createItem({ title: 'Leaf', parentId: obj.id, kind: 'initiative' });
    store.addMeasure(ini2.id, target(0, 1));
    store.setKind(ini2.id, 'task');
    expect(store.items.get(ini2.id)!.measures!.length).toBe(1);
    expect(measureScore(store.items.get(ini2.id)!, store.ix.latest)).toBe(null);
  });

  it('the drawn pyramid fills a measured block by its measures', () => {
    const { store, goal, obj } = pyramid();
    const solo = store.createItem({ title: 'Solo', parentId: obj.id, kind: 'initiative' });
    const m = store.addMeasure(solo.id, target(0, 4))!;
    store.recordReading(solo.id, m.id, 3);
    const blocks = layoutStack(store.ix, store.items.get(goal.id)!, false).blocks;
    expect(blocks.find((b) => b.item.id === solo.id)!.done).toBe(0.75);
  });
});

describe('measures elsewhere', () => {
  it('Filter can show only items with measures', () => {
    const { store, obj, ini } = pyramid();
    store.addMeasure(obj.id, target(0, 1));
    const f = { ...EMPTY_FILTER, measured: true };
    expect(matches(store.items.get(obj.id)!, f, '2026-12-02')).toBe(true);
    expect(matches(store.items.get(ini.id)!, f, '2026-12-02')).toBe(false);
  });

  it('Statistics lists the measures that still matter, furthest behind first', () => {
    const { store, obj, ini, goal } = pyramid();
    const a = store.addMeasure(obj.id, { ...target(0, 10), name: 'Ahead' })!;
    store.addMeasure(ini.id, { ...target(0, 10), name: 'Behind' });
    store.recordReading(obj.id, a.id, 8);
    const k = store.addMeasure(ini.id, keep(5, 'above'))!;
    let review = measureReview(store.ix);
    expect(review.map((r) => r.measure.name)).toEqual(['Behind', 'Sleep', 'Ahead']);
    expect(review.find((r) => r.measure.id === k.id)!.met).toBe(null);
    store.recordReading(ini.id, k.id, 6);
    review = measureReview(store.ix);
    expect(review.find((r) => r.measure.id === k.id)!.met).toBe(true);
    // Finished and dropped work leaves the review.
    store.setStatus(ini.id, 'done');
    expect(measureReview(store.ix).map((r) => r.measure.name)).toEqual(['Ahead']);
    store.setStatus(goal.id, 'dropped');
    expect(measureReview(store.ix)).toEqual([]);
  });

  it('an index built without logs knows no readings', () => {
    const { store, obj } = pyramid();
    const m = store.addMeasure(obj.id, target(0, 10))!;
    store.recordReading(obj.id, m.id, 5);
    expect(buildIndex(store.items.values()).latest.size).toBe(0);
    expect(latestReadings(store.logs.values()).get(m.id)!.value).toBe(5);
  });

  it('measures survive the trip to the database and back, and old rows without them still load', () => {
    const { store, obj } = pyramid();
    store.addMeasure(obj.id, target(4, 6));
    const item = store.items.get(obj.id)!;
    const row = itemToRow(item);
    expect(itemFromRow(row).measures).toEqual(item.measures);
    const { measures: _, ...old } = row;
    expect(itemFromRow(old).measures).toEqual([]);
  });

  it('readings recorded on two devices merge instead of overwriting each other', async () => {
    const server = (() => {
      let n = 0;
      const tables = { items: new Map<string, { row: Item; stamp: number }>(), logs: new Map<string, { row: LogEntry; stamp: number }>(), notes: new Map<string, { row: Note; stamp: number }>() };
      const pull = <T>(t: Map<string, { row: T; stamp: number }>, c: string | null) => {
        const since = c ? Number(c) : 0;
        const hits = [...t.values()].filter((v) => v.stamp > since);
        return { rows: hits.map((v) => v.row), cursor: hits.length ? String(Math.max(...hits.map((h) => h.stamp))) : null };
      };
      const push = <T extends { id: string; updatedAt: string }>(t: Map<string, { row: T; stamp: number }>, rows: T[]) => {
        for (const row of rows) {
          const cur = t.get(row.id);
          if (cur && row.updatedAt < cur.row.updatedAt) continue;
          t.set(row.id, { row: { ...row }, stamp: ++n });
        }
      };
      const remote: Remote = {
        pullItems: async (c) => pull(tables.items, c),
        pullLogs: async (c) => pull(tables.logs, c),
        pullNotes: async (c) => pull(tables.notes, c),
        pushItems: async (r) => push(tables.items, r),
        pushLogs: async (r) => push(tables.logs, r),
        pushNotes: async (r) => push(tables.notes, r),
      };
      return remote;
    })();
    const mac = pyramid();
    const a = mac.store.addMeasure(mac.obj.id, target(0, 10))!;
    const b = mac.store.addMeasure(mac.obj.id, target(0, 10))!;
    await syncOnce(mac.store, server);
    const phone = device(Date.parse('2026-12-02T09:00:00Z'));
    await syncOnce(phone.store, server);
    // Each device records a different measure, and the phone also renames the objective.
    mac.tick(DAY);
    mac.store.recordReading(mac.obj.id, a.id, 3);
    phone.tick(DAY + 5000);
    phone.store.recordReading(mac.obj.id, b.id, 7);
    phone.store.updateItem(mac.obj.id, { title: 'Wealth and freedom' });
    await syncOnce(mac.store, server);
    await syncOnce(phone.store, server);
    await syncOnce(mac.store, server);
    for (const s of [mac.store, phone.store]) {
      expect(s.ix.latest.get(a.id)!.value).toBe(3);
      expect(s.ix.latest.get(b.id)!.value).toBe(7);
      expect(s.items.get(mac.obj.id)!.measures!.length).toBe(2);
    }
  });
});

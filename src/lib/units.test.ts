import { describe, expect, it } from 'vitest';
import {
  dateRange,
  endOfMonth,
  endOfQuarter,
  endOfYear,
  relativeDate,
  shortDate,
  startOfNextMonth,
  thisFriday,
  weekdayShort,
} from './dates';
import { daysUntil, dueDay, habitStats, isDue, periodOf, periodWord, recentDays } from './habits';
import { newBlock } from './notes';
import { applyOrder, moveTo } from './order';
import { readSettings } from './settings';
import { needsAttention } from './tree';
import { itemFromRow, itemToRow, logFromRow, logToRow, noteFromRow, noteToRow } from './syncCore';
import type { Day, Item, LogEntry, Note, Repeat } from './types';

// 3 Dec 2026 is a Thursday.
const THU: Day = '2026-12-03';

function habit(repeat: Repeat, created: Day, extra: Partial<Item> = {}): Item {
  return {
    id: 'h',
    parentId: null,
    kind: 'task',
    title: 'Stretch',
    notes: '',
    status: 'todo',
    start: null,
    end: null,
    planned: null,
    repeat,
    pinned: false,
    sort: 0,
    createdAt: `${created}T08:00:00`,
    updatedAt: `${created}T08:00:00`,
    completedAt: null,
    deleted: false,
    ...extra,
  } as Item;
}

/** Ticks on the given days, at noon local time. */
const ticks = (...days: Day[]): LogEntry[] =>
  days.map((d, i) => ({ id: `l${i}`, itemId: 'h', kind: 'done', text: '', at: `${d}T12:00:00`, updatedAt: `${d}T12:00:00`, deleted: false }));

describe('habit streaks', () => {
  it('counts a daily streak and does not break it while today is still open', () => {
    const s = habitStats(habit('daily', '2026-11-28'), ticks('2026-11-30', '2026-12-01', '2026-12-02'), THU);
    expect(s.current).toBe(3);
    expect(s.doneToday).toBe(false);
    expect(s.periodKept).toBe(false);
    // Today is open, so it is neither kept nor missed: 3 kept of 5 days (28 Nov to 2 Dec).
    expect(s.kept).toBe(3);
    expect(s.total).toBe(5);
  });

  it('a missed day ends the streak but keeps the best run', () => {
    const s = habitStats(habit('daily', '2026-11-20'), ticks('2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-12-02', THU), THU);
    expect(s.current).toBe(2);
    expect(s.best).toBe(4);
    expect(s.doneToday).toBe(true);
  });

  it('weekday habits skip the weekend, and a weekend tick counts for Friday', () => {
    // Fri 27 Nov missed but ticked Sat 28 Nov, then Mon to Wed.
    const s = habitStats(habit('weekdays', '2026-11-26'), ticks('2026-11-26', '2026-11-28', '2026-11-30', '2026-12-01', '2026-12-02'), THU);
    expect(s.current).toBe(5);
    expect(periodOf('2026-12-05', 'weekdays')).toBeNull();
  });

  it('weekly and monthly habits count whole periods', () => {
    const weekly = habitStats(habit('weekly', '2026-11-10'), ticks('2026-11-12', '2026-11-18', '2026-11-26', THU), THU);
    expect(weekly.current).toBe(4);
    expect(weekly.periodKept).toBe(true);
    expect(periodOf('2026-12-03', 'monthly')).toBe('2026-12');
    const monthly = habitStats(habit('monthly', '2026-10-01'), ticks('2026-10-15', '2026-11-02'), THU);
    expect(monthly.current).toBe(2);
    expect(monthly.periodKept).toBe(false);
  });

  it('ignores deleted ticks and ticks of other habits', () => {
    const logs = [...ticks('2026-12-02'), { ...ticks(THU)[0], id: 'x', deleted: true }, { ...ticks('2026-12-01')[0], id: 'y', itemId: 'other' }];
    const s = habitStats(habit('daily', '2026-12-01'), logs, THU);
    expect(s.current).toBe(1);
    expect(s.doneToday).toBe(false);
  });

  it('a brand-new habit has no rate yet', () => {
    expect(habitStats(habit('daily', THU), [], THU).rate).toBeNull();
  });

  it('builds the dot strip with days off and days before the habit existed', () => {
    const dots = recentDays(habit('weekdays', '2026-12-01'), ticks('2026-12-02'), THU, 7);
    expect(dots.map((d) => d.day)).toEqual(['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', THU]);
    expect(dots.filter((d) => d.off).map((d) => d.day)).toEqual(['2026-11-28', '2026-11-29']);
    expect(dots.find((d) => d.day === '2026-11-30')!.before).toBe(true);
    expect(dots.find((d) => d.day === '2026-12-02')!.done).toBe(true);
  });

  it('knows when a habit is due', () => {
    const h = habit('daily', '2026-11-01', { planned: '2026-12-05' });
    expect(dueDay(h, THU)).toBe('2026-12-05');
    expect(isDue(h, THU)).toBe(false);
    expect(daysUntil(h, THU)).toBe(2);
    expect(isDue(habit('daily', '2026-11-01'), THU)).toBe(true);
    expect(isDue(habit('daily', '2026-11-01', { repeat: null }), THU)).toBe(false);
    expect(periodWord('weekly', 1)).toBe('week');
    expect(periodWord('weekly', 3)).toBe('weeks');
  });
});

describe('date labels', () => {
  it('names nearby days', () => {
    expect(relativeDate(THU, THU)).toBe('Today');
    expect(relativeDate('2026-12-04', THU)).toBe('Tomorrow');
    expect(relativeDate('2026-12-02', THU)).toBe('Yesterday');
    expect(relativeDate('2026-12-07', THU)).toBe('Mon');
    expect(relativeDate('2026-12-20', THU)).toBe('20 Dec');
    expect(shortDate('2027-01-05', THU)).toBe('5 Jan 2027');
    expect(weekdayShort(THU)).toBe('Thu');
  });

  it('describes ranges', () => {
    expect(dateRange('2026-12-01', '2026-12-10', THU)).toBe('1 Dec to 10 Dec');
    expect(dateRange(THU, THU, THU)).toBe('3 Dec');
    expect(dateRange(null, '2026-12-10', THU)).toBe('Due 10 Dec');
    expect(dateRange('2026-12-10', null, THU)).toBe('From 10 Dec');
    expect(dateRange(null, null, THU)).toBe('');
  });

  it('finds period ends', () => {
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(endOfQuarter('2026-08-15')).toBe('2026-09-30');
    expect(endOfYear(THU)).toBe('2026-12-31');
    expect(startOfNextMonth('2026-12-31')).toBe('2027-01-01');
    expect(thisFriday(THU)).toBe('2026-12-04');
    expect(thisFriday('2026-12-04')).toBe('2026-12-04');
    expect(thisFriday('2026-12-05')).toBe('2026-12-11');
  });
});

describe('database rows', () => {
  it('an item survives the trip to the database and back, chore flag included', () => {
    const chore = habit('daily', THU, { repeat: null, chore: true, ongoing: false, rating: null, ratedAt: null });
    expect(itemFromRow(itemToRow(chore))).toEqual(itemFromRow(itemToRow(itemFromRow(itemToRow(chore)))));
    expect(itemFromRow(itemToRow(chore)).chore).toBe(true);
    expect(itemFromRow({ ...itemToRow(chore), chore: undefined }).chore).toBe(false);
    expect(itemFromRow(itemToRow(chore)).title).toBe('Stretch');
  });

  it('log entries and notes survive the trip', () => {
    const log = ticks(THU)[0];
    expect(logFromRow(logToRow(log))).toMatchObject({ id: log.id, itemId: 'h', kind: 'done' });
    const note: Note = {
      id: 'n',
      title: 'Garden',
      blocks: [newBlock('p', 'Tomatoes')],
      createdAt: `${THU}T08:00:00Z`,
      updatedAt: `${THU}T08:00:00Z`,
      deleted: false,
    };
    expect(noteFromRow(noteToRow(note))).toMatchObject({ id: 'n', title: 'Garden', deleted: false });
    expect(noteFromRow(noteToRow(note)).blocks).toHaveLength(1);
  });
});

describe('hand-made order', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const byId = (x: { id: string }, y: { id: string }) => x.id.localeCompare(y.id);

  it('puts ordered entries first, then the rest by the fallback', () => {
    expect(applyOrder(items, ['c', 'a'], byId).map((i) => i.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(applyOrder(items, [], byId).map((i) => i.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores ids that are no longer in the list (an unpinned item)', () => {
    expect(applyOrder(items, ['x', 'd', 'b'], byId).map((i) => i.id)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('moves an entry up, down and to the ends', () => {
    expect(moveTo(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveTo(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(moveTo(['a', 'b', 'c'], 'a', 9)).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b', 'c'], 'z', 0)).toEqual(['a', 'b', 'c']);
  });
});

describe('the To do badge', () => {
  it('counts a task planned or due today or earlier, by whichever comes first', () => {
    const t = (extra: Partial<Item>) => habit(null as unknown as Repeat, '2026-11-01', { repeat: null, ...extra });
    expect(needsAttention(t({ planned: THU }), THU)).toBe(true);
    expect(needsAttention(t({ end: '2026-12-01' }), THU)).toBe(true);
    expect(needsAttention(t({ planned: '2026-12-10', end: '2026-12-02' }), THU)).toBe(true);
    expect(needsAttention(t({ planned: '2026-12-04' }), THU)).toBe(false);
    expect(needsAttention(t({}), THU)).toBe(false);
  });
});

describe('saved settings from an older version', () => {
  it('drops removed views, settings and levels, and keeps the rest', () => {
    const s = readSettings({
      accent: 'blue',
      menu: ['pyramid', 'today', 'review', 'inbox', 'notes'],
      menuSeen: ['pyramid', 'today', 'habits', 'timeline', 'review', 'stats', 'inbox', 'notes'],
      tabs: ['pyramid', 'inbox', 'today', 'review', 'notes'],
      startView: 'review',
      horizon: 14,
      levelNames: { goal: 'Dream', area: 'Area', objective: 'Key result' },
    });
    expect(s.accent).toBe('blue');
    expect(s.menu).toEqual(['pyramid', 'today', 'notes']);
    expect(s.tabs).toEqual(['pyramid', 'today', 'notes']);
    expect(s.startView).toBe('last');
    expect('horizon' in s).toBe(false);
    expect(s.levelNames).toEqual({ goal: 'Dream', objective: 'Key result', initiative: 'Initiative', task: 'Task' });
  });

  it('adds a view introduced since, next to its neighbour, only once', () => {
    const first = readSettings({ menu: ['pyramid', 'today', 'timeline', 'stats', 'notes'] });
    expect(first.menu).toEqual(['pyramid', 'today', 'habits', 'timeline', 'stats', 'notes']);
    // Hidden by choice later: it stays hidden.
    expect(readSettings({ ...first, menu: ['pyramid', 'notes'] }).menu).toEqual(['pyramid', 'notes']);
  });

  it('falls back to the defaults for anything unreadable', () => {
    expect(readSettings(null).menu).toEqual(readSettings({}).menu);
    expect(readSettings({ menu: [] }).menu.length).toBeGreaterThan(0);
  });
});

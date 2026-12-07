import { describe, expect, it } from 'vitest';
import { MemoryPersistence } from './db';
import { eveningReminder, isDue, localClock, morningReminder, parseClock } from './reminders';
import { Store } from './store';

function device(iso = '2026-12-02T09:00:00Z') {
  return new Store(new MemoryPersistence(), () => new Date(iso));
}
const NOW = '2026-12-02'; // a Wednesday

describe('reminders', () => {
  it('lists the tasks for today in the morning, late ones first, with tomorrow as a heads-up', () => {
    const s = device();
    s.createItem({ title: 'Call the bank', parentId: null, kind: 'task', chore: true, planned: NOW });
    s.createItem({ title: 'Send report', parentId: null, kind: 'task', chore: true, end: '2026-11-30' });
    s.createItem({ title: 'Book dentist', parentId: null, kind: 'task', chore: true, end: '2026-12-03' });
    s.createItem({ title: 'Some day', parentId: null, kind: 'task', chore: true });
    const r = morningReminder(s.ix, NOW)!;
    expect(r.title).toBe('2 tasks for today, 1 late');
    expect(r.body).toBe('Send report, Call the bank\nDue tomorrow: Book dentist');
    expect(r).toMatchObject({ tag: 'morning', view: 'today' });
  });

  it('says only what is due tomorrow when nothing is due today, and nothing when there is nothing', () => {
    const s = device();
    expect(morningReminder(s.ix, NOW)).toBeNull();
    s.createItem({ title: 'Book dentist', parentId: null, kind: 'task', chore: true, end: '2026-12-03' });
    expect(morningReminder(s.ix, NOW)).toMatchObject({ title: '1 task due tomorrow', body: 'Book dentist' });
  });

  it('shortens long lists', () => {
    const s = device();
    for (const t of ['a', 'b', 'c', 'd', 'e']) s.createItem({ title: t, parentId: null, kind: 'task', chore: true, planned: NOW });
    expect(morningReminder(s.ix, NOW)!.body).toBe('a, b, c and 2 more');
  });

  it('nudges in the evening about habits whose chance ends today', () => {
    const s = device();
    const run = s.createItem({ title: 'Run', parentId: null, kind: 'task', repeat: 'daily' });
    s.createItem({ title: 'Read', parentId: null, kind: 'task', repeat: 'daily' });
    s.createItem({ title: 'Weekly review', parentId: null, kind: 'task', repeat: 'weekly' });
    s.createItem({ title: 'Pay bills', parentId: null, kind: 'task', repeat: 'monthly' });
    const logs = () => [...s.logs.values()];
    expect(eveningReminder(s.ix, logs(), NOW)).toMatchObject({ title: '2 habits left today', body: 'Run, Read', view: 'habits' });
    s.toggleDone(run.id);
    expect(eveningReminder(s.ix, logs(), NOW)).toMatchObject({ title: '1 habit left today', body: 'Read' });
    // Sunday ends the week (weeks start on Monday), and 31 December ends the month.
    expect(eveningReminder(s.ix, logs(), '2026-12-06')!.body).toBe('Run, Read, Weekly review');
    expect(eveningReminder(s.ix, logs(), '2026-12-31')!.body).toBe('Run, Read, Pay bills');
  });

  it('skips weekday habits at the weekend, and says nothing once every habit is kept', () => {
    const s = device();
    const h = s.createItem({ title: 'Inbox zero', parentId: null, kind: 'task', repeat: 'weekdays' });
    expect(eveningReminder(s.ix, [], '2026-12-05')).toBeNull();
    s.toggleDone(h.id);
    expect(eveningReminder(s.ix, [...s.logs.values()], NOW)).toBeNull();
  });

  it('reads the clock in the device time zone', () => {
    const at = new Date('2026-12-02T23:30:00Z');
    expect(localClock(at, 'Europe/Copenhagen')).toEqual({ day: '2026-12-03', minutes: 30 });
    expect(localClock(at, 'America/Los_Angeles')).toEqual({ day: '2026-12-02', minutes: 15 * 60 + 30 });
  });

  it('is due once a day, from its time until three hours later', () => {
    const clock = (h: number, m = 0) => ({ day: NOW, minutes: h * 60 + m });
    expect(isDue(clock(7, 29), '07:30', null)).toBe(false);
    expect(isDue(clock(7, 30), '07:30', null)).toBe(true);
    expect(isDue(clock(10, 30), '07:30', '2026-12-01')).toBe(true);
    expect(isDue(clock(10, 31), '07:30', null)).toBe(false);
    expect(isDue(clock(8), '07:30', NOW)).toBe(false);
    expect(isDue(clock(8), null, null)).toBe(false);
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('7:05')).toBe(425);
  });
});

import { addDays, dayOf, diffDays, fromDay, startOfNextMonth, weekStart } from './dates';
import type { Day, Item, LogEntry, Repeat } from './types';

/**
 * Habit tracking for repeating tasks. A habit is kept in a period (a day, a weekday, a week or
 * a month, after its repeat rule) when it was ticked off at least once in it.
 */

export const FREQ_LABEL: Record<Repeat, string> = {
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const PERIOD_WORD: Record<Repeat, [string, string]> = {
  daily: ['day', 'days'],
  weekdays: ['weekday', 'weekdays'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
};

export function periodWord(repeat: Repeat, n: number): string {
  return PERIOD_WORD[repeat][n === 1 ? 0 : 1];
}

const isWeekend = (day: Day) => [0, 6].includes(fromDay(day).getDay());

/** The period a day falls in, as a sortable key. Weekends have no period for a weekday habit. */
export function periodOf(day: Day, repeat: Repeat): string | null {
  if (repeat === 'weekly') return weekStart(day);
  if (repeat === 'monthly') return day.slice(0, 7);
  if (repeat === 'weekdays' && isWeekend(day)) return null;
  return day;
}

/** Every period from `from` to `to`, oldest first. */
export function periodsBetween(from: Day, to: Day, repeat: Repeat): string[] {
  const out: string[] = [];
  for (let d = from, i = 0; d <= to && i < 4000; d = addDays(d, 1), i++) {
    const p = periodOf(d, repeat);
    if (p && out[out.length - 1] !== p) out.push(p);
  }
  return out;
}

/** The days a habit was ticked off. */
export function doneDays(logs: Iterable<LogEntry>, itemId: string): Set<Day> {
  const out = new Set<Day>();
  for (const l of logs) if (!l.deleted && l.kind === 'done' && l.itemId === itemId) out.add(dayOf(l.at));
  return out;
}

export interface HabitStats {
  repeat: Repeat;
  /** Periods in a row kept, ending with the current one (or the one before, while today is still open). */
  current: number;
  best: number;
  /** Share of periods kept in the window, 0 to 1, or null before the habit had any period in it. */
  rate: number | null;
  kept: number;
  total: number;
  /** Ticked off today. */
  doneToday: boolean;
  /** The current period is already kept (today for a daily habit, this week for a weekly one). */
  periodKept: boolean;
}

/**
 * Streaks and the share of periods kept over the last `windowDays` days. Periods before the
 * habit was created do not count against it.
 */
export function habitStats(item: Item, logs: Iterable<LogEntry>, now: Day, windowDays = 30): HabitStats {
  const repeat = item.repeat ?? 'daily';
  const days = doneDays(logs, item.id);
  const kept = new Set<string>();
  for (const d of days) {
    const p = periodOf(d, repeat);
    if (p) kept.add(p);
  }
  // A weekday habit ticked at the weekend counts for the Friday before.
  if (repeat === 'weekdays') {
    for (const d of days) {
      if (!isWeekend(d)) continue;
      let f = d;
      while (isWeekend(f)) f = addDays(f, -1);
      kept.add(f);
    }
  }

  const created = dayOf(item.createdAt);
  const first = [created, ...days].sort()[0];
  const all = periodsBetween(first, now, repeat);
  const nowPeriod = periodOf(now, repeat);
  const periodKept = nowPeriod ? kept.has(nowPeriod) : all.length > 0 && kept.has(all[all.length - 1]);

  // The open period does not break a streak until it is over.
  let i = all.length - 1;
  if (i >= 0 && all[i] === nowPeriod && !kept.has(all[i])) i--;
  let current = 0;
  while (i >= 0 && kept.has(all[i])) {
    current++;
    i--;
  }

  let best = 0;
  let run = 0;
  for (const p of all) {
    run = kept.has(p) ? run + 1 : 0;
    best = Math.max(best, run);
  }

  const windowFrom = addDays(now, -(windowDays - 1));
  const start = created > windowFrom ? created : windowFrom;
  let window = periodsBetween(start, now, repeat);
  // An open period that is not kept yet is not a miss.
  if (window.length && window[window.length - 1] === nowPeriod && !kept.has(nowPeriod!)) window = window.slice(0, -1);
  const keptInWindow = window.filter((p) => kept.has(p)).length;

  return {
    repeat,
    current,
    best,
    rate: window.length ? keptInWindow / window.length : null,
    kept: keptInWindow,
    total: window.length,
    doneToday: days.has(now),
    periodKept,
  };
}

/** The last `n` days for the dot strip: was it done, and was it expected that day. */
export function recentDays(item: Item, logs: Iterable<LogEntry>, now: Day, n = 14): { day: Day; done: boolean; off: boolean; before: boolean }[] {
  const days = doneDays(logs, item.id);
  const created = dayOf(item.createdAt);
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(now, -(n - 1 - i));
    return {
      day,
      done: days.has(day),
      off: item.repeat === 'weekdays' && isWeekend(day),
      before: day < created && !days.has(day),
    };
  });
}

/**
 * The day a habit is next expected, from its repeat rule alone (habits have no dates of their
 * own): a daily habit every day, a weekday habit on weekdays, and a weekly or monthly habit every
 * day of its week or month until it is kept, then from the start of the next one.
 */
export function dueDay(item: Item, now: Day, periodKept = false): Day {
  switch (item.repeat) {
    case 'weekdays': {
      let d = now;
      while (isWeekend(d)) d = addDays(d, 1);
      return d;
    }
    case 'weekly':
      return periodKept ? addDays(weekStart(now), 7) : now;
    case 'monthly':
      return periodKept ? startOfNextMonth(now) : now;
    default:
      return now;
  }
}

/** Whether a habit belongs to today: its chance to be kept is open today. */
export function isDue(item: Item, now: Day, periodKept = false): boolean {
  return !!item.repeat && dueDay(item, now, periodKept) === now;
}

/** Days until the habit is due again, for "in 3 days". */
export function daysUntil(item: Item, now: Day, periodKept = false): number {
  return Math.max(0, diffDays(now, dueDay(item, now, periodKept)));
}

export interface HabitDay {
  day: Day;
  done: boolean;
  /** A weekend for a weekday habit: nothing is expected. */
  off: boolean;
  /** Before the habit existed. */
  before: boolean;
  /** After today. */
  future: boolean;
  /** Falls in a kept week or month of a weekly or monthly habit, without a tick of its own. */
  covered: boolean;
}

/** Every day from `from` to `to` for one habit, with what happened on it. */
export function habitDays(item: Item, logs: Iterable<LogEntry>, from: Day, to: Day, now: Day): HabitDay[] {
  const days = doneDays(logs, item.id);
  const repeat = item.repeat ?? 'daily';
  const created = dayOf(item.createdAt);
  const keptPeriods = new Set<string>();
  if (repeat === 'weekly' || repeat === 'monthly') for (const d of days) keptPeriods.add(periodOf(d, repeat)!);
  const out: HabitDay[] = [];
  for (let d = from, i = 0; d <= to && i < 1000; d = addDays(d, 1), i++) {
    const done = days.has(d);
    out.push({
      day: d,
      done,
      off: repeat === 'weekdays' && isWeekend(d),
      before: d < created && !done,
      future: d > now,
      covered: !done && keptPeriods.has(periodOf(d, repeat) ?? ''),
    });
  }
  return out;
}

/** Whether a habit is expected on a given day: daily habits every day, weekday habits Monday to Friday. */
export function expectedOn(item: Item, day: Day): boolean {
  if (day < dayOf(item.createdAt)) return false;
  if (item.repeat === 'daily') return true;
  if (item.repeat === 'weekdays') return !isWeekend(day);
  return false;
}

/**
 * For each day, how many of the daily and weekday habits were expected and how many were kept.
 * A habit ticked on a day it was not expected (a weekday habit at the weekend) still counts for
 * that day, as one more kept. Weekly and monthly habits have no single day, so they are left out.
 */
export function dayScores(items: Item[], logs: Iterable<LogEntry>, days: Day[]): Map<Day, { due: number; kept: number }> {
  const list = [...logs];
  const done = new Map(items.map((h) => [h.id, doneDays(list, h.id)]));
  const out = new Map<Day, { due: number; kept: number }>();
  for (const day of days) {
    let due = 0;
    let kept = 0;
    for (const h of items) {
      if (h.repeat !== 'daily' && h.repeat !== 'weekdays') continue;
      const ticked = done.get(h.id)!.has(day);
      if (!ticked && !expectedOn(h, day)) continue;
      due++;
      if (ticked) kept++;
    }
    out.set(day, { due, kept });
  }
  return out;
}

import { addDays, weekStart } from './dates';
import { habitStats, periodOf } from './habits';
import { habitItems, needsAttention, todoTasks, type Index } from './tree';
import type { Day, Item, LogEntry } from './types';

/**
 * What the reminders say. The same rules run in the app (for the preview in Settings) and in the
 * scheduled sender (scripts/reminders/send.ts), so a reminder always matches what the app shows.
 */

export interface Reminder {
  title: string;
  body: string;
  /** Replaces an earlier reminder of the same kind instead of piling up. */
  tag: 'morning' | 'evening';
  /** The view the reminder opens. */
  view: 'today' | 'habits';
}

/** A time of day as "HH:MM", 24 hours. */
export type ClockTime = string;

export const DEFAULT_MORNING: ClockTime = '07:30';
export const DEFAULT_EVENING: ClockTime = '20:00';
/** A reminder that could not go out on time (the sender was late) is dropped after this long. */
export const LATE_LIMIT_MIN = 180;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A few names, and how many more there are. */
function names(items: Item[], max = 3): string {
  const shown = items.slice(0, max).map((i) => i.title.trim() || 'Untitled');
  const more = items.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}

/**
 * The morning reminder: the tasks planned or due by today, with the late ones called out, and
 * what is due tomorrow as a heads-up. Nothing to say means no reminder.
 */
export function morningReminder(ix: Index, now: Day): Reminder | null {
  const open = todoTasks(ix);
  const due = open
    .filter((t) => needsAttention(t, now))
    .sort((a, b) => Number(!!b.end && b.end < now) - Number(!!a.end && a.end < now) || a.sort - b.sort);
  const late = due.filter((t) => t.end && t.end < now);
  const tomorrow = addDays(now, 1);
  const soon = open.filter((t) => !needsAttention(t, now) && t.end === tomorrow);
  if (!due.length && !soon.length) return null;

  const lines: string[] = [];
  if (due.length) lines.push(names(due));
  if (soon.length) lines.push(`Due tomorrow: ${names(soon, 2)}`);
  const title = due.length
    ? `${plural(due.length, 'task')} for today${late.length ? `, ${late.length} late` : ''}`
    : `${plural(soon.length, 'task')} due tomorrow`;
  return { title, body: due.length ? lines.join('\n') : names(soon), tag: 'morning', view: 'today' };
}

/** The last day of the period a day falls in, for a habit's repeat rule. */
function periodEnds(day: Day, repeat: NonNullable<Item['repeat']>): boolean {
  if (repeat === 'weekly') return addDays(weekStart(day), 6) === day;
  if (repeat === 'monthly') return addDays(day, 1).slice(0, 7) !== day.slice(0, 7);
  return true;
}

/**
 * The evening reminder: habits not kept yet whose chance ends today. A daily habit counts every
 * day, a weekday habit on weekdays, a weekly habit on the last day of the week, a monthly one on
 * the last day of the month.
 */
export function eveningReminder(ix: Index, logs: Iterable<LogEntry>, now: Day): Reminder | null {
  const list = [...logs];
  const open = habitItems(ix).filter((h) => {
    const repeat = h.repeat ?? 'daily';
    if (!periodOf(now, repeat) || !periodEnds(now, repeat)) return false;
    return !habitStats(h, list, now).periodKept;
  });
  if (!open.length) return null;
  return {
    title: open.length === 1 ? '1 habit left today' : `${open.length} habits left today`,
    body: names(open, 4),
    tag: 'evening',
    view: 'habits',
  };
}

/** The day and the minutes past midnight in a time zone. */
export function localClock(at: Date, timeZone: string): { day: Day; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export function parseClock(t: ClockTime | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/**
 * Whether a reminder set for `at` should go out now: its time has come today, it has not gone
 * out today, and it is not so late that it would only be noise.
 */
export function isDue(clock: { day: Day; minutes: number }, at: ClockTime | null, lastSent: Day | null): boolean {
  const t = parseClock(at);
  if (t === null || lastSent === clock.day) return false;
  return clock.minutes >= t && clock.minutes - t <= LATE_LIMIT_MIN;
}

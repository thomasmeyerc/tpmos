import type { Day, Repeat } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toDay(d: Date): Day {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight for a day string. */
export function fromDay(day: Day): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function today(): Day {
  return toDay(new Date());
}

export function addDays(day: Day, n: number): Day {
  const d = fromDay(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
}

export function addMonths(day: Day, n: number): Day {
  const d = fromDay(day);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d.getDate(), last));
  return toDay(target);
}

/** Whole days from a to b (positive when b is later). */
export function diffDays(a: Day, b: Day): number {
  const ms = Date.UTC(...ymd(b)) - Date.UTC(...ymd(a));
  return Math.round(ms / 86400000);
}

function ymd(day: Day): [number, number, number] {
  const [y, m, d] = day.split('-').map(Number);
  return [y, m - 1, d];
}

let weekStartsOn = 1;
let clock: '24h' | '12h' = '24h';

/** 1 = weeks start on Monday, 0 = on Sunday. */
export function setWeekStartsOn(day: 0 | 1) {
  weekStartsOn = day;
}

export function getWeekStartsOn() {
  return weekStartsOn;
}

export function setClock(c: '24h' | '12h') {
  clock = c;
}

/** First day (Monday or Sunday, as set) of the week containing the day. */
export function weekStart(day: Day): Day {
  const d = fromDay(day);
  const offset = (d.getDay() - weekStartsOn + 7) % 7;
  return addDays(day, -offset);
}

/** "14:05", or "2:05 pm" on a 12-hour clock. */
export function formatTime(d: Date): string {
  const m = String(d.getMinutes()).padStart(2, '0');
  if (clock === '24h') return `${String(d.getHours()).padStart(2, '0')}:${m}`;
  const h = d.getHours() % 12 || 12;
  return `${h}:${m} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

/** The start of an hour: "09:00", or "9 am". */
export function formatHour(h: number): string {
  if (clock === '24h') return `${String(h % 24).padStart(2, '0')}:00`;
  const hh = h % 24;
  return `${hh % 12 || 12} ${hh < 12 ? 'am' : 'pm'}`;
}

export function isoWeek(day: Day): number {
  const d = fromDay(day);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - yearStart) / 86400000 + 1) / 7);
}

/** The local day an ISO timestamp falls on. */
export function dayOf(iso: string): Day {
  return toDay(new Date(iso));
}

/** The next occurrence of a repeating task that falls after `after`. */
export function nextOccurrence(base: Day, repeat: Repeat, after: Day): Day {
  let next = base;
  for (let i = 0; i < 5000 && next <= after; i++) {
    if (repeat === 'daily') next = addDays(next, 1);
    else if (repeat === 'weekly') next = addDays(next, 7);
    else if (repeat === 'monthly') next = addMonths(base, i + 1);
    else {
      do next = addDays(next, 1);
      while ([0, 6].includes(fromDay(next).getDay()));
    }
  }
  return next;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "3 Dec", with the year only when it differs from the current one. */
export function shortDate(day: Day, ref: Day = today()): string {
  const d = fromDay(day);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return day.slice(0, 4) === ref.slice(0, 4) ? base : `${base} ${d.getFullYear()}`;
}

/** "Today", "Tomorrow", "Yesterday", a weekday within the coming week, else a short date. */
export function relativeDate(day: Day, ref: Day = today()): string {
  const n = diffDays(ref, day);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return WEEKDAYS[fromDay(day).getDay()];
  return shortDate(day, ref);
}

export function longDate(day: Day): { weekday: string; rest: string } {
  const d = fromDay(day);
  return { weekday: WEEKDAYS_LONG[d.getDay()], rest: `${d.getDate()} ${MONTHS_LONG[d.getMonth()]}` };
}

export function monthLabel(d: Date): string {
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function weekdayShort(day: Day): string {
  return WEEKDAYS[fromDay(day).getDay()];
}

export function dateRange(start: Day | null, end: Day | null, ref: Day = today()): string {
  if (start && end) return start === end ? shortDate(start, ref) : `${shortDate(start, ref)} to ${shortDate(end, ref)}`;
  if (end) return `Due ${shortDate(end, ref)}`;
  if (start) return `From ${shortDate(start, ref)}`;
  return '';
}

export function endOfMonth(day: Day): Day {
  const d = fromDay(day);
  return toDay(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function endOfQuarter(day: Day): Day {
  const d = fromDay(day);
  const q = Math.floor(d.getMonth() / 3);
  return toDay(new Date(d.getFullYear(), q * 3 + 3, 0));
}

export function endOfYear(day: Day): Day {
  return `${day.slice(0, 4)}-12-31`;
}

export function startOfNextMonth(day: Day): Day {
  const d = fromDay(day);
  return toDay(new Date(d.getFullYear(), d.getMonth() + 1, 1));
}

/** The coming Friday (today when it is Friday). */
export function thisFriday(day: Day): Day {
  const d = fromDay(day);
  return addDays(day, (5 - d.getDay() + 7) % 7);
}

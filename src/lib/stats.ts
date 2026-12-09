import { addDays, addMonths, dayOf, diffDays, fromDay, shortDate, toDay, weekdayShort } from './dates';
import { habitItems, childrenOf, isChore, isHabit, isOpen, isUnder, parentOf, pathOf, progress, roots, type Index, type Progress } from './tree';
import { habitStats, type HabitStats } from './habits';
import { currentValue, isMet, measureProgress, measuresOf } from './measures';
import { RANK, type Day, type Item, type LogEntry, type Measure, type Status } from './types';

export type Range = 'week' | 'month' | 'quarter' | 'year';

export const RANGE_LABEL: Record<Range, string> = {
  week: '7 days',
  month: '30 days',
  quarter: '13 weeks',
  year: '12 months',
};

export interface Bin {
  /** Short text for the axis. */
  label: string;
  /** Full text for the tooltip and the table. */
  name: string;
  from: Day;
  to: Day;
  value: number;
}

export interface BranchStat {
  item: Item;
  /** Tasks finished under this branch in the period. */
  done: number;
  progress: Progress;
}

export interface Stats {
  from: Day;
  to: Day;
  /** Tasks finished in the period, and in the equally long period before it. */
  done: number;
  donePrev: number;
  /** Tasks created in the period. */
  added: number;
  /** Of the finished tasks that had a due date, how many met it. */
  onTime: { met: number; total: number };
  /** Days in a row with at least one finished task, counted over all time. */
  streak: { current: number; best: number };
  /** Typical number of days from creating a task to finishing it. */
  medianDays: number | null;
  series: Bin[];
  /** Monday first. */
  byWeekday: number[];
  byHour: number[];
  branches: BranchStat[];
  /** What the branches hang under, for the heading. */
  branchParent: Item | null;
  status: Record<Status, number>;
  oldest: { item: Item; days: number }[];
  /** Of the tasks done in the period: for the pyramid, chores, and not filed anywhere. */
  mix: { goals: number; chores: number; unfiled: number; habits: number };
  /** Open chores, and the longest one has been waiting in days. */
  chores: { open: number; oldestDays: number | null };
  /** Repeating habits over the period, and the share of habit periods kept across all of them. */
  habits: { item: Item; s: HabitStats }[];
  habitKept: { kept: number; total: number };
}

interface Completion {
  at: string;
  item: Item;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Every time a task was finished: once for an ordinary task, and once per logged completion
 * for a repeating one. Reopening a task removes its completion, which is the honest count.
 */
function completions(ix: Index, logs: Iterable<LogEntry>): Completion[] {
  const out: Completion[] = [];
  for (const it of ix.byId.values()) {
    if (it.kind === 'task' && it.status === 'done' && it.completedAt && !isHabit(it)) {
      out.push({ at: it.completedAt, item: it });
    }
  }
  for (const l of logs) {
    if (l.deleted || l.kind !== 'done') continue;
    const it = ix.byId.get(l.itemId);
    // Habit ticks are counted with the habits, not as tasks done.
    if (it && !isHabit(it)) out.push({ at: l.at, item: it });
  }
  return out;
}

/** Every tick of a habit, for the habit share of the effort. */
function habitTicks(ix: Index, logs: Iterable<LogEntry>): string[] {
  const out: string[] = [];
  for (const l of logs) {
    if (l.deleted || l.kind !== 'done') continue;
    const it = ix.byId.get(l.itemId);
    if (it && isHabit(it)) out.push(l.at);
  }
  return out;
}

function bins(range: Range, now: Day): Bin[] {
  if (range === 'year') {
    const first = toDay(new Date(fromDay(now).getFullYear(), fromDay(now).getMonth() - 11, 1));
    return Array.from({ length: 12 }, (_, i) => {
      const from = addMonths(first, i);
      const to = addDays(addMonths(first, i + 1), -1);
      const d = fromDay(from);
      return { label: MONTHS[d.getMonth()], name: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, from, to, value: 0 };
    });
  }
  if (range === 'quarter') {
    return Array.from({ length: 13 }, (_, i) => {
      const from = addDays(now, -(12 - i) * 7 - 6);
      const to = addDays(from, 6);
      return { label: shortDate(from, now), name: `${shortDate(from, now)} to ${shortDate(to, now)}`, from, to, value: 0 };
    });
  }
  const n = range === 'week' ? 7 : 30;
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(now, -(n - 1 - i));
    const name = `${weekdayShort(day)} ${shortDate(day, now)}`;
    return { label: range === 'week' ? weekdayShort(day) : shortDate(day, now), name, from: day, to: day, value: 0 };
  });
}

function streaks(days: Set<Day>, now: Day): { current: number; best: number } {
  let best = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue; // only count from the first day of a run
    let len = 1;
    while (days.has(addDays(d, len))) len++;
    best = Math.max(best, len);
  }
  // Today not being done yet does not break a streak that ran through yesterday.
  let cursor = days.has(now) ? now : addDays(now, -1);
  let current = 0;
  while (days.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, best };
}

export function computeStats(
  ix: Index,
  logs: Iterable<LogEntry>,
  range: Range,
  now: Day,
): Stats {
  const series = bins(range, now);
  const from = series[0].from;
  const length = diffDays(from, now) + 1;
  const prevFrom = addDays(from, -length);

  // The logs may arrive as a one-pass iterator, and they are read more than once below.
  const logList = [...logs];
  const all = completions(ix, logList);
  const inPeriod: Completion[] = [];
  const doneDays = new Set<Day>();
  let donePrev = 0;
  const byWeekday = Array<number>(7).fill(0);
  const byHour = Array<number>(24).fill(0);

  for (const c of all) {
    const day = dayOf(c.at);
    doneDays.add(day);
    if (day >= prevFrom && day < from) donePrev++;
    if (day < from || day > now) continue;
    inPeriod.push(c);
    const bin = series.find((b) => day >= b.from && day <= b.to);
    if (bin) bin.value++;
    const when = new Date(c.at);
    byWeekday[(when.getDay() + 6) % 7]++;
    byHour[when.getHours()]++;
  }

  let added = 0;
  const status: Record<Status, number> = { todo: 0, active: 0, blocked: 0, done: 0, dropped: 0 };
  const open: Item[] = [];
  for (const it of ix.byId.values()) {
    // The status chart is about the pyramid: chores, habits and unfiled items stay out of it.
    if (!it.ongoing && !isChore(it) && !isHabit(it) && (it.kind === 'goal' || parentOf(ix, it) !== null)) status[it.status]++;
    if (it.kind !== 'task' || isHabit(it)) continue;
    const created = dayOf(it.createdAt);
    if (created >= from && created <= now) added++;
    if (isOpen(it) && !it.repeat && !it.ongoing) open.push(it);
  }

  const onTime = { met: 0, total: 0 };
  const spans: number[] = [];
  for (const c of inPeriod) {
    // A repeating task's dates have already moved on, so it says nothing about being on time.
    if (c.item.repeat || c.item.completedAt !== c.at) continue;
    spans.push(Math.max(0, diffDays(dayOf(c.item.createdAt), dayOf(c.at))));
    if (c.item.end) {
      onTime.total++;
      if (dayOf(c.at) <= c.item.end) onTime.met++;
    }
  }
  spans.sort((a, b) => a - b);
  const medianDays = spans.length
    ? spans.length % 2
      ? spans[(spans.length - 1) / 2]
      : Math.round((spans[spans.length / 2 - 1] + spans[spans.length / 2]) / 2)
    : null;

  // Compare the branches one level below the single top goal.
  const tops = roots(ix);
  const branchParent = tops.length === 1 ? tops[0] : null;
  const branchItems = (branchParent ? childrenOf(ix, branchParent.id) : tops).filter(
    (b) => b.kind !== 'task' && b.status !== 'dropped',
  );
  const branches = branchItems
    .map((item) => ({
      item,
      done: inPeriod.filter((c) => isUnder(ix, c.item, item.id)).length,
      progress: progress(ix, item.id),
    }))
    .sort((a, b) => b.done - a.done || b.progress.done - a.progress.done);

  const mix = { goals: 0, chores: 0, unfiled: 0, habits: 0 };
  for (const c of inPeriod) {
    if (isChore(c.item)) mix.chores++;
    else if (parentOf(ix, c.item) === null) mix.unfiled++;
    else mix.goals++;
  }
  mix.habits = habitTicks(ix, logList).filter((at) => {
    const d = dayOf(at);
    return d >= from && d <= now;
  }).length;

  const openChores = [...ix.byId.values()].filter((it) => isChore(it) && isOpen(it) && !it.repeat);
  const chores = {
    open: openChores.length,
    oldestDays: openChores.length ? Math.max(...openChores.map((c) => diffDays(dayOf(c.createdAt), now))) : null,
  };

  const habits = habitItems(ix)
    .map((item) => ({ item, s: habitStats(item, logList, now, length) }))
    .sort((a, b) => (b.s.rate ?? -1) - (a.s.rate ?? -1) || b.s.current - a.s.current);
  const habitKept = habits.reduce((t, h) => ({ kept: t.kept + h.s.kept, total: t.total + h.s.total }), { kept: 0, total: 0 });

  const oldest = open
    .map((item) => ({ item, days: diffDays(dayOf(item.createdAt), now) }))
    .sort((a, b) => b.days - a.days)
    .slice(0, 5);

  return {
    from,
    to: now,
    done: inPeriod.length,
    donePrev,
    added,
    onTime,
    streak: streaks(doneDays, now),
    medianDays,
    series,
    byWeekday,
    byHour,
    branches,
    branchParent,
    status,
    oldest,
    mix,
    chores,
    habits,
    habitKept,
  };
}

export interface MeasureStat {
  item: Item;
  measure: Measure;
  value: number | null;
  /** 0 to 1: the way from baseline to target, or 1 for a limit kept. */
  progress: number;
  /** Reached or kept; null for a limit without a value yet. */
  met: boolean | null;
  /** When the last value was recorded, or null. */
  at: string | null;
}

/**
 * Every measure in the pyramid that still matters: on items that are not finished, dropped or
 * under something dropped. Furthest behind first, so a review starts where help is needed.
 */
export function measureReview(ix: Index): MeasureStat[] {
  const out: MeasureStat[] = [];
  for (const item of ix.byId.values()) {
    if (!isOpen(item) && !item.ongoing) continue;
    if (pathOf(ix, item.id).some((p) => p.status === 'dropped')) continue;
    for (const measure of measuresOf(item)) {
      const reading = ix.latest.get(measure.id);
      const value = currentValue(measure, ix.latest);
      out.push({
        item,
        measure,
        value,
        progress: measureProgress(measure, value),
        met: isMet(measure, reading || measure.type === 'target' ? value : null),
        at: reading?.at ?? null,
      });
    }
  }
  return out.sort(
    (a, b) => a.progress - b.progress || RANK[a.item.kind] - RANK[b.item.kind] || a.item.sort - b.item.sort || a.measure.name.localeCompare(b.measure.name),
  );
}

/** A round number at or above `v` that splits evenly in two, for the top of a chart's axis. */
export function niceMax(v: number): number {
  if (v <= 2) return 2;
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 4, 6, 8, 10]) if (v <= m * pow) return m * pow;
  return 10 * pow;
}

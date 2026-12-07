import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { addDays, dayOf, diffDays, fromDay, shortDate, weekdayShort } from '../lib/dates';
import { dayScores, doneDays, habitDays, periodWord, recentDays, type HabitStats } from '../lib/habits';
import type { Day, Item, LogEntry } from '../lib/types';
import { store } from '../state';
import { Icon } from './bits';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The first day of the week `day` is in. */
export function weekOf(day: Day, startsOn: 0 | 1): Day {
  const dow = fromDay(day).getDay();
  return addDays(day, -((dow - startsOn + 7) % 7));
}

/** A progress ring. `value` runs from 0 to 1. */
export function Ring({
  value,
  size = 40,
  stroke = 4,
  tone = 'done',
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: 'done' | 'now';
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <span className={`ring ring-${tone}${v >= 1 ? ' is-full' : ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        {v > 0 && (
          <circle
            className="ring-fill"
            cx={size / 2}
            cy={size / 2}
            r={r}
            strokeWidth={stroke}
            strokeDasharray={c}
            strokeDashoffset={c * (1 - v)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      {children !== undefined && <span className="ring-in">{children}</span>}
    </span>
  );
}

/**
 * The last seven days of one habit, today last. Each day is a button: tap a past day to record
 * that it was done (or take it back), so a forgotten tick is easy to make up for.
 */
export function DayBubbles({ item, logs, now }: { item: Item; logs: Iterable<LogEntry>; now: Day }) {
  const days = habitDays(item, logs, addDays(now, -6), now, now);
  return (
    <span className="hdays" role="group" aria-label={`Last 7 days of ${item.title}`}>
      {days.map((d) => {
        const state = d.done ? 'done' : d.covered ? 'kept that period' : d.off ? 'not a habit day' : 'not done';
        return (
          <button
            type="button"
            key={d.day}
            className={`hday${d.done ? ' is-done' : ''}${d.covered ? ' is-covered' : ''}${d.off ? ' is-off' : ''}${d.before ? ' is-before' : ''}${d.day === now ? ' is-today' : ''}`}
            aria-pressed={d.done}
            aria-label={`${weekdayShort(d.day)} ${shortDate(d.day, now)}: ${state}`}
            title={`${weekdayShort(d.day)} ${shortDate(d.day, now)}: ${state}`}
            onClick={(e) => {
              e.stopPropagation();
              store.setHabitDay(item.id, d.day, !d.done);
            }}
          >
            <span className="hday-name" aria-hidden="true">
              {weekdayShort(d.day).slice(0, 1)}
            </span>
            <span className="hday-dot" aria-hidden="true">
              {d.done ? <Icon name="check" size={13} /> : fromDay(d.day).getDate()}
            </span>
          </button>
        );
      })}
    </span>
  );
}

/** The last seven days as a row of rings, today last: how many of each day's habits were kept. */
export function WeekStrip({ habits, logs, now }: { habits: Item[]; logs: Iterable<LogEntry>; now: Day }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(now, i - 6));
  const scores = dayScores(habits, logs, days);
  return (
    <ol className="hweek" aria-label="Last 7 days">
      {days.map((d) => {
        const s = scores.get(d)!;
        const future = d > now;
        const label = future ? 'still to come' : s.due ? `${s.kept} of ${s.due} kept` : 'nothing due';
        return (
          <li
            key={d}
            className={`hweek-day${d === now ? ' is-today' : ''}${future ? ' is-future' : ''}`}
            aria-label={`${weekdayShort(d)} ${shortDate(d, now)}: ${label}`}
          >
            <span className="hweek-name">{weekdayShort(d)}</span>
            <Ring value={future || !s.due ? 0 : s.kept / s.due} size={36} stroke={3.5}>
              {fromDay(d).getDate()}
            </Ring>
          </li>
        );
      })}
    </ol>
  );
}

interface Cell {
  day: Day;
  /** 0 = missed, 1 to 4 = how well it went, null = nothing expected. */
  level: number | null;
  future: boolean;
  label: string;
}

/** A calendar grid, one column per week, as habit apps and code hosts draw a year of activity. */
function Grid({ cells, startsOn, now, label }: { cells: Cell[]; startsOn: 0 | 1; now: Day; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The latest weeks are the interesting ones: start scrolled to the right on a narrow screen.
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, []);
  const weeks: Cell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const names = Array.from({ length: 7 }, (_, i) => weekdayShort(addDays(cells[0].day, i)));
  return (
    <div className="hgrid-box" ref={box} data-scroll-x>
      <div className="hgrid" role="img" aria-label={label} style={{ '--weeks': weeks.length } as CSSProperties}>
        <span className="hgrid-corner" />
        {weeks.map((w, i) => {
          const firstOfMonth = w.find((c) => c.day.endsWith('-01'));
          // The first column names its month only when the next one does not start a new month, so labels never collide.
          const nextStartsMonth = weeks[1]?.some((c) => c.day.endsWith('-01'));
          const show = i === 0 ? (nextStartsMonth ? undefined : w[0].day) : firstOfMonth?.day;
          return (
            <span key={`m${i}`} className="hgrid-month" style={{ gridColumn: i + 2 }}>
              {show ? MONTHS[fromDay(show).getMonth()] : ''}
            </span>
          );
        })}
        {names.map((n, r) => (
          <span key={`n${r}`} className="hgrid-wd" style={{ gridRow: r + 2 }}>
            {r % 2 === (startsOn === 1 ? 0 : 1) ? n.slice(0, 1) : ''}
          </span>
        ))}
        {weeks.map((w, col) =>
          w.map((c, row) => (
            <i
              key={c.day}
              className={`hcell${c.level === null ? ' is-none' : ` l${c.level}`}${c.future ? ' is-future' : ''}${c.day === now ? ' is-today' : ''}`}
              style={{ gridColumn: col + 2, gridRow: row + 2 }}
              title={`${weekdayShort(c.day)} ${shortDate(c.day, now)}: ${c.label}`}
            />
          )),
        )}
      </div>
    </div>
  );
}

/** Enough weeks to reach back to when the habits began, at least `min` and at most `max`. */
function weeksSince(habits: Item[], logs: LogEntry[], now: Day, startsOn: 0 | 1, min: number, max: number): number {
  let first = now;
  for (const h of habits) {
    const made = dayOf(h.createdAt);
    if (made < first) first = made;
    for (const d of doneDays(logs, h.id)) if (d < first) first = d;
  }
  const need = Math.floor(diffDays(weekOf(first, startsOn), weekOf(now, startsOn)) / 7) + 1;
  return Math.max(min, Math.min(max, need));
}

/** One habit, from the week it began (at least 12 weeks, at most `maxWeeks`). */
export function HabitGrid({
  item,
  logs: all,
  now,
  startsOn,
  maxWeeks = 26,
}: {
  item: Item;
  logs: Iterable<LogEntry>;
  now: Day;
  startsOn: 0 | 1;
  maxWeeks?: number;
}) {
  const logs = [...all];
  const weeks = weeksSince([item], logs, now, startsOn, 12, maxWeeks);
  const from = addDays(weekOf(now, startsOn), -7 * (weeks - 1));
  const days = habitDays(item, logs, from, addDays(from, weeks * 7 - 1), now);
  const done = days.filter((d) => d.done).length;
  const cells: Cell[] = days.map((d) => ({
    day: d.day,
    future: d.future,
    level: d.future || d.before || d.off ? (d.done ? 4 : null) : d.done ? 4 : d.covered ? 2 : 0,
    label: d.future
      ? 'still to come'
      : d.done
        ? 'done'
        : d.covered
          ? 'kept that period'
          : d.off
            ? 'not a habit day'
            : d.before
              ? 'before the habit started'
              : 'not done',
  }));
  return <Grid cells={cells} startsOn={startsOn} now={now} label={`Last ${weeks} weeks: done on ${done} days`} />;
}

/** All daily and weekday habits together: the darker a day, the more of them were kept. */
export function HabitsGrid({
  habits,
  logs: all,
  now,
  startsOn,
  maxWeeks = 26,
}: {
  habits: Item[];
  logs: Iterable<LogEntry>;
  now: Day;
  startsOn: 0 | 1;
  maxWeeks?: number;
}) {
  const logs = [...all];
  const weeks = weeksSince(habits, logs, now, startsOn, 12, maxWeeks);
  const from = addDays(weekOf(now, startsOn), -7 * (weeks - 1));
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(from, i));
  const scores = dayScores(habits, logs, days);
  let full = 0;
  const cells: Cell[] = days.map((d) => {
    const s = scores.get(d)!;
    const future = d > now;
    if (!future && s.due && s.kept === s.due) full++;
    return {
      day: d,
      future,
      level: future || !s.due ? null : s.kept === 0 ? 0 : Math.max(1, Math.round((s.kept / s.due) * 4)),
      label: future ? 'still to come' : s.due ? `${s.kept} of ${s.due} kept` : 'nothing due',
    };
  });
  return <Grid cells={cells} startsOn={startsOn} now={now} label={`Last ${weeks} weeks: every habit kept on ${full} days`} />;
}

/** Fourteen days as dots: filled when kept, hollow when missed, faint on days that do not count. */
export function HabitDots({ item, logs, now }: { item: Item; logs: Iterable<LogEntry>; now: string }) {
  const days = recentDays(item, logs, now);
  return (
    <span className="hdots" role="img" aria-label={`Last 14 days: done on ${days.filter((d) => d.done).length}`}>
      {days.map((d) => (
        <i
          key={d.day}
          className={`${d.done ? 'is-done' : ''}${d.off || d.before ? ' is-off' : ''}${d.day === now ? ' is-today' : ''}`}
          title={`${weekdayShort(d.day)} ${shortDate(d.day, now)}: ${d.done ? 'done' : d.off ? 'not a habit day' : d.before ? 'before the habit started' : 'not done'}`}
        />
      ))}
    </span>
  );
}

export function StreakBadge({ s }: { s: HabitStats }) {
  if (!s.current) return null;
  return (
    <span className="streak" title={`${s.current} ${periodWord(s.repeat, s.current)} in a row. Best: ${s.best}.`}>
      <Icon name="flame" size={13} />
      {s.current}
    </span>
  );
}

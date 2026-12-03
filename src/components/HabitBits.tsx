import { shortDate, weekdayShort } from '../lib/dates';
import { periodWord, recentDays, type HabitStats } from '../lib/habits';
import type { Item, LogEntry } from '../lib/types';
import { Icon } from './bits';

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


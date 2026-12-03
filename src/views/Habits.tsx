import { useMemo, useState } from 'react';
import { Crumbs, Empty, Icon } from '../components/bits';
import { HabitDots, StreakBadge } from '../components/HabitBits';
import { OngoingList } from '../components/OngoingList';
import { daysUntil, FREQ_LABEL, habitStats, isDue, periodWord, type HabitStats } from '../lib/habits';
import { relativeDate, today } from '../lib/dates';
import { habitItems, needsCheckIn, type Index } from '../lib/tree';
import type { Item, LogEntry, Repeat } from '../lib/types';
import { openItem, store, useData, useSettings, useUi } from '../state';
import { ViewHead } from './ViewHead';

type Freq = Repeat | 'standard';
const FREQS: Freq[] = ['daily', 'weekdays', 'weekly', 'monthly', 'standard'];
const FREQ_NAME: Record<Freq, string> = { ...FREQ_LABEL, standard: 'Standard (rated)' };

function HabitRow({ ix, item, logs, now }: { ix: Index; item: Item; logs: Map<string, LogEntry>; now: string }) {
  const { selectedId } = useUi();
  const { showPaths } = useSettings();
  const s = useMemo(() => habitStats(item, logs.values(), now), [item, logs, now]);
  const due = isDue(item, now);
  const wait = daysUntil(item, now);
  const tick = () => (s.doneToday ? store.undoHabitToday(item.id) : store.setStatus(item.id, 'done'));
  return (
    <div className={`row hrow${selectedId === item.id ? ' is-selected' : ''}${s.doneToday ? ' is-kept' : ''}`} onClick={() => openItem(item.id)}>
      <button
        type="button"
        className={`check check-round${s.doneToday ? ' is-done' : ''}`}
        role="checkbox"
        aria-checked={s.doneToday}
        aria-label={s.doneToday ? `Undo today's ${item.title}` : `Done: ${item.title}`}
        onClick={(e) => {
          e.stopPropagation();
          tick();
        }}
      >
        {s.doneToday && <Icon name="check" size={14} />}
      </button>
      <div className="row-main">
        <button type="button" className="row-title" onClick={() => openItem(item.id)}>
          <span>{item.title || 'Untitled'}</span>
        </button>
        <span className="hrow-sub">
          <span>{FREQ_LABEL[item.repeat!]}</span>
          {!due && !s.doneToday && <span>· next {wait === 1 ? 'tomorrow' : relativeDate(item.planned ?? now, now)}</span>}
          {due && item.planned && item.planned < now && !s.doneToday && <span className="hrow-late">· due since {relativeDate(item.planned, now)}</span>}
          {s.rate !== null && <span>· {Math.round(s.rate * 100)}% last 30 days</span>}
          {showPaths && item.parentId && (
            <>
              <span>·</span>
              <Crumbs ix={ix} item={item} />
            </>
          )}
        </span>
      </div>
      <div className="row-meta hrow-meta">
        <HabitDots item={item} logs={logs.values()} now={now} />
        <StreakBadge s={s} />
      </div>
    </div>
  );
}

function AddHabit({ scope }: { scope: Item | undefined }) {
  const [title, setTitle] = useState('');
  const [freq, setFreq] = useState<Freq>('daily');
  const submit = () => {
    const t = title.trim();
    if (!t) return;
    // Inside a focus, a new habit belongs to that branch; otherwise it stands on its own.
    const parentId = scope && scope.kind !== 'task' ? scope.id : null;
    if (freq === 'standard') {
      store.createItem({ title: t, parentId, kind: 'task', ongoing: true, status: 'active', start: today() });
    } else {
      store.createItem({ title: t, parentId, kind: 'task', repeat: freq, planned: today() });
    }
    setTitle('');
  };
  return (
    <form
      className="quickadd habit-add"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Icon name="plus" size={18} />
      <input
        value={title}
        placeholder="Add a habit"
        aria-label="New habit"
        enterKeyHint="done"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setTitle('')}
      />
      <select value={freq} aria-label="How often" onChange={(e) => setFreq(e.target.value as Freq)}>
        {FREQS.map((f) => (
          <option key={f} value={f}>
            {FREQ_NAME[f]}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-small btn-primary" disabled={!title.trim()}>
        Add
      </button>
    </form>
  );
}

/**
 * Habits: the things that run in the background. Repeating habits are ticked off and build
 * streaks; standards are rated now and then. Neither shows up in To do.
 */
export function Habits() {
  const { ix, logs } = useData();
  const { scopeId } = useUi();
  const now = today();
  const all = useMemo(() => habitItems(ix, scopeId), [ix, scopeId]);
  const repeating = all.filter((h) => h.repeat && !h.ongoing);
  const standards = all.filter((h) => h.ongoing);
  const stats = useMemo(() => new Map(repeating.map((h) => [h.id, habitStats(h, logs.values(), now)])), [repeating, logs, now]);

  const todayList = repeating.filter((h) => isDue(h, now) || stats.get(h.id)!.doneToday);
  const later = repeating
    .filter((h) => !todayList.includes(h))
    .sort((a, b) => (a.planned ?? '').localeCompare(b.planned ?? ''));
  const doneToday = todayList.filter((h) => stats.get(h.id)!.doneToday).length;

  const rated = [...stats.values()].filter((s) => s.rate !== null);
  const kept = rated.reduce((n, s) => n + s.kept, 0);
  const total = rated.reduce((n, s) => n + s.total, 0);
  const top = repeating.reduce<{ item: Item; s: HabitStats } | null>((best, h) => {
    const s = stats.get(h.id)!;
    return !best || s.current > best.s.current ? { item: h, s } : best;
  }, null);
  const staleStandards = standards.filter((h) => needsCheckIn(h, now)).length;

  return (
    <div className="view">
      <ViewHead
        title="Habits"
        summary={
          all.length
            ? [
                todayList.length ? `${doneToday} of ${todayList.length} done today` : 'Nothing due today',
                staleStandards ? `${staleStandards} ${staleStandards === 1 ? 'standard' : 'standards'} to check in on` : '',
              ]
                .filter(Boolean)
                .join(', ')
            : 'The things you keep doing in the background. They stay out of To do.'
        }
      />

      <AddHabit scope={scopeId ? ix.byId.get(scopeId) : undefined} />

      {repeating.length > 0 && (
        <div className="htiles">
          <div className="htile">
            <span className="htile-label">Today</span>
            <strong>
              {doneToday}/{todayList.length}
            </strong>
            <div className="hbar" aria-hidden="true">
              <i style={{ width: `${todayList.length ? (doneToday / todayList.length) * 100 : 0}%` }} />
            </div>
          </div>
          <div className="htile">
            <span className="htile-label">Kept, last 30 days</span>
            <strong>{total ? `${Math.round((kept / total) * 100)}%` : 'New'}</strong>
            <span className="htile-note">{total ? `${kept} of ${total} times` : 'Shows after the first day'}</span>
          </div>
          <div className="htile">
            <span className="htile-label">Best running streak</span>
            <strong>{top && top.s.current ? top.s.current : 0}</strong>
            <span className="htile-note">{top && top.s.current ? `${top.item.title}, ${periodWord(top.s.repeat, top.s.current)}` : 'Tick a habit to start one'}</span>
          </div>
        </div>
      )}

      {todayList.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            Today <span className="section-count">{todayList.length}</span>
          </h2>
          <div className="sheet">
            {todayList.map((h) => (
              <HabitRow key={h.id} ix={ix} item={h} logs={logs} now={now} />
            ))}
          </div>
        </section>
      )}

      {later.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            Coming up <span className="section-count">{later.length}</span>
          </h2>
          <div className="sheet">
            {later.map((h) => (
              <HabitRow key={h.id} ix={ix} item={h} logs={logs} now={now} />
            ))}
          </div>
        </section>
      )}

      {standards.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            Standards <span className="section-count">{standards.length}</span>
          </h2>
          <p className="section-hint">Things you keep up rather than tick off. Rate how each one is going.</p>
          <OngoingList ix={ix} items={standards} />
        </section>
      )}

      {all.length === 0 && (
        <Empty title="No habits yet">
          Add one above and choose how often. Daily, weekday, weekly and monthly habits are ticked off and build a
          streak. A standard, like “No phone at dinner”, is rated instead.
        </Empty>
      )}
    </div>
  );
}

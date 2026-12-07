import { useMemo, useState } from 'react';
import { Crumbs, Empty, Icon } from '../components/bits';
import { DayBubbles, HabitsGrid, Ring, StreakBadge, WeekStrip } from '../components/HabitBits';
import { daysUntil, FREQ_LABEL, habitStats, isDue, periodWord, type HabitStats } from '../lib/habits';
import { relativeDate, today } from '../lib/dates';
import { habitItems, type Index } from '../lib/tree';
import type { Item, LogEntry, Repeat } from '../lib/types';
import { openItem, store, useData, useSettings, useUi } from '../state';
import { ViewHead } from '../components/ViewHead';


function HabitRow({ ix, item, logs, now }: { ix: Index; item: Item; logs: Map<string, LogEntry>; now: string }) {
  const { selectedId } = useUi();
  const { showPaths } = useSettings();
  const s = useMemo(() => habitStats(item, logs.values(), now), [item, logs, now]);
  const due = isDue(item, now);
  const wait = daysUntil(item, now);
  const tick = () => (s.doneToday ? store.undoHabitToday(item.id) : store.setStatus(item.id, 'done'));
  return (
    <div className={`row hrow hcard${selectedId === item.id ? ' is-selected' : ''}${s.doneToday ? ' is-kept' : ''}`} onClick={() => openItem(item.id)}>
      <button
        type="button"
        className={`hcheck${s.doneToday ? ' is-done' : ''}`}
        role="checkbox"
        aria-checked={s.doneToday}
        aria-label={s.doneToday ? `Undo today's ${item.title}` : `Done: ${item.title}`}
        onClick={(e) => {
          e.stopPropagation();
          tick();
        }}
      >
        <Ring value={s.doneToday ? 1 : 0} size={40} stroke={3}>
          <Icon name="check" size={18} />
        </Ring>
      </button>
      <div className="row-main hcard-main">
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
      <span className="hcard-streak">
        <StreakBadge s={s} />
      </span>
      <DayBubbles item={item} logs={logs.values()} now={now} />
    </div>
  );
}

function AddHabit({ scope }: { scope: Item | undefined }) {
  const [title, setTitle] = useState('');
  const [freq, setFreq] = useState<Repeat>('daily');
  const submit = () => {
    const t = title.trim();
    if (!t) return;
    // Inside a focus, a new habit belongs to that branch; otherwise it stands on its own.
    const parentId = scope && scope.kind !== 'task' ? scope.id : null;
    store.createItem({ title: t, parentId, kind: 'task', repeat: freq, planned: today() });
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
      <select value={freq} aria-label="How often" onChange={(e) => setFreq(e.target.value as Repeat)}>
        {(Object.keys(FREQ_LABEL) as Repeat[]).map((f) => (
          <option key={f} value={f}>
            {FREQ_LABEL[f]}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-small btn-primary" disabled={!title.trim()}>
        Add
      </button>
    </form>
  );
}

/** Habits: the things that repeat in the background, ticked off to build streaks. They stay out of To do. */
export function Habits() {
  const { ix, logs } = useData();
  const { scopeId } = useUi();
  const { weekStartsOn } = useSettings();
  const now = today();
  const all = useMemo(() => habitItems(ix, scopeId, true), [ix, scopeId]);
  const repeating = all.filter((h) => h.status !== 'dropped');
  const paused = all.filter((h) => h.status === 'dropped');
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
  const allDone = todayList.length > 0 && doneToday === todayList.length;
  const daily = repeating.filter((h) => h.repeat === 'daily' || h.repeat === 'weekdays');

  return (
    <div className="view">
      <ViewHead
        title="Habits"
        summary={
          repeating.length ? (todayList.length ? `${doneToday} of ${todayList.length} done today` : 'Nothing due today') : undefined
        }
      />

      <AddHabit scope={scopeId ? ix.byId.get(scopeId) : undefined} />

      {repeating.length > 0 && (
        <div className={`hhero${allDone ? ' is-all-done' : ''}`}>
          <div className="hhero-top">
            <Ring value={todayList.length ? doneToday / todayList.length : 0} size={92} stroke={8}>
              <strong>
                {doneToday}/{todayList.length}
              </strong>
              <span>today</span>
            </Ring>
            <div className="hhero-text">
              <strong className="hhero-title">
                {allDone ? 'All done today' : todayList.length ? `${todayList.length - doneToday} to go today` : 'Nothing due today'}
              </strong>
              <div className="hhero-stats">
                <span>
                  <Icon name="flame" size={14} />
                  <b>{top && top.s.current ? top.s.current : 0}</b>
                  {top && top.s.current ? ` ${periodWord(top.s.repeat, top.s.current)}, ${top.item.title}` : ' best running streak'}
                </span>
                <span>
                  <b>{total ? `${Math.round((kept / total) * 100)}%` : 'New'}</b> kept, last 30 days
                </span>
              </div>
            </div>
          </div>
          <WeekStrip habits={repeating} logs={logs.values()} now={now} />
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


      {daily.length > 0 && (
        <section className="section">
          <h2 className="section-title">History</h2>
          <div className="sheet pad">
            <HabitsGrid habits={daily} logs={logs.values()} now={now} startsOn={weekStartsOn} />
            <div className="hgrid-legend" aria-hidden="true">
              <span>Fewer kept</span>
              <i className="hcell l0" />
              <i className="hcell l1" />
              <i className="hcell l2" />
              <i className="hcell l3" />
              <i className="hcell l4" />
              <span>All kept</span>
            </div>
          </div>
        </section>
      )}

      {paused.length > 0 && (
        <section className="section">
          <h2 className="section-title">
            Paused <span className="section-count">{paused.length}</span>
          </h2>
          <div className="sheet">
            {paused.map((h) => (
              <div key={h.id} className="row hrow-paused" onClick={() => openItem(h.id)}>
                <div className="row-main">
                  <button type="button" className="row-title" onClick={() => openItem(h.id)}>
                    <span>{h.title || 'Untitled'}</span>
                  </button>
                  <span className="hrow-sub">{FREQ_LABEL[h.repeat!]}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={(e) => {
                    e.stopPropagation();
                    store.setStatus(h.id, 'todo');
                    store.updateItem(h.id, { planned: now });
                  }}
                >
                  Resume
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {all.length === 0 && <Empty title="No habits yet">Add one above and choose how often.</Empty>}
    </div>
  );
}

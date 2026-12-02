import { useMemo, useState } from 'react';
import { Empty, Icon, Section } from '../components/bits';
import { OngoingList } from '../components/OngoingList';
import { RowList, TaskRow } from '../components/TaskRow';
import { addDays, isoWeek, shortDate, today, weekStart } from '../lib/dates';
import { roots, weekReview } from '../lib/tree';
import type { Item } from '../lib/types';
import { store, useData, useUi } from '../state';
import { ViewHead } from './ViewHead';

export function Review() {
  const { ix, logs } = useData();
  const { scopeId } = useUi();
  const now = today();
  const thisMonday = weekStart(now);
  const [monday, setMonday] = useState(thisMonday);
  const [note, setNote] = useState('');
  const r = useMemo(() => weekReview(ix, logs.values(), scopeId, monday, now), [ix, logs, scopeId, monday, now]);
  const nextMonday = addDays(thisMonday, 7);
  const week = isoWeek(monday);

  // Reviews are kept in the log of the branch being reviewed.
  const home = (scopeId && ix.byId.get(scopeId)) || roots(ix)[0] || null;
  const past = useMemo(() => {
    if (!home) return [];
    return [...logs.values()]
      .filter((l) => !l.deleted && l.kind === 'review' && l.itemId === home.id)
      .sort((a, b) => b.at.localeCompare(a.at));
  }, [logs, home]);

  const act = (label: string, patch: (t: Item) => Partial<Item>) => (t: Item) => (
    <button
      type="button"
      className="btn btn-small"
      onClick={(e) => {
        e.stopPropagation();
        store.updateItem(t.id, patch(t));
      }}
    >
      {label}
    </button>
  );
  const toToday = act('Do today', () => ({ planned: now }));
  /** Plans the task for next Monday. A due date that has passed moves to that week's Friday. */
  const toNextWeek = act('Next week', (t) => ({
    planned: nextMonday,
    end: t.end && t.end < now ? addDays(nextMonday, 4) : t.end,
  }));

  const list = (items: Item[], actions?: (t: Item) => React.ReactNode) => (
    <RowList>
      {items.map((t) => (
        <TaskRow key={t.id} ix={ix} item={t} actions={actions?.(t)} />
      ))}
    </RowList>
  );

  const finishedCount = r.finished.length + r.repeatsDone.reduce((n, x) => n + x.count, 0);

  return (
    <div className="view">
      <ViewHead
        title={`Week ${week}`}
        aside={`${shortDate(monday)} to ${shortDate(addDays(monday, 6))}`}
        summary={`${finishedCount} finished, ${r.slipped.length} slipped, ${r.blocked.length} blocked`}
      >
        <button type="button" className="iconbtn" aria-label="Previous week" onClick={() => setMonday(addDays(monday, -7))}>
          <Icon name="back" />
        </button>
        <button
          type="button"
          className="iconbtn"
          aria-label="Next week"
          disabled={monday >= thisMonday}
          onClick={() => setMonday(addDays(monday, 7))}
        >
          <Icon name="chevron" />
        </button>
      </ViewHead>

      {r.ongoing.length > 0 && (
        <Section title="Ongoing: how did it go this week?" count={r.ongoing.length}>
          <OngoingList ix={ix} items={r.ongoing} />
        </Section>
      )}

      <Section title="Finished" count={finishedCount}>
        {finishedCount ? (
          <>
            {r.finished.length > 0 && list(r.finished)}
            {r.repeatsDone.length > 0 && (
              <ul className="plainlist">
                {r.repeatsDone.map(({ item, count }) => (
                  <li key={item.id}>
                    {item.title}: done {count === 1 ? 'once' : `${count} times`}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <Empty title="Nothing was finished this week" />
        )}
      </Section>

      {r.slipped.length > 0 && (
        <Section title="Slipped" count={r.slipped.length} tone="late">
          {list(r.slipped, (t) => (
            <>
              {toToday(t)}
              {toNextWeek(t)}
            </>
          ))}
        </Section>
      )}

      {r.blocked.length > 0 && (
        <Section title="Blocked" count={r.blocked.length}>
          {list(r.blocked)}
        </Section>
      )}

      {r.quiet.length > 0 && (
        <Section title="In progress, but quiet for two weeks" count={r.quiet.length}>
          {list(r.quiet)}
        </Section>
      )}

      <Section title="Planned for next week" count={r.nextWeek.length}>
        {r.nextWeek.length ? list(r.nextWeek) : <Empty title="Nothing is planned for next week yet" />}
      </Section>

      {r.unplanned.length > 0 && (
        <Section title="Could go into next week" count={r.unplanned.length}>
          {list(r.unplanned, act('Plan for next week', () => ({ planned: nextMonday })))}
        </Section>
      )}

      <Section title="Reflection">
        {home ? (
          <form
            className="reflect"
            onSubmit={(e) => {
              e.preventDefault();
              if (store.addLog(home.id, `Week ${week}: ${note.trim()}`, 'review')) setNote('');
            }}
          >
            <textarea
              className="notes"
              value={note}
              placeholder="What moved, what got in the way, what changes next week"
              aria-label="Reflection on the week"
              onChange={(e) => setNote(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={!note.trim()}>
              Save review
            </button>
            <p className="hint">Saved to the log of “{home.title}”.</p>
          </form>
        ) : (
          <Empty title="Add a top goal first">Reviews are saved in the log of the goal they belong to.</Empty>
        )}
        {past.length > 0 && (
          <ol className="log">
            {past.slice(0, 8).map((l) => (
              <li key={l.id} className="log-entry">
                <div className="log-when">{shortDate(l.at.slice(0, 10))}</div>
                <p>{l.text}</p>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

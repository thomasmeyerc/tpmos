import { useMemo, useState } from 'react';
import { Empty, QuickAdd, Section } from '../components/bits';
import { RowList, TaskRow } from '../components/TaskRow';
import { isoWeek, longDate, today } from '../lib/dates';
import { needsCheckIn, todayBuckets } from '../lib/tree';
import { OngoingList } from '../components/OngoingList';
import type { Item } from '../lib/types';
import { clearFilter, store, useData, useFilter, useUi, useSettings } from '../state';
import { FilterBar } from '../components/FilterBar';
import { applyFilter, isFiltering } from '../lib/filter';
import { ViewHead } from './ViewHead';

export function Today() {
  const { ix } = useData();
  const { scopeId } = useUi();
  const now = today();
  const { horizon, showDoneToday } = useSettings();
  const all = useMemo(() => todayBuckets(ix, scopeId, now, horizon), [ix, scopeId, now, horizon]);
  const f = useFilter('today');
  const fKey = JSON.stringify(f);
  // The filter and sort apply inside each section; the sections themselves stay in place.
  const b = useMemo(() => {
    const run = (list: Item[]) => applyFilter(ix, list, f, now);
    return {
      overdue: run(all.overdue),
      today: run(all.today),
      active: run(all.active),
      upcoming: run(all.upcoming),
      doneToday: run(all.doneToday),
      ongoing: run(all.ongoing),
    };
  }, [all, fKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (x: typeof all) => x.overdue.length + x.today.length + x.active.length + x.upcoming.length + x.ongoing.length;
  const [showDone, setShowDone] = useState(false);
  const date = longDate(now);
  const open = all.overdue.length + all.today.length;

  const planToday = (t: Item) => (
    <button
      type="button"
      className="btn btn-small"
      onClick={(e) => {
        e.stopPropagation();
        store.updateItem(t.id, { planned: now });
      }}
    >
      Do today
    </button>
  );

  return (
    <div className="view">
      <ViewHead
        title={date.weekday}
        aside={`${date.rest}, week ${isoWeek(now)}`}
        summary={
          open === 0
            ? all.doneToday.length
              ? `Everything planned for today is done (${all.doneToday.length}).`
              : 'Nothing is planned for today yet.'
            : `${open} to do${all.overdue.length ? `, ${all.overdue.length} overdue` : ''}${all.doneToday.length ? `, ${all.doneToday.length} done` : ''}`
        }
      />

      <QuickAdd
        placeholder="Add a task for today"
        onAdd={(title) => store.createItem({ title, parentId: null, kind: 'task', planned: now })}
      />

      <FilterBar
        viewKey="today"
        placeholder="Search your tasks"
        groups={['kind', 'state', 'dates', 'rating', 'other']}
        sorts={['manual', 'title', 'end', 'planned', 'status', 'kind', 'created', 'updated']}
        manualLabel="By date"
        shown={count(b)}
        total={count(all)}
      />

      {b.overdue.length > 0 && (
        <Section title="Overdue" count={b.overdue.length} tone="late">
          <RowList>
            {b.overdue.map((t) => (
              <TaskRow key={t.id} ix={ix} item={t} />
            ))}
          </RowList>
        </Section>
      )}

      <Section title="Today" count={b.today.length} tone="now">
        {b.today.length ? (
          <RowList>
            {b.today.map((t) => (
              <TaskRow key={t.id} ix={ix} item={t} quietToday />
            ))}
          </RowList>
        ) : (
          isFiltering(f) ? (
            <Empty title="Nothing for today matches the filter">
              <button type="button" className="link" onClick={() => clearFilter('today')}>
                Clear the filter
              </button>
            </Empty>
          ) : (
            <Empty title="No tasks for today">
              Add one above, or pick from what is in progress and coming up below.
            </Empty>
          )
        )}
      </Section>

      {b.active.length > 0 && (
        <Section title="In progress, not planned for today" count={b.active.length}>
          <RowList>
            {b.active.map((t) => (
              <TaskRow key={t.id} ix={ix} item={t} actions={planToday(t)} />
            ))}
          </RowList>
        </Section>
      )}

      {b.upcoming.length > 0 && (
        <Section title={`Next ${horizon} days`} count={b.upcoming.length}>
          <RowList>
            {b.upcoming.map((t) => (
              <TaskRow key={t.id} ix={ix} item={t} actions={planToday(t)} />
            ))}
          </RowList>
        </Section>
      )}

      {b.ongoing.length > 0 && (
        <Section
          title={`Ongoing${b.ongoing.some((i) => needsCheckIn(i, now)) ? `, ${b.ongoing.filter((i) => needsCheckIn(i, now)).length} to check in on` : ''}`}
          count={b.ongoing.length}
        >
          <OngoingList ix={ix} items={b.ongoing} />
        </Section>
      )}

      {showDoneToday && b.doneToday.length > 0 && (
        <Section title="Done today" count={b.doneToday.length}>
          {showDone ? (
            <RowList>
              {b.doneToday.map((t) => (
                <TaskRow key={t.id} ix={ix} item={t} />
              ))}
            </RowList>
          ) : (
            <button type="button" className="link" onClick={() => setShowDone(true)}>
              Show what is done
            </button>
          )}
        </Section>
      )}
    </div>
  );
}

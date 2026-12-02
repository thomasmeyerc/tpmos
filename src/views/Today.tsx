import { useMemo, useState } from 'react';
import { Empty, QuickAdd } from '../components/bits';
import { RowList, TaskRow } from '../components/TaskRow';
import { dayOf, today } from '../lib/dates';
import { attentionDay, inScope, openTasks, parentOf } from '../lib/tree';
import { store, useData, useUi } from '../state';
import { ViewHead } from './ViewHead';

/**
 * To do: one plain list of every open task in the focus, with a field to add a new one and a
 * box to tick each off. Dated tasks come first, earliest day on top, then the rest.
 */
export function Today() {
  const { ix } = useData();
  const { scopeId } = useUi();
  const now = today();
  const [showDone, setShowDone] = useState(false);

  const open = useMemo(
    () =>
      openTasks(ix, scopeId).sort(
        (a, b) =>
          (attentionDay(a) ?? '9999').localeCompare(attentionDay(b) ?? '9999') ||
          a.sort - b.sort ||
          a.createdAt.localeCompare(b.createdAt),
      ),
    [ix, scopeId],
  );

  // Tasks ticked off today stay reachable, so a mistaken tick is one tap to undo.
  const doneToday = useMemo(
    () =>
      [...ix.byId.values()]
        .filter(
          (it) =>
            it.kind === 'task' &&
            it.status === 'done' &&
            !!it.completedAt &&
            dayOf(it.completedAt) === now &&
            (parentOf(ix, it) === null || inScope(ix, it, scopeId)),
        )
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
    [ix, scopeId, now],
  );

  return (
    <div className="view">
      <ViewHead
        title="To do"
        summary={
          open.length
            ? `${open.length} open${doneToday.length ? `, ${doneToday.length} done today` : ''}`
            : doneToday.length
              ? `All done. ${doneToday.length} finished today.`
              : 'No open tasks.'
        }
      />

      <QuickAdd
        placeholder="Add a task"
        onAdd={(title) => store.createItem({ title: title.trim(), parentId: null, kind: 'task' })}
      />

      {open.length ? (
        <RowList>
          {open.map((t) => (
            <TaskRow key={t.id} ix={ix} item={t} />
          ))}
        </RowList>
      ) : (
        <Empty title="Nothing to do">Add a task above.</Empty>
      )}

      {doneToday.length > 0 && (
        <div className="section">
          <button type="button" className="link" onClick={() => setShowDone(!showDone)}>
            {showDone ? 'Hide' : 'Show'} done today ({doneToday.length})
          </button>
          {showDone && (
            <RowList>
              {doneToday.map((t) => (
                <TaskRow key={t.id} ix={ix} item={t} />
              ))}
            </RowList>
          )}
        </div>
      )}
    </div>
  );
}

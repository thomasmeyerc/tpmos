import { useMemo, useState } from 'react';
import { Empty, QuickAdd } from '../components/bits';
import { MovePicker } from '../components/MovePicker';
import { RowList, TaskRow } from '../components/TaskRow';
import { dayOf, today } from '../lib/dates';
import { attentionDay, inScope, isHabit, needsAttention, parentOf, todoTasks } from '../lib/tree';
import type { Item } from '../lib/types';
import { store, useData, useSettings, useUi } from '../state';
import { ViewHead } from '../components/ViewHead';

type Show = 'all' | 'goals' | 'chores';
const SHOW_LABEL: Record<Show, string> = { all: 'All', goals: 'Goals', chores: 'Chores' };
const KEY = 'tpmos.todo.show';

function loadShow(): Show {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'goals' || v === 'chores' ? v : 'all';
  } catch {
    return 'all';
  }
}

/** A task that moves the pyramid forward: it has a place in it. */
const isGoalTask = (ix: Parameters<typeof parentOf>[0], t: Item) => parentOf(ix, t) !== null;

/**
 * To do: one plain list of every open task in the focus, with a field to add a new one and a
 * box to tick each off. Tasks for the pyramid and chores share the list; habits have their own
 * view. The tasks the badge counts (planned or due by today) are on top and marked in the same
 * colour, then the other dated tasks, earliest day first, then the rest.
 */
export function Today() {
  const { ix } = useData();
  const { scopeId } = useUi();
  const { showDoneToday } = useSettings();
  const now = today();
  const [showDone, setShowDone] = useState(false);
  const [filing, setFiling] = useState<Item | null>(null);
  const [show, setShowState] = useState<Show>(loadShow);
  const setShow = (v: Show) => {
    setShowState(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // Only a convenience.
    }
  };

  const open = useMemo(
    () =>
      todoTasks(ix, scopeId).sort(
        (a, b) =>
          Number(needsAttention(b, now)) - Number(needsAttention(a, now)) ||
          (attentionDay(a) ?? '9999').localeCompare(attentionDay(b) ?? '9999') ||
          a.sort - b.sort ||
          a.createdAt.localeCompare(b.createdAt),
      ),
    [ix, scopeId, now],
  );
  const goals = open.filter((t) => isGoalTask(ix, t));
  const chores = open.filter((t) => t.chore);
  const shown = show === 'goals' ? goals : show === 'chores' ? chores : open;

  // Tasks ticked off today stay reachable, so a mistaken tick is one tap to undo.
  const doneToday = useMemo(
    () =>
      [...ix.byId.values()]
        .filter(
          (it) =>
            it.kind === 'task' &&
            it.status === 'done' &&
            !isHabit(it) &&
            !!it.completedAt &&
            dayOf(it.completedAt) === now &&
            (parentOf(ix, it) === null || inScope(ix, it, scopeId)) &&
            (show === 'all' || (show === 'chores' ? !!it.chore : isGoalTask(ix, it))),
        )
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? '')),
    [ix, scopeId, now, show],
  );

  const counts: Record<Show, number> = { all: open.length, goals: goals.length, chores: chores.length };

  return (
    <div className="view">
      <ViewHead
        title="To do"
        summary={
          open.length
            ? `${open.length} open: ${goals.length} for your goals, ${chores.length} ${chores.length === 1 ? 'chore' : 'chores'}${doneToday.length ? `. ${doneToday.length} done today` : ''}`
            : doneToday.length
              ? `All done. ${doneToday.length} finished today.`
              : 'No open tasks.'
        }
      />

      <QuickAdd
        placeholder={show === 'goals' ? 'Add a task for your goals' : 'Add a chore'}
        onAdd={(title) => {
          if (show !== 'goals') {
            store.createItem({ title: title.trim(), parentId: null, kind: 'task', chore: true });
            return;
          }
          // A task for the goals needs a place: inside the focus, or chosen right away.
          const scope = scopeId ? ix.byId.get(scopeId) : undefined;
          if (scope && scope.kind !== 'task') {
            store.createItem({ title: title.trim(), parentId: scope.id, kind: 'task' });
          } else {
            setFiling(store.createItem({ title: title.trim(), parentId: null, kind: 'task' }));
          }
        }}
      />

      <div className="seg seg-small todo-show" role="radiogroup" aria-label="Show">
        {(Object.keys(SHOW_LABEL) as Show[]).map((v) => (
          <button
            type="button"
            key={v}
            role="radio"
            aria-checked={show === v}
            className={`seg-btn${show === v ? ' is-on' : ''}`}
            onClick={() => setShow(v)}
          >
            {SHOW_LABEL[v]}
            <span className="seg-count">{counts[v]}</span>
          </button>
        ))}
      </div>

      {shown.length ? (
        <RowList>
          {shown.map((t) => (
            <TaskRow key={t.id} ix={ix} item={t} attention={needsAttention(t, now)} />
          ))}
        </RowList>
      ) : (
        <Empty title={show === 'chores' ? 'No chores' : show === 'goals' ? 'No tasks for your goals' : 'Nothing to do'}>
          {show === 'goals' ? 'Add tasks under an initiative or objective in the Pyramid.' : 'Add one above.'}
        </Empty>
      )}

      {filing && <MovePicker item={filing} onClose={() => setFiling(null)} />}

      {showDoneToday && doneToday.length > 0 && (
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

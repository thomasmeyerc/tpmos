import { useState } from 'react';
import { Empty, QuickAdd } from '../components/bits';
import { MovePicker } from '../components/MovePicker';
import { RowList, TaskRow } from '../components/TaskRow';
import { inbox } from '../lib/tree';
import type { Item } from '../lib/types';
import { store, useData, useFilter } from '../state';
import { FilterBar } from '../components/FilterBar';
import { applyFilter, isFiltering } from '../lib/filter';
import { today } from '../lib/dates';
import { ViewHead } from './ViewHead';

export function Inbox() {
  const { ix } = useData();
  const [showDone, setShowDone] = useState(false);
  const [filing, setFiling] = useState<Item | null>(null);
  const all = inbox(ix);
  const open = all.filter((i) => i.status !== 'done' && i.status !== 'dropped');
  const closed = all.length - open.length;
  const f = useFilter('inbox');
  const base = showDone || f.states.includes('done') || f.states.includes('dropped') ? all : open;
  const shown = applyFilter(ix, base, f, today());

  return (
    <div className="view">
      <ViewHead
        focus={false}
        title="Inbox"
        summary="Things that do not have a place in the pyramid yet. File them when you know where they belong."
      >
        {closed > 0 && (
          <label className="toggle">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Show finished
          </label>
        )}
      </ViewHead>

      <QuickAdd placeholder="Capture something" onAdd={(title) => store.createItem({ title, parentId: null, kind: 'task' })} />

      {all.length > 0 && (
        <FilterBar
          viewKey="inbox"
          placeholder="Search the inbox"
          groups={['kind', 'state', 'dates', 'other']}
          sorts={['manual', 'title', 'created', 'end', 'updated']}
          manualLabel="Order captured"
          shown={shown.length}
          total={base.length}
        />
      )}

      {shown.length ? (
        <RowList>
          {shown.map((t) => (
            <TaskRow
              key={t.id}
              ix={ix}
              item={t}
              actions={
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={(e) => {
                    e.stopPropagation();
                    setFiling(t);
                  }}
                >
                  File
                </button>
              }
            />
          ))}
        </RowList>
      ) : (
        isFiltering(f) && base.length ? (
          <Empty title="Nothing in the inbox matches this filter" />
        ) : (
          <Empty title="The inbox is empty">Capture a thought above and decide later where it belongs.</Empty>
        )
      )}

      {filing && <MovePicker item={filing} onClose={() => setFiling(null)} />}
    </div>
  );
}

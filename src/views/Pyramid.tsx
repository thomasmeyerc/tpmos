import { useMemo, useState } from 'react';
import { Bar, Check, DateChip, Empty, Icon, KindIcon, QuickAdd, StatusTag } from '../components/bits';
import { AddMenu, KindMenu } from '../components/Menus';
import { NewItemDialog } from '../components/NewItemDialog';
import { RatingBadge } from '../components/Rating';
import { dateRange } from '../lib/dates';
import { isOpen, pathOf, progress, roots, topSkipped, visibleRows } from '../lib/tree';
import { KIND_LABEL, type Item, type Kind } from '../lib/types';
import { clearFilter, openItem, revealPath, setExpanded, setPyramidMode, store, useData, useFilter, useSettings, useUi } from '../state';
import { Graph } from './Graph';
import { Stack } from './Stack';
import { FilterBar } from '../components/FilterBar';
import { comparator, isFiltering, treeFilter } from '../lib/filter';
import { today } from '../lib/dates';
import { useTreeDrag } from './treeDrag';
import { ViewHead } from './ViewHead';

/** How far each level of nesting is pushed in (px). */
const INDENT = 16;

export function Pyramid() {
  const { ix } = useData();
  const { scopeId, expanded, selectedId, pyramidMode } = useUi();
  const graph = pyramidMode === 'graph' || pyramidMode === 'stack';
  const [showClosed, setShowClosed] = useState(false);
  const [adding, setAdding] = useState<{ id: string; kind: Kind } | null>(null);
  const [menu, setMenu] = useState<{ type: 'add' | 'kind'; item: Item; depth: number; anchor: HTMLElement } | null>(null);
  const [creating, setCreating] = useState(false);
  const { drag, gripProps } = useTreeDrag(ix);

  const settings = useSettings();
  /** Branches open as deep as set in Settings, until the user opens or closes them. */
  const isExpanded = (id: string, depth: number) => expanded[id] ?? depth < settings.openDepth;
  // The one top goal is left out of the outline (it stays in the map), so rows start one level down.
  const lift = topSkipped(ix, scopeId) ? 1 : 0;
  const f = useFilter('pyramid');
  const filtering = isFiltering(f);
  const now = today();
  const fKey = JSON.stringify(f);
  // With a filter on, only matches and the path above them are shown, all opened up.
  const tf = useMemo(() => (filtering ? treeFilter(ix, f, now) : null), [ix, fKey, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const order = useMemo(() => comparator(ix, f.sort, f.desc), [ix, f.sort, f.desc]);
  // Moving by drag only makes sense in the pyramid's own order, with everything visible.
  const canDrag = !filtering && f.sort === 'manual';
  const keep = (i: Item) =>
    (!tf || tf.keep.has(i.id)) && (showClosed || f.states.length > 0 || isOpen(i) || i.id === scopeId);
  // The top goal the outline leaves out, when it is shown at all (it still is in the map).
  const skippedTop = lift ? (scopeId ? ix.byId.get(scopeId) : roots(ix)[0]) : undefined;
  const topShown = !!skippedTop && keep(skippedTop);
  const rows = useMemo(
    () => visibleRows(ix, scopeId, tf ? () => true : isExpanded, keep, order, true),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ix, scopeId, expanded, showClosed, settings.openDepth, tf, order],
  );
  const scope = scopeId ? ix.byId.get(scopeId) : undefined;

  // The box for a new child sits after everything already under that parent.
  const addParent = rows.findIndex((r) => r.item.id === adding?.id);
  let addAfter = addParent;
  while (addAfter >= 0 && addAfter + 1 < rows.length && rows[addAfter + 1].depth > rows[addParent].depth) addAfter++;

  const startAdding = (item: Item, depth: number, kind: Kind) => {
    if (!isExpanded(item.id, depth + lift)) setExpanded(item.id, true);
    setAdding({ id: item.id, kind });
  };

  const adder = addParent >= 0 && adding && (
    <div key="adder" className="trow-adding" style={{ paddingLeft: 34 + (rows[addParent].depth + 1) * INDENT }}>
      <KindIcon kind={adding.kind} />
      <QuickAdd
        autoFocus
        placeholder={`New ${KIND_LABEL[adding.kind].toLowerCase()} under ${rows[addParent].item.title}`}
        onAdd={(title) => store.createItem({ title, parentId: rows[addParent].item.id, kind: adding.kind })}
        onCancel={() => setAdding(null)}
      />
    </div>
  );

  /** After creating from the dialog, show the new item: open its branch and its details. */
  const reveal = (item: Item) => {
    revealPath(pathOf(ix, item.id).slice(0, -1).map((p) => p.id));
    openItem(item.id);
  };

  return (
    <div className="view view-wide">
      <ViewHead title={scope ? scope.title : 'Pyramid'}>
        <label className="toggle">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show finished
        </label>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} /> New item
        </button>
        <div className="seg seg-small seg-nowrap" role="radiogroup" aria-label="Show the pyramid as">
          {(['outline', 'graph', 'stack'] as const).map((m) => (
            <button
              type="button"
              key={m}
              role="radio"
              aria-checked={pyramidMode === m}
              className={`seg-btn${pyramidMode === m ? ' is-on' : ''}`}
              onClick={() => setPyramidMode(m)}
            >
              {m === 'outline' ? 'Outline' : m === 'graph' ? 'Map' : 'Stacked'}
            </button>
          ))}
        </div>
      </ViewHead>

      <FilterBar
        viewKey="pyramid"
        placeholder="Search the pyramid"
        groups={['kind', 'state', 'dates', 'rating', 'other']}
        sorts={['manual', 'title', 'end', 'start', 'status', 'kind', 'progress', 'rating', 'created', 'updated']}
      />

      {graph && (rows.length > 0 || topShown) ? (
        pyramidMode === 'stack' ? (
          <Stack showFinished={showClosed} highlight={tf} />
        ) : (
          <Graph showFinished={showClosed} highlight={tf} />
        )
      ) : rows.length === 0 && filtering ? (
        <Empty title="Nothing matches this filter">
          <button type="button" className="link" onClick={() => clearFilter('pyramid')}>
            Clear the filter
          </button>
        </Empty>
      ) : rows.length === 0 && topShown ? (
        <Empty title={`Nothing under ${skippedTop!.title || 'your top goal'} yet`}>
          Use “New item” to add an objective, like Health or Success in current job, and build downwards from it.
        </Empty>
      ) : rows.length === 0 ? (
        <Empty title="The pyramid is empty">Use “New item” to add a top goal and build downwards from it.</Empty>
      ) : (
        <>
        {!canDrag && (
          <p className="hint">Dragging to move is off while a filter or a sort is on. Choose “Pyramid order” and clear the filter to move items.</p>
        )}
        <div className="sheet tree" role="tree" data-scroll-x>
          {rows.flatMap(({ item, depth, hasChildren }, i) => {
            const open = tf ? true : isExpanded(item.id, depth + lift);
            const isTask = item.kind === 'task';
            const dates = dateRange(item.start, item.end);
            const row = (
              <div key={item.id} role="treeitem" aria-level={depth + 1} aria-expanded={hasChildren ? open : undefined}>
                <div
                  className={`trow trow-${item.kind}${depth === 0 ? ' trow-root' : ''}${selectedId === item.id ? ' is-selected' : ''}${isOpen(item) ? '' : ' is-done'}${
                    tf?.context.has(item.id) ? ' is-context' : ''
                  }${
                    drag?.id === item.id ? ' is-dragged' : ''
                  }${drag?.target?.id === item.id ? ` drop-${drag.target.pos}${drag.blocked !== null ? ' drop-blocked' : ''}` : ''}`}
                  style={{ paddingLeft: 6 + depth * INDENT, ['--drop-left' as string]: `${30 + depth * INDENT}px` }}
                  data-drop-id={item.id}
                  data-open={open && hasChildren}
                  data-closed={!open && hasChildren}
                  onClick={() => openItem(item.id)}
                >
                  <span
                    className={`grip${canDrag ? '' : ' is-off'}`}
                    role="button"
                    tabIndex={-1}
                    aria-label={`Drag ${item.title} to move it`}
                    aria-hidden={!canDrag}
                    title="Drag to move. Or open the item and use Move."
                    {...(canDrag ? gripProps(item) : {})}
                  >
                    <Icon name="grip" size={14} />
                  </span>
                  <button
                    type="button"
                    className={`twist${open ? ' is-open' : ''}${hasChildren ? '' : ' is-leaf'}`}
                    aria-label={open ? `Collapse ${item.title}` : `Expand ${item.title}`}
                    tabIndex={hasChildren ? 0 : -1}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (hasChildren) setExpanded(item.id, !open);
                    }}
                  >
                    <Icon name="chevron" size={16} />
                  </button>
                  <button
                    type="button"
                    className="kindbtn"
                    aria-label={`${KIND_LABEL[item.kind]}. Change type of ${item.title}`}
                    aria-haspopup="menu"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenu({ type: 'kind', item, depth, anchor: e.currentTarget });
                    }}
                  >
                    <KindIcon kind={item.kind} />
                  </button>
                  {isTask && !item.ongoing && <Check item={item} />}
                  <button type="button" className="trow-title" onClick={() => openItem(item.id)}>
                    <span>{item.title || 'Untitled'}</span>
                    {item.repeat && <Icon name="repeat" size={13} />}
                    {item.pinned && <Icon name="pin" size={13} />}
                  </button>
                  <span className="trow-meta">
                    {/* A task shows done and in progress on its tick box, an ongoing item on its rating. */}
                    {/* In progress is the usual state, so it is a dot; only the states that need a second look get a tag. */}
                    {item.status === 'active' && !item.ongoing && !isTask && (
                      <span className="activedot" role="img" aria-label="In progress" title="In progress" />
                    )}
                    {(item.status === 'blocked' || item.status === 'dropped' || (item.status === 'done' && !isTask)) &&
                      !item.ongoing && <StatusTag status={item.status} />}
                    {item.ongoing ? (
                      <RatingBadge item={item} />
                    ) : isTask ? (
                      settings.showDates && <DateChip item={item} />
                    ) : (
                      settings.showDates && dates && <span className="chip chip-plain">{dates}</span>
                    )}
                    {!isTask && settings.showProgress && <Bar p={progress(ix, item.id)} compact />}
                  </span>
                  {!isTask && (
                    <button
                      type="button"
                      className="iconbtn trow-add"
                      aria-label={`Add under ${item.title}`}
                      aria-haspopup="menu"
                      title="Add under this"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenu({ type: 'add', item, depth, anchor: e.currentTarget });
                      }}
                    >
                      <Icon name="plus" size={16} />
                    </button>
                  )}
                </div>
              </div>
            );
            // The add box is a sibling with its own key, so it keeps the cursor while new rows
            // appear above it.
            return i === addAfter ? [row, adder] : [row];
          })}
        </div>
        </>
      )}

      {menu?.type === 'kind' && <KindMenu item={menu.item} anchor={menu.anchor} onClose={() => setMenu(null)} />}
      {menu?.type === 'add' && (
        <AddMenu
          item={menu.item}
          anchor={menu.anchor}
          onPick={(k) => startAdding(menu.item, menu.depth, k)}
          onClose={() => setMenu(null)}
        />
      )}
      {creating && <NewItemDialog onCreated={reveal} onClose={() => setCreating(false)} />}
      {drag && (
        <div className={`dragghost${drag.blocked ? ' is-blocked' : ''}`} style={{ left: drag.x + 14, top: drag.y + 10 }} aria-hidden="true">
          <strong>{drag.title}</strong>
          {drag.blocked && <span>{drag.blocked}</span>}
        </div>
      )}
    </div>
  );
}

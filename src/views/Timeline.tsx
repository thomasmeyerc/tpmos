import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Empty, KindIcon } from '../components/bits';
import { OngoingMark } from '../components/Rating';
import { addDays, dateRange, dayOf, diffDays, fromDay, monthLabel, shortDate, toDay, today } from '../lib/dates';
import { visibleRows } from '../lib/tree';
import { RATING_LABEL, type Day, type Item } from '../lib/types';
import { openItem, store, useData, useFilter, useUi } from '../state';
import { FilterBar } from '../components/FilterBar';
import { comparator, isFiltering, treeFilter } from '../lib/filter';
import { ViewHead } from './ViewHead';

/** An ongoing item runs from its start date, or from when it was added. */
const since = (item: Item): Day => item.start ?? dayOf(item.createdAt);

const ZOOMS = [
  { id: 'weeks', label: 'Weeks', px: 16 },
  { id: 'months', label: 'Months', px: 5 },
  { id: 'quarters', label: 'Quarters', px: 1.8 },
] as const;

/** What a drag on the timeline changes. */
type Mode = 'create' | 'move' | 'start' | 'end';

interface Edit {
  id: string;
  mode: Mode;
  origin: Day;
  start: Day | null;
  end: Day | null;
  moved: boolean;
}

const hasDates = (i: Item) => !!(i.start || i.end || i.ongoing);

/** The dates an edit leads to, from where the pointer is now. */
function editedDates(item: Item, e: Edit, at: Day): { start: Day | null; end: Day | null } {
  const delta = diffDays(e.origin, at);
  switch (e.mode) {
    case 'create':
      return item.kind === 'task'
        ? { start: null, end: at }
        : { start: at < e.origin ? at : e.origin, end: at < e.origin ? e.origin : at };
    case 'move':
      if (item.ongoing) return { start: addDays(since(item), delta), end: null };
      return { start: item.start && addDays(item.start, delta), end: item.end && addDays(item.end, delta) };
    case 'start':
      return { start: item.end && at > item.end ? item.end : at, end: item.end };
    case 'end':
      return { start: item.start, end: item.start && at < item.start ? item.start : at };
  }
}

export function Timeline() {
  const { ix } = useData();
  const { scopeId, selectedId } = useUi();
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]['id']>('months');
  const [withTasks, setWithTasks] = useState(false);
  const [withUndated, setWithUndated] = useState(true);
  const [edit, setEdit] = useState<Edit | null>(null);
  const editRef = useRef<Edit | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const now = today();
  const px = ZOOMS.find((z) => z.id === zoom)!.px;

  const f = useFilter('timeline');
  const fKey = JSON.stringify(f);
  const tf = useMemo(() => (isFiltering(f) ? treeFilter(ix, f, now) : null), [ix, fKey, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const order = useMemo(() => comparator(ix, f.sort, f.desc), [ix, f.sort, f.desc]);
  const rows = useMemo(
    () =>
      visibleRows(ix, scopeId, () => true, (i) => !tf || tf.keep.has(i.id), order).filter(
        (r) =>
          (withUndated || hasDates(r.item)) &&
          (r.item.status !== 'dropped' || f.states.includes('dropped')) &&
          (withTasks || r.item.kind !== 'task' || f.kinds.includes('task')),
      ),
    [ix, scopeId, withTasks, withUndated, tf, order, fKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const dated = rows.filter((r) => hasDates(r.item)).length;

  const { first, days, months } = useMemo(() => {
    let min: Day = addDays(now, -21);
    let max: Day = addDays(now, 120);
    for (const { item } of rows) {
      if (!hasDates(item)) continue;
      const a = item.ongoing ? since(item) : item.start ?? item.end!;
      const b = item.ongoing ? a : item.end ?? item.start!;
      if (a < min) min = a;
      if (b > max) max = b;
    }
    // Whole months, so the month labels line up with the grid.
    const start = fromDay(min);
    start.setDate(1);
    const end = fromDay(max);
    end.setMonth(end.getMonth() + 1, 0);
    const firstDay = toDay(start);
    const list: { label: string; offset: number; length: number }[] = [];
    for (let m = new Date(start); m <= end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const length = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      list.push({ label: monthLabel(m), offset: diffDays(firstDay, toDay(m)), length });
    }
    return { first: firstDay, days: diffDays(firstDay, toDay(end)) + 1, months: list };
    // The range is fixed while dragging, so the grid does not shift under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, now, !!edit]);

  const todayX = diffDays(first, now) * px;

  // Open with today a little in from the left edge.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, todayX - el.clientWidth * 0.25);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, rows.length === 0]);

  /** The day under the pointer on a row's track. */
  const dayAt = (track: HTMLElement, clientX: number): Day => {
    const r = track.getBoundingClientRect();
    const i = Math.max(0, Math.min(days - 1, Math.floor((clientX - r.left) / px)));
    return addDays(first, i);
  };

  const begin = (e: PointerEvent<HTMLElement>, item: Item, mode: Mode) => {
    if (e.button !== 0) return;
    const track = (e.currentTarget.closest('.tl-track') as HTMLElement) ?? e.currentTarget;
    e.stopPropagation();
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone; the drag simply ends.
    }
    const origin = dayAt(track, e.clientX);
    const next: Edit = { id: item.id, mode, origin, ...editedDates(item, { id: item.id, mode, origin, start: null, end: null, moved: false }, origin), moved: false };
    if (mode !== 'create') {
      next.start = item.ongoing ? since(item) : item.start;
      next.end = item.end;
    }
    editRef.current = next;
    setEdit(next);
  };

  const drag = (e: PointerEvent<HTMLElement>, item: Item) => {
    const cur = editRef.current;
    if (!cur || cur.id !== item.id) return;
    const track = (e.currentTarget.closest('.tl-track') as HTMLElement) ?? e.currentTarget;
    const at = dayAt(track, e.clientX);
    const dates = editedDates(item, cur, at);
    const next = { ...cur, ...dates, moved: cur.moved || at !== cur.origin };
    editRef.current = next;
    setEdit(next);
  };

  const end = (item: Item, cancel = false) => {
    const cur = editRef.current;
    editRef.current = null;
    setEdit(null);
    if (!cur || cancel) return;
    if (!cur.moved) {
      // A plain click: open the item, or for an item without dates, give it dates from here.
      if (cur.mode === 'create') store.updateItem(item.id, editedDates(item, cur, item.kind === 'task' ? cur.origin : addDays(cur.origin, 13)));
      else openItem(item.id);
      return;
    }
    store.updateItem(item.id, item.ongoing ? { start: cur.start } : { start: cur.start, end: cur.end });
  };

  /** Arrow keys move a focused bar by a day, or a week with Shift. */
  const nudge = (e: KeyboardEvent, item: Item) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openItem(item.id);
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 7 : 1);
    if (item.ongoing) store.updateItem(item.id, { start: addDays(since(item), step) });
    else store.updateItem(item.id, { start: item.start && addDays(item.start, step), end: item.end && addDays(item.end, step) });
  };

  const handlers = (item: Item, mode: Mode) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => begin(e, item, mode),
    onPointerMove: (e: PointerEvent<HTMLElement>) => drag(e, item),
    onPointerUp: () => end(item),
    onPointerCancel: () => end(item, true),
  });

  return (
    <div className="view view-wide">
      <ViewHead
        title="Timeline"
        summary="Drag a bar to move it, or its ends to change start and end. Drag across an empty row, or tap it, to give an item dates."
      >
        <label className="toggle">
          <input type="checkbox" checked={withUndated} onChange={(e) => setWithUndated(e.target.checked)} />
          Without dates
        </label>
        <label className="toggle">
          <input type="checkbox" checked={withTasks} onChange={(e) => setWithTasks(e.target.checked)} />
          Tasks
        </label>
        <div className="seg seg-small" role="radiogroup" aria-label="Zoom">
          {ZOOMS.map((z) => (
            <button
              type="button"
              key={z.id}
              role="radio"
              aria-checked={zoom === z.id}
              className={`seg-btn${zoom === z.id ? ' is-on' : ''}`}
              onClick={() => setZoom(z.id)}
            >
              {z.label}
            </button>
          ))}
        </div>
      </ViewHead>

      <FilterBar
        viewKey="timeline"
        placeholder="Search the timeline"
        groups={['kind', 'state', 'dates', 'rating', 'other']}
        sorts={['manual', 'start', 'end', 'title', 'status', 'kind', 'progress']}
      />

      {rows.length === 0 ? (
        <Empty title={dated === 0 && !withUndated ? 'Nothing has dates yet' : 'Nothing to show here'}>
          Turn on “Without dates” to see every item, then drag across its row to give it dates.
        </Empty>
      ) : (
        <div className={`sheet tl${edit ? ' is-editing' : ''}`} ref={scroller} data-scroll-x>
          <div className="tl-inner" style={{ width: `calc(var(--tl-label) + ${days * px}px)` }}>
            <div className="tl-head">
              <div className="tl-label tl-corner" />
              <div className="tl-track" style={{ width: days * px }}>
                {months.map((m) => (
                  <span key={m.label} className="tl-month" style={{ left: m.offset * px, width: m.length * px }}>
                    {m.length * px > 46 ? m.label : m.label.slice(0, 1)}
                  </span>
                ))}
                <span className="tl-today" style={{ left: todayX + px / 2 }}>
                  Today
                </span>
              </div>
            </div>
            <div className="tl-body">
              <div className="tl-grid" style={{ width: days * px }} aria-hidden="true">
                {months.map((m) => (
                  <i key={m.label} style={{ left: m.offset * px }} />
                ))}
                <b style={{ left: todayX + px / 2 }} />
              </div>
              {rows.map(({ item, depth }) => {
                const editing = edit?.id === item.id ? edit : null;
                const label = (
                  <button
                    type="button"
                    className={`tl-label${hasDates(item) || editing ? '' : ' is-undated'}${tf?.context.has(item.id) ? ' is-context' : ''}`}
                    style={{ paddingLeft: 10 + Math.min(depth, 5) * 12 }}
                    onClick={() => openItem(item.id)}
                  >
                    <KindIcon kind={item.kind} />
                    <span className="tl-name">{item.title}</span>
                    {item.ongoing && <OngoingMark size={13} />}
                  </button>
                );
                const shownStart = editing ? editing.start : item.ongoing ? since(item) : item.start;
                const shownEnd = editing ? editing.end : item.end;
                const tip = editing && editing.moved && (
                  <span className="tl-tip" style={{ left: diffDays(first, shownStart ?? shownEnd!) * px }}>
                    {item.ongoing ? `Since ${shortDate(shownStart!)}` : dateRange(shownStart, shownEnd)}
                  </span>
                );

                // An item without dates: the empty row is where dates are drawn in.
                if (!shownStart && !shownEnd) {
                  return (
                    <div key={item.id} className={`tl-row${selectedId === item.id ? ' is-selected' : ''}`}>
                      {label}
                      <div
                        className="tl-track tl-empty"
                        style={{ width: days * px }}
                        title="Drag across, or tap, to give it dates"
                        onPointerDown={(e) => e.pointerType === 'mouse' && begin(e, item, 'create')}
                        onPointerMove={(e) => drag(e, item)}
                        onPointerUp={() => end(item)}
                        onPointerCancel={() => end(item, true)}
                        onClick={(e) => {
                          // Touch: a tap gives dates starting on the tapped day. (A mouse click is
                          // handled as a drag that did not move.)
                          if (editRef.current || (e.nativeEvent as globalThis.PointerEvent).pointerType === 'mouse') return;
                          const at = dayAt(e.currentTarget, e.clientX);
                          const out = item.kind === 'task' ? { end: at } : { start: at, end: addDays(at, 13) };
                          store.updateItem(item.id, out);
                        }}
                      />
                    </div>
                  );
                }

                if (item.ongoing) {
                  const left = diffDays(first, shownStart!) * px;
                  const aria = `${item.title}: ongoing since ${shortDate(shownStart!)}${item.rating ? `, ${RATING_LABEL[item.rating].toLowerCase()}` : ''}. Drag to move the start.`;
                  return (
                    <div key={item.id} className={`tl-row${selectedId === item.id ? ' is-selected' : ''}`}>
                      {label}
                      <div className="tl-track" style={{ width: days * px }}>
                        {/* Runs off the right edge: it has no end. */}
                        <div
                          role="button"
                          tabIndex={0}
                          className={`tl-bar tl-ongoing ${item.rating ? `rate-${item.rating}` : 'tl-unrated'}`}
                          style={{ left, width: Math.max(days * px - left, 12) }}
                          title={aria}
                          aria-label={aria}
                          onKeyDown={(e) => nudge(e, item)}
                          {...handlers(item, 'move')}
                        />
                        {tip}
                      </div>
                    </div>
                  );
                }

                const a = shownStart ?? shownEnd!;
                const b = shownEnd ?? shownStart!;
                const span = diffDays(a, b) + 1;
                const point = !(shownStart && shownEnd);
                const aria = `${item.title}: ${dateRange(shownStart, shownEnd)}. Drag to move, or arrow keys.`;
                return (
                  <div key={item.id} className={`tl-row${selectedId === item.id ? ' is-selected' : ''}`}>
                    {label}
                    <div className="tl-track" style={{ width: days * px }}>
                      <div
                        role="button"
                        tabIndex={0}
                        className={`tl-bar tl-${item.status}${point ? ' tl-point' : ''}${editing ? ' is-editing' : ''}${
                          shownEnd && shownEnd < now && item.status !== 'done' ? ' tl-late' : ''
                        }`}
                        style={{ left: diffDays(first, a) * px, width: point ? undefined : Math.max(span * px, 8) }}
                        title={aria}
                        aria-label={aria}
                        onKeyDown={(e) => nudge(e, item)}
                        {...handlers(item, 'move')}
                      >
                        {!point && (
                          <>
                            <span className="tl-h tl-h-start" aria-hidden="true" {...handlers(item, 'start')} />
                            <span className="tl-h tl-h-end" aria-hidden="true" {...handlers(item, 'end')} />
                          </>
                        )}
                      </div>
                      {tip}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

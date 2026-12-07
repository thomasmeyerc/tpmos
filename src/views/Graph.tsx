import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, KindIcon } from '../components/bits';
import { OngoingMark } from '../components/Rating';
import { dateRange, today } from '../lib/dates';
import { layoutMap, mapSummary, taskState, type TaskState } from '../lib/graph';
import { parentOf, progress } from '../lib/tree';
import { KIND_LABEL, RATING_LABEL, STATUS_LABEL, type Item } from '../lib/types';
import { openItem, setScope, useData, useUi } from '../state';

const ROW = 86;
const ROW_GAP = 8;
const GAP = 6;
/** The narrowest a unit of work is drawn; below this the map scrolls sideways instead of squeezing. */
const MIN_UNIT = 34;

const TASK_LABEL: Record<TaskState, string> = {
  done: 'Done',
  active: 'In progress',
  blocked: 'Blocked',
  late: 'Overdue',
  todo: 'Not started',
  ongoing: 'Ongoing',
};

/** The colour band on top of a block: its rating when ongoing, its status otherwise. */
function band(item: Item): string {
  if (item.ongoing) return item.rating ? `mb-ongoing rate-${item.rating}` : 'mb-ongoing mb-unrated';
  return `mb-${item.status}`;
}

function describe(item: Item, now: string): string {
  const parts = [KIND_LABEL[item.kind]];
  if (item.ongoing) parts.push(item.rating ? `ongoing, ${RATING_LABEL[item.rating].toLowerCase()}` : 'ongoing, not rated yet');
  else parts.push(STATUS_LABEL[item.status].toLowerCase());
  const dates = dateRange(item.start, item.end);
  if (dates && !item.ongoing) parts.push(dates.toLowerCase());
  if (item.end && item.end < now && item.status !== 'done' && !item.ongoing) parts.push('past its end date');
  return `${item.title} (${parts.join(', ')})`;
}

/**
 * The pyramid as one picture: the top goal across the top, each row below splitting it into its
 * parts. Wider blocks hold more work. Tasks are the small squares inside each block.
 */
export function Graph({
  showFinished,
  highlight,
}: {
  showFinished: boolean;
  /** With a filter on: what matches (and the path to it) stays clear, the rest fades. */
  highlight: { keep: Set<string>; context: Set<string> } | null;
}) {
  const { ix } = useData();
  const { scopeId, selectedId } = useUi();
  const now = today();
  const layout = useMemo(() => layoutMap(ix, scopeId, showFinished), [ix, scopeId, showFinished]);
  const summary = useMemo(() => mapSummary(layout, now), [layout, now]);
  const frame = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  /**
   * The name shown above a block or task square whose name does not fit. On a Mac it follows the
   * mouse; on iPhone, where nothing hovers, the first tap shows it and a second tap opens the item.
   */
  const [peek, setPeek] = useState<{ id: string; title: string; x: number; y: number; below: boolean } | null>(null);
  const touch = useRef(false);

  const show = (id: string, title: string, el: HTMLElement) => {
    const canvas = el.closest('.map-canvas')!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const below = r.top - canvas.top < 30;
    setPeek({ id, title: title || 'Untitled', x: r.left - canvas.left + r.width / 2, y: below ? r.bottom - canvas.top + 6 : r.top - canvas.top - 6, below });
  };
  /** A block's name needs showing when it is left out or cut short. */
  const hidden = (el: HTMLElement) => {
    const t = el.querySelector<HTMLElement>('.mblock-title');
    return !t || t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1;
  };
  /** On touch, the first tap on something with a hidden name shows it instead of opening. */
  const firstTap = (id: string, title: string, el: HTMLElement, needs: boolean) => {
    if (!touch.current || !needs || peek?.id === id) return false;
    show(id, title, el);
    return true;
  };

  useEffect(() => {
    if (!peek) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.mblock')) setPeek(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [peek]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setFrameWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const unit = Math.max(MIN_UNIT, layout.total ? (frameWidth - 2 * GAP) / layout.total : MIN_UNIT);
  const width = layout.total * unit + 2 * GAP;
  const height = layout.rows * (ROW + ROW_GAP) + GAP;
  const scope = scopeId ? ix.byId.get(scopeId) : undefined;
  const up = scope ? parentOf(ix, scope) : null;

  const stat = (n: number, text: string, tone?: 'bad' | 'warn') =>
    n > 0 && (
      <li className={tone ? `mapstat-${tone}` : undefined}>
        <strong>{n}</strong> {text}
      </li>
    );

  return (
    <>
      <div className="mapbar">
        <ul className="mapstats" aria-label="Summary">
          <li>
            <strong>{summary.open}</strong> open {summary.open === 1 ? 'task' : 'tasks'}
          </li>
          {stat(summary.late, 'overdue', 'bad')}
          {stat(summary.blocked, 'blocked', 'bad')}
          {stat(summary.dueSoon, 'due within a week', 'warn')}
          {stat(summary.ongoing, summary.struggling ? `ongoing, ${summary.struggling} struggling` : 'ongoing')}
        </ul>
        {scope && (
          <button type="button" className="btn btn-small" onClick={() => setScope(up ? up.id : null)}>
            <Icon name="up" size={15} /> Zoom out to {up ? up.title : 'everything'}
          </button>
        )}
      </div>

      <div className="sheet map" ref={frame}>
        <div className="map-canvas" style={{ width, height }}>
          {layout.blocks.map(({ item, depth, x, w, tasks }) => {
            const px = w * unit - GAP;
            const size = px >= 128 ? 'l' : px >= 56 ? 'm' : 's';
            const p = progress(ix, item.id);
            const late = !item.ongoing && item.end && item.end < now && item.status !== 'done';
            const beadsFit = Math.max(0, Math.floor((px - 16) / 12) * 2);
            const shown = tasks.length > beadsFit ? tasks.slice(0, Math.max(0, beadsFit - 1)) : tasks;
            const zoomable =
              item.id !== scopeId && layout.blocks.some((b) => b.depth > depth && b.x >= x && b.x < x + w);
            return (
              <div
                key={item.id}
                className={`mblock mblock-${size} ${band(item)}${item.status === 'done' && !item.ongoing ? ' is-done' : ''}${
                  highlight && !highlight.keep.has(item.id) ? ' is-dim' : ''
                }${
                  selectedId === item.id ? ' is-selected' : ''
                }${item.kind === 'goal' ? ' is-goal' : ''}`}
                style={{ left: GAP + x * unit, top: GAP + depth * (ROW + ROW_GAP), width: px, height: ROW }}
                onDoubleClick={() => zoomable && setScope(item.id)}
                onPointerDown={(e) => (touch.current = e.pointerType !== 'mouse')}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse' && hidden(e.currentTarget)) show(item.id, item.title, e.currentTarget);
                }}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setPeek(null)}
              >
                <button
                  type="button"
                  className="mblock-main"
                  aria-label={describe(item, now)}
                  onClick={(e) => {
                    const block = e.currentTarget.parentElement!;
                    if (!firstTap(item.id, item.title, block, hidden(block))) openItem(item.id);
                  }}
                >
                  <span className="mblock-head">
                    <KindIcon kind={item.kind} size={size === 'l' ? 16 : 14} />
                    {size !== 's' && <span className="mblock-title">{item.title || 'Untitled'}</span>}
                  </span>
                  {size === 'l' && (
                    <span className="mblock-meta">
                      {item.ongoing ? (
                        <span className="mblock-rate">
                          <OngoingMark size={13} />
                          {item.rating ? RATING_LABEL[item.rating] : 'Not rated'}
                        </span>
                      ) : p.total > 0 ? (
                        <span className="mblock-progress">
                          <i>
                            <b style={{ width: `${(p.done / p.total) * 100}%` }} />
                          </i>
                          {p.done}/{p.total}
                        </span>
                      ) : tasks.some((t) => t.ongoing) ? (
                        <span className="mblock-empty">{tasks.filter((t) => t.ongoing).length} ongoing</span>
                      ) : (
                        <span className="mblock-empty">No tasks yet</span>
                      )}
                      {late && <span className="mblock-late">Overdue</span>}
                    </span>
                  )}
                </button>
                {shown.length > 0 && (
                  <span className="beads">
                    {shown.map((t) => {
                      const st = taskState(t, now);
                      return (
                        <button
                          type="button"
                          key={t.id}
                          className={`bead bead-${st}${t.ongoing && t.rating ? ` rate-${t.rating}` : ''}${
                            highlight && !highlight.keep.has(t.id) ? ' is-dim' : ''
                          }`}
                          aria-label={`${t.title}, ${TASK_LABEL[st].toLowerCase()}`}
                          onPointerEnter={(e) => e.pointerType === 'mouse' && show(t.id, t.title, e.currentTarget)}
                          onPointerLeave={(e) => {
                            if (e.pointerType !== 'mouse') return;
                            // Back on the block: its own name again, if it needs one.
                            const block = e.currentTarget.closest<HTMLElement>('.mblock')!;
                            if (hidden(block)) show(item.id, item.title, block);
                            else setPeek(null);
                          }}
                          onClick={(e) => {
                            if (!firstTap(t.id, t.title, e.currentTarget, true)) openItem(t.id);
                          }}
                        />
                      );
                    })}
                    {shown.length < tasks.length && <span className="beads-more">+{tasks.length - shown.length}</span>}
                  </span>
                )}
                {zoomable && size !== 's' && (
                  <button
                    type="button"
                    className="mblock-zoom"
                    aria-label={`Zoom into ${item.title}`}
                    title="Zoom in"
                    onClick={() => setScope(item.id)}
                  >
                    <Icon name="zoom" size={15} />
                  </button>
                )}
              </div>
            );
          })}
          {peek && (
            <div
              className={`mpeek${peek.below ? ' is-below' : ''}`}
              role="tooltip"
              style={{ left: Math.min(Math.max(peek.x, 90), width - 90), top: peek.y }}
            >
              {peek.title}
            </div>
          )}
        </div>
      </div>

      <div className="maplegend">
        <ul className="legend" aria-label="The colour on top of each block">
          <li className="legend-label">Blocks</li>
          {(['todo', 'active', 'blocked', 'done'] as const).map((s) => (
            <li key={s}>
              <i className={`lg-band mb-${s}`} />
              {STATUS_LABEL[s]}
            </li>
          ))}
          <li>
            <i className="lg-band lg-ongoing" />
            Ongoing, coloured by rating
          </li>
        </ul>
        <ul className="legend" aria-label="The squares inside a block are its tasks">
          <li className="legend-label">Tasks</li>
          {(['todo', 'active', 'late', 'blocked', 'done'] as const).map((s) => (
            <li key={s}>
              <i className={`bead bead-${s}`} />
              {TASK_LABEL[s]}
            </li>
          ))}
        </ul>
        <p className="hint">
          Wider blocks hold more open work. Point at a block or square to see its name (on iPhone, tap it once; tap
          again to open). Click a block for its details; use the magnifier, or double-click, to zoom in.
        </p>
      </div>
    </>
  );
}

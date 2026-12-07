import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { layoutStacks, taskState, type StackBlock, type StackLayout } from '../lib/stack';
import { needsAttention } from '../lib/tree';
import { KIND_LABEL, type Kind } from '../lib/types';
import { today } from '../lib/dates';
import { openItem, useData, useUi } from '../state';

/** Rough width of a character of the labels, to decide what fits. */
const CHAR = 6.9;
const GAP = 3;

type Highlight = { keep: Set<string>; context: Set<string> } | null;

/**
 * The pyramid as a triangle of stacked bands, like the app's mark: the goal at the tip, then a
 * band per level, each split into its items and filled from the left as work gets done. Tasks
 * form the base, coloured by how they stand. Each goal at the top gets a pyramid of its own.
 */
export function Stack({ showFinished, highlight }: { showFinished: boolean; highlight: Highlight }) {
  const { ix } = useData();
  const pyramids = useMemo(() => layoutStacks(ix, showFinished), [ix, showFinished]);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="stk" ref={box}>
      {width > 0 &&
        pyramids.map(({ goal, layout }) => <OnePyramid key={goal.id} title={goal.title} layout={layout} width={width} highlight={highlight} />)}
      {pyramids.length > 0 && (
        <ul className="stk-key" aria-label="Colours">
          <li>
            <i className="stk-key-fill" /> Done
          </li>
          <li>
            <i className="stk-key-today" /> Due now
          </li>
          <li>
            <i className="stk-key-active" /> In progress
          </li>
          <li>
            <i className="stk-key-late" /> Late or blocked
          </li>
          <li>
            <i className="stk-key-todo" /> Not started
          </li>
        </ul>
      )}
    </div>
  );
}

function OnePyramid({ title, layout, width, highlight }: { title: string; layout: StackLayout; width: number; highlight: Highlight }) {
  const { selectedId } = useUi();
  const now = today();
  const parentIds = useMemo(() => new Set(layout.blocks.map((b) => b.item.parentId)), [layout]);
  /** Tasks on the base row whose parent sits more than one row up: the parent reaches down to them. */
  const fillers = useMemo(() => {
    const byId = new Map(layout.blocks.map((b) => [b.item.id, b]));
    const out = new Map<string, StackBlock[]>();
    for (const b of layout.blocks) {
      const p = b.item.parentId ? byId.get(b.item.parentId) : undefined;
      if (!p || b.row - p.lastRow <= 1) continue;
      out.set(p.item.id, [...(out.get(p.item.id) ?? []), b]);
    }
    return out;
  }, [layout]);
  /** A task at the base: drawn in its state's colour instead of filling up. */
  const leafTask = (b: StackBlock) => b.item.kind === 'task' && !parentIds.has(b.item.id);
  const [peek, setPeek] = useState<{ id: string; title: string; x: number; y: number } | null>(null);
  const touch = useRef(false);

  // A tap anywhere else puts the name away again.
  useLayoutEffect(() => {
    if (!peek) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.stk-block')) setPeek(null);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [peek]);

  const W = width;
  const narrow = W < 560;
  const h = narrow ? 52 : 62;
  const R = layout.rows;
  const H = R * h + (R - 1) * GAP;
  const tip = Math.max(W * 0.17, narrow ? 112 : 150);
  const widthAt = (y: number) => tip + ((W - tip) * y) / H;
  const xAt = (f: number, y: number) => W / 2 + (f - 0.5) * widthAt(y);
  const top = (row: number) => row * (h + GAP);
  const bottom = (row: number) => row * (h + GAP) + h;

  const poly = (f0: number, f1: number, y0: number, y1: number) =>
    `${xAt(f0, y0)},${y0} ${xAt(f1, y0)},${y0} ${xAt(f1, y1)},${y1} ${xAt(f0, y1)},${y1}`;

  /** What a block's label says, cut to fit; empty when nothing readable fits. */
  const label = (b: StackBlock) => {
    const y = top(b.row) + h / 2;
    const room = (b.f1 - b.f0) * widthAt(y) - 12;
    const t = b.item.title || 'Untitled';
    if (room < 30) return { text: '', room, cut: true };
    const n = Math.floor(room / CHAR);
    return t.length <= n ? { text: t, room, cut: false } : { text: `${t.slice(0, Math.max(2, n - 1)).trimEnd()}…`, room, cut: true };
  };

  // The level each row stands for, for the names in the empty corners.
  const rowKind = (row: number): Kind | null => {
    const counts = new Map<Kind, number>();
    for (const b of layout.blocks) if (b.row === row) counts.set(b.item.kind, (counts.get(b.item.kind) ?? 0) + 1);
    return [...counts].sort((a, c) => c[1] - a[1])[0]?.[0] ?? null;
  };

  const blockClass = (b: StackBlock) => {
    const it = b.item;
    const state = leafTask(b) ? (needsAttention(it, now) && it.status !== 'done' ? 'today' : taskState(it, now)) : 'branch';
    return `stk-block stk-${state}${selectedId === it.id ? ' is-selected' : ''}${highlight && !highlight.keep.has(it.id) ? ' is-dim' : ''}`;
  };

  const open = (b: StackBlock) => openItem(b.item.id);
  const showPeek = (b: StackBlock) => {
    const y = top(b.row);
    setPeek({ id: b.item.id, title: b.item.title || 'Untitled', x: xAt((b.f0 + b.f1) / 2, y), y });
  };

  return (
        <div className="stk-canvas" style={{ height: H }}>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="stk-svg" role="group" aria-label={`Pyramid for ${title || 'untitled goal'}`}>
            {Array.from({ length: R }, (_, r) => {
              const kind = rowKind(r);
              const y = top(r) + h / 2;
              const corner = (W - widthAt(y)) / 2;
              if (!kind || corner < 84) return null;
              return (
                <text key={`l${r}`} className="stk-level" x={4} y={y} dominantBaseline="middle">
                  {r === 0 && kind === 'goal' ? KIND_LABEL.goal : KIND_LABEL[kind]}
                </text>
              );
            })}
            {layout.blocks.map((b) => {
              const y0 = top(b.row);
              const y1 = bottom(b.lastRow);
              const l = label(b);
              const branch = !leafTask(b);
              const pct = Math.round(b.done * 100);
              const midY = y0 + h / 2;
              const key = (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  open(b);
                }
              };
              return (
                <g
                  key={b.item.id}
                  className={blockClass(b)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${KIND_LABEL[b.item.kind]} ${b.item.title}${branch ? `, ${pct}% done` : ''}`}
                  data-id={b.item.id}
                  onPointerDown={(e) => (touch.current = e.pointerType !== 'mouse')}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && l.cut && showPeek(b)}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && setPeek(null)}
                  onClick={() => {
                    // On a phone the first tap on a block whose name does not fit shows the name.
                    if (touch.current && l.cut && peek?.id !== b.item.id) showPeek(b);
                    else {
                      setPeek(null);
                      open(b);
                    }
                  }}
                  onKeyDown={key}
                >
                  <polygon className="stk-base" points={poly(b.f0, b.f1, y0, y1)} />
                  {/* Under a task that hangs from higher up, this item's colour reaches down to it. */}
                  {(fillers.get(b.item.id) ?? []).map((c) => (
                    <polygon key={c.item.id} className="stk-base stk-reach" points={poly(c.f0, c.f1, y1 - 2, top(R - 1) - GAP)} />
                  ))}
                  {branch && b.done > 0 && <polygon className="stk-fill" points={poly(b.f0, b.f0 + (b.f1 - b.f0) * b.done, y0, y1)} />}
                  <polygon className="stk-edge" points={poly(b.f0, b.f1, y0, y1)} />
                  {l.text && (
                    <text className="stk-label" x={xAt((b.f0 + b.f1) / 2, midY)} y={branch && h >= 50 && l.room > 40 ? midY - 7 : midY} textAnchor="middle" dominantBaseline="middle">
                      {l.text}
                    </text>
                  )}
                  {l.text && branch && h >= 50 && l.room > 40 && (
                    <text className="stk-pct" x={xAt((b.f0 + b.f1) / 2, midY)} y={midY + 10} textAnchor="middle" dominantBaseline="middle">
                      {b.total ? `${pct}%` : '–'}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {peek && (
            <div className="stk-peek" style={{ left: peek.x, top: peek.y - 6 }} role="status">
              {peek.title}
            </div>
          )}
        </div>
  );
}

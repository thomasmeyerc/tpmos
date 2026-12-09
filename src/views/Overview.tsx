import { useMemo } from 'react';
import { KindIcon } from '../components/bits';
import { RatingBadge } from '../components/Rating';
import { HEALTH_LABEL, health, isEmpty, overview, summary, type Branch, type Breakdown, type Health } from '../lib/overview';
import { isHabit } from '../lib/tree';
import { KIND_LABEL, type Item } from '../lib/types';
import { today } from '../lib/dates';
import { openItem, useData, useUi } from '../state';

type Highlight = { keep: Set<string>; context: Set<string> } | null;

/** Left to right: finished, moving, needs a look, waiting. */
const BAR_ORDER: Health[] = ['done', 'active', 'today', 'late', 'todo'];

/**
 * The pyramid as an overview: each goal with its objectives as cards, everything under an
 * objective nested inside its card, and every task as a dot in the colour of how it stands.
 * Each bar is split the same way, so how a branch is going shows at a glance, at every level.
 */
export function Overview({ showFinished, highlight }: { showFinished: boolean; highlight: Highlight }) {
  const { ix } = useData();
  const now = today();
  const goals = useMemo(() => overview(ix, showFinished, now), [ix, showFinished, now]);
  const dim = (id: string) => (highlight && !highlight.keep.has(id) ? ' is-dim' : '');

  return (
    <div className="ov">
      {goals.map((g) => (
        <section key={g.item.id} className="ov-goal" aria-label={`Overview of ${g.item.title || 'untitled goal'}`}>
          <Head branch={g} level="goal" dim={dim} />
          {g.tasks.length > 0 && <Dots tasks={g.tasks} now={now} dim={dim} />}
          {g.branches.length > 0 ? (
            <div className="ov-grid">
              {g.branches.map((b) => (
                <article key={b.item.id} className="ov-card">
                  <Head branch={b} level="card" dim={dim} />
                  {b.tasks.length > 0 && <Dots tasks={b.tasks} now={now} dim={dim} />}
                  {b.branches.length > 0 && <Tree branches={b.branches} now={now} dim={dim} />}
                </article>
              ))}
            </div>
          ) : (
            g.tasks.length === 0 && <p className="ov-empty">Nothing under {g.item.title || 'this goal'} yet. Use “New item” to add an objective.</p>
          )}
        </section>
      ))}
      {goals.length > 0 && (
        <ul className="ov-key" aria-label="Colours">
          {BAR_ORDER.map((h) => (
            <li key={h}>
              <i className={`ov-h-${h}`} /> {HEALTH_LABEL[h]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const pct = (b: Breakdown) => (b.total ? `${Math.round((b.done / b.total) * 100)}%` : '–');

/** The title, the share done and the split bar of a goal or an objective. */
function Head({ branch, level, dim }: { branch: Branch; level: 'goal' | 'card'; dim: (id: string) => string }) {
  const { selectedId } = useUi();
  const { item, breakdown: b } = branch;
  return (
    <div className={`ov-head ov-head-${level}${selectedId === item.id ? ' is-selected' : ''}${dim(item.id)}`}>
      <button type="button" className="ov-head-btn" onClick={() => openItem(item.id)}>
        {level === 'goal' ? <span className="ov-eyebrow">{KIND_LABEL.goal}</span> : <KindIcon kind={item.kind} size={16} />}
        <span className="ov-head-title">{item.title || 'Untitled'}</span>
        {item.ongoing ? <RatingBadge item={item} /> : <span className="ov-pct">{pct(b)}</span>}
      </button>
      <SplitBar b={b} />
      <p className="ov-sum">{summary(b)}</p>
    </div>
  );
}

/** The levels inside an objective, each with its own bar and its tasks as dots. */
function Tree({ branches, now, dim }: { branches: Branch[]; now: string; dim: (id: string) => string }) {
  const { selectedId } = useUi();
  return (
    <ul className="ov-tree">
      {branches.map(({ item, breakdown: b, tasks, branches: below }) => (
        <li key={item.id} className="ov-node">
          <button
            type="button"
            className={`ov-row${selectedId === item.id ? ' is-selected' : ''}${dim(item.id)}`}
            onClick={() => openItem(item.id)}
            title={summary(b)}
          >
            <KindIcon kind={item.kind} size={15} />
            <span className="ov-row-title">{item.title || 'Untitled'}</span>
            {item.ongoing ? (
              <RatingBadge item={item} />
            ) : (
              <span className="ov-row-count">{isEmpty(b) ? 'Empty' : `${b.done}/${b.total}`}</span>
            )}
            {!isEmpty(b) && <SplitBar b={b} small />}
          </button>
          {tasks.length > 0 && <Dots tasks={tasks} now={now} dim={dim} />}
          {below.length > 0 && <Tree branches={below} now={now} dim={dim} />}
        </li>
      ))}
    </ul>
  );
}

/** A bar split into done, in progress, due now, late or blocked, and not started. */
function SplitBar({ b, small = false }: { b: Breakdown; small?: boolean }) {
  const said = BAR_ORDER.filter((h) => b[h]).map((h) => `${b[h]} ${HEALTH_LABEL[h].toLowerCase()}`);
  return (
    <span className={`ov-bar${small ? ' ov-bar-small' : ''}`} role="img" aria-label={b.total ? said.join(', ') : 'Nothing below it yet'}>
      {BAR_ORDER.map((h) => (b[h] ? <i key={h} className={`ov-h-${h}`} style={{ flexGrow: b[h] }} /> : null))}
    </span>
  );
}

/** The tasks right under an item, one dot each, coloured by how they stand. Habits are round. */
function Dots({ tasks, now, dim }: { tasks: Item[]; now: string; dim: (id: string) => string }) {
  const { selectedId } = useUi();
  return (
    <div className="ov-dots">
      {tasks.map((t) => {
        const h = health(t, now);
        const name = `${t.title || 'Untitled'}: ${HEALTH_LABEL[h]}`;
        return (
          <button
            type="button"
            key={t.id}
            className={`ov-dot ov-h-${h}${isHabit(t) ? ' is-habit' : ''}${selectedId === t.id ? ' is-selected' : ''}${dim(t.id)}`}
            aria-label={name}
            title={name}
            onClick={() => openItem(t.id)}
          />
        );
      })}
    </div>
  );
}

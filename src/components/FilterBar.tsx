import { useState, type ReactNode } from 'react';
import { activeCount, isFiltering, type DateKey, type ItemFilter, type SortKey, type StateKey } from '../lib/filter';
import { KINDS, KIND_LABEL, RATINGS, RATING_LABEL, STATUS_LABEL, type Kind } from '../lib/types';
import { clearFilter, deleteSavedFilter, saveFilter, setFilter, useFilter, useUi } from '../state';
import { Icon, KindIcon } from './bits';
import { Popover } from './Menus';

export type FilterGroup = 'kind' | 'state' | 'dates' | 'rating' | 'other';

const STATES: StateKey[] = ['todo', 'active', 'blocked', 'done', 'dropped', 'ongoing'];
const STATE_LABEL: Record<StateKey, string> = { ...STATUS_LABEL, ongoing: 'Ongoing' };

const DATES: { key: DateKey; label: string }[] = [
  { key: 'any', label: 'Any time' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Due or planned today' },
  { key: 'week', label: 'Due within 7 days' },
  { key: 'month', label: 'Due this month' },
  { key: 'later', label: 'Due after this month' },
  { key: 'dated', label: 'Has dates' },
  { key: 'none', label: 'No dates' },
];
const DATE_LABEL = Object.fromEntries(DATES.map((d) => [d.key, d.label])) as Record<DateKey, string>;

const SORT_LABEL: Record<SortKey, string> = {
  manual: 'Pyramid order',
  title: 'Name',
  end: 'Due or end date',
  start: 'Start date',
  planned: 'Planned day',
  status: 'Status',
  kind: 'Level',
  created: 'Date added',
  updated: 'Last changed',
  progress: 'Progress',
  rating: 'Rating',
};

/** What "up" and "down" mean for each sort, in words. */
const DIRECTION: Record<SortKey, [string, string]> = {
  manual: ['', ''],
  title: ['A to Z', 'Z to A'],
  end: ['Earliest first', 'Latest first'],
  start: ['Earliest first', 'Latest first'],
  planned: ['Earliest first', 'Latest first'],
  status: ['Blocked first', 'Finished first'],
  kind: ['Highest level first', 'Tasks first'],
  created: ['Oldest first', 'Newest first'],
  updated: ['Oldest first', 'Newest first'],
  progress: ['Least done first', 'Most done first'],
  rating: ['Struggling first', 'Excellent first'],
};

/** Sorts where the newest or highest first is the natural start. */
const STARTS_DESCENDING: SortKey[] = ['created', 'updated', 'progress'];

function same(a: ItemFilter, b: ItemFilter) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function toggle<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`fchip${on ? ' is-on' : ''}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * Search, filter and sort for a list, the same on every screen. Conditions combine (all must be
 * true); within a group, any of the chosen values counts. A filter can be saved under a name.
 */
export function FilterBar({
  viewKey,
  groups,
  sorts,
  manualLabel,
  shown,
  total,
  placeholder = 'Search',
}: {
  viewKey: string;
  groups: FilterGroup[];
  sorts: SortKey[];
  /** What the default order is called on this screen. */
  manualLabel?: string;
  shown?: number;
  total?: number;
  placeholder?: string;
}) {
  const f = useFilter(viewKey);
  const { saved } = useUi();
  const mine = saved[viewKey] ?? [];
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const set = (patch: Partial<ItemFilter>) => setFilter(viewKey, patch);
  const count = activeCount(f);
  const sortName = (k: SortKey) => (k === 'manual' ? manualLabel ?? SORT_LABEL.manual : SORT_LABEL[k]);

  // The conditions that are on, each with a way to remove it.
  const active: { label: ReactNode; clear: () => void }[] = [];
  if (f.kinds.length) active.push({ label: `Level: ${f.kinds.map((k) => KIND_LABEL[k]).join(', ')}`, clear: () => set({ kinds: [] }) });
  if (f.states.length) active.push({ label: `Status: ${f.states.map((s) => STATE_LABEL[s]).join(', ')}`, clear: () => set({ states: [] }) });
  if (f.dates !== 'any') active.push({ label: DATE_LABEL[f.dates], clear: () => set({ dates: 'any' }) });
  if (f.ratings.length) active.push({ label: `Rating: ${f.ratings.map((r) => RATING_LABEL[r]).join(', ')}`, clear: () => set({ ratings: [] }) });
  if (f.checkIn) active.push({ label: 'Needs a check-in', clear: () => set({ checkIn: false }) });
  if (f.repeating) active.push({ label: 'Repeating', clear: () => set({ repeating: false }) });
  if (f.withNotes) active.push({ label: 'Has notes', clear: () => set({ withNotes: false }) });
  if (f.measured) active.push({ label: 'Has measures', clear: () => set({ measured: false }) });

  return (
    <div className="fbar">
      <div className="fbar-row">
        <label className="fsearch">
          <Icon name="search" size={16} />
          <input
            value={f.text}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(e) => set({ text: e.target.value })}
            onKeyDown={(e) => e.key === 'Escape' && set({ text: '' })}
          />
          {f.text && (
            <button type="button" className="fsearch-clear" aria-label="Clear search" onClick={() => set({ text: '' })}>
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
        <button
          type="button"
          className={`btn fbtn${count ? ' is-on' : ''}`}
          aria-haspopup="dialog"
          onClick={(e) => setFilterAnchor(filterAnchor ? null : e.currentTarget)}
        >
          <Icon name="filter" size={16} /> Filter
          {count > 0 && <span className="fcount">{count}</span>}
        </button>
        {sorts.length > 1 && (
          <button
            type="button"
            className={`btn fbtn${f.sort !== 'manual' ? ' is-on' : ''}`}
            aria-haspopup="menu"
            onClick={(e) => setSortAnchor(sortAnchor ? null : e.currentTarget)}
          >
            <Icon name="sort" size={16} />
            <span className="fbtn-label">
              {sortName(f.sort)}
              {f.sort !== 'manual' && <small>{DIRECTION[f.sort][f.desc ? 1 : 0]}</small>}
            </span>
          </button>
        )}
        {mine.map((s) => (
          <span key={s.id} className={`fsaved${same(s.filter, f) ? ' is-on' : ''}`}>
            <button type="button" onClick={() => setFilter(viewKey, s.filter)} title={`Use the saved filter “${s.name}”`}>
              <Icon name="pin" size={13} />
              {s.name}
            </button>
            <button type="button" className="fsaved-x" aria-label={`Delete the saved filter ${s.name}`} onClick={() => deleteSavedFilter(viewKey, s.id)}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
      </div>

      {(active.length > 0 || f.text) && (
        <div className="fbar-active">
          {active.map((a, i) => (
            <span key={i} className="factive">
              {a.label}
              <button type="button" aria-label="Remove this condition" onClick={a.clear}>
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          {shown !== undefined && total !== undefined && (
            <span className="fresult">
              {shown} of {total} shown
            </span>
          )}
          <button type="button" className="link" onClick={() => clearFilter(viewKey)}>
            Clear all
          </button>
        </div>
      )}

      {filterAnchor && (
        <Popover anchor={filterAnchor} label="Filter" role="dialog" onClose={() => setFilterAnchor(null)}>
          <div className="fpanel">
            {groups.includes('kind') && (
              <fieldset>
                <legend>Level</legend>
                {KINDS.map((k: Kind) => (
                  <Chip key={k} on={f.kinds.includes(k)} onClick={() => set({ kinds: toggle(f.kinds, k) })}>
                    <KindIcon kind={k} size={14} />
                    {KIND_LABEL[k]}
                  </Chip>
                ))}
              </fieldset>
            )}
            {groups.includes('state') && (
              <fieldset>
                <legend>Status</legend>
                {STATES.map((s) => (
                  <Chip key={s} on={f.states.includes(s)} onClick={() => set({ states: toggle(f.states, s) })}>
                    {s === 'ongoing' ? <Icon name="ongoing" size={14} /> : <i className={`fdot fdot-${s}`} />}
                    {STATE_LABEL[s]}
                  </Chip>
                ))}
              </fieldset>
            )}
            {groups.includes('dates') && (
              <fieldset>
                <legend>Dates</legend>
                {DATES.map((d) => (
                  <Chip key={d.key} on={f.dates === d.key} onClick={() => set({ dates: d.key })}>
                    {d.label}
                  </Chip>
                ))}
              </fieldset>
            )}
            {groups.includes('rating') && (
              <fieldset>
                <legend>Ongoing items</legend>
                {RATINGS.map((r) => (
                  <Chip key={r} on={f.ratings.includes(r)} onClick={() => set({ ratings: toggle(f.ratings, r) })}>
                    <i className={`fdot rate-${r}`} style={{ background: 'var(--r)' }} />
                    {RATING_LABEL[r]}
                  </Chip>
                ))}
                <Chip on={f.checkIn} onClick={() => set({ checkIn: !f.checkIn })}>
                  Needs a check-in
                </Chip>
              </fieldset>
            )}
            {groups.includes('other') && (
              <fieldset>
                <legend>Other</legend>
                <Chip on={f.repeating} onClick={() => set({ repeating: !f.repeating })}>
                  <Icon name="repeat" size={14} /> Repeating
                </Chip>
                <Chip on={f.withNotes} onClick={() => set({ withNotes: !f.withNotes })}>
                  <Icon name="notes" size={14} /> Has notes
                </Chip>
                <Chip on={!!f.measured} onClick={() => set({ measured: !f.measured })}>
                  <Icon name="gauge" size={14} /> Has measures
                </Chip>
              </fieldset>
            )}
            <div className="fpanel-foot">
              {naming === null ? (
                <>
                  <button type="button" className="btn btn-small" disabled={!isFiltering(f)} onClick={() => clearFilter(viewKey)}>
                    Clear all
                  </button>
                  <button type="button" className="btn btn-small" disabled={!isFiltering(f) && f.sort === 'manual'} onClick={() => setNaming('')}>
                    <Icon name="pin" size={14} /> Save this filter
                  </button>
                </>
              ) : (
                <form
                  className="fsave"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!naming.trim()) return;
                    saveFilter(viewKey, naming);
                    setNaming(null);
                  }}
                >
                  <input
                    className="field"
                    autoFocus
                    value={naming}
                    placeholder="Name, for example “Overdue at work”"
                    aria-label="Name of the saved filter"
                    maxLength={30}
                    onChange={(e) => setNaming(e.target.value)}
                  />
                  <button type="submit" className="btn btn-small btn-primary" disabled={!naming.trim()}>
                    Save
                  </button>
                </form>
              )}
            </div>
          </div>
        </Popover>
      )}

      {sortAnchor && (
        <Popover anchor={sortAnchor} label="Sort" onClose={() => setSortAnchor(null)}>
          <div className="menu-head">Sort by</div>
          {sorts.map((k) => (
            <button
              type="button"
              key={k}
              role="menuitemradio"
              aria-checked={f.sort === k}
              className={`menu-opt menu-opt-tight${f.sort === k ? ' is-on' : ''}`}
              onClick={() => set({ sort: k, desc: k === f.sort ? f.desc : STARTS_DESCENDING.includes(k) })}
            >
              <span className="menu-text">
                <strong>{sortName(k)}</strong>
              </span>
              {f.sort === k && <Icon name="check" size={16} />}
            </button>
          ))}
          {f.sort !== 'manual' && (
            <div className="seg seg-small fdir" role="radiogroup" aria-label="Direction">
              {DIRECTION[f.sort].map((label, i) => (
                <button
                  type="button"
                  key={label}
                  role="radio"
                  aria-checked={f.desc === (i === 1)}
                  className={`seg-btn${f.desc === (i === 1) ? ' is-on' : ''}`}
                  onClick={() => set({ desc: i === 1 })}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}

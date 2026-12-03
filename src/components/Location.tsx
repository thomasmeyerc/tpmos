import { useEffect, useMemo, useRef, useState } from 'react';
import { childrenOf, isOpen, pathOf, roots } from '../lib/tree';
import { KIND_LABEL, type Item } from '../lib/types';
import { go, openItem, setScope, useData, useUi } from '../state';
import { Icon, KindIcon } from './bits';
import { Popover } from './Menus';

/** Opens the Jump to search from anywhere; the app shell shows it. */
export const openJump = () => window.dispatchEvent(new Event('tpmos:jump'));

const branches = (list: Item[]) => list.filter((i) => i.kind !== 'task' && i.status !== 'dropped');

/**
 * Where you are in the pyramid, always. Each step is a way back up; the arrow after a step lists
 * what is below it, to move sideways or deeper in one click.
 */
export function LocationBar() {
  const { ix } = useData();
  const { scopeId } = useUi();
  const [menu, setMenu] = useState<{ id: string | null; anchor: HTMLElement } | null>(null);
  const path = scopeId ? pathOf(ix, scopeId) : [];
  const line = useRef<HTMLDivElement>(null);

  // On a narrow screen the path is one line that scrolls; show its end, where you are.
  useEffect(() => {
    const el = line.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [scopeId]);
  const below = (id: string | null) => branches(id ? childrenOf(ix, id) : roots(ix));

  const step = (id: string | null, label: string, current: boolean, kind?: Item['kind']) => (
    <span className="loc-step" key={id ?? 'all'}>
      {current ? (
        <strong aria-current="location">
          {kind ? <KindIcon kind={kind} size={14} /> : <Icon name="pyramid" size={14} />}
          {label}
        </strong>
      ) : (
        <button type="button" onClick={() => setScope(id)} title={`Go to ${label}`}>
          {kind ? <KindIcon kind={kind} size={14} /> : <Icon name="pyramid" size={14} />}
          {label}
        </button>
      )}
      {below(id).length > 0 && (
        <button
          type="button"
          className="loc-more"
          aria-label={`What is below ${label}`}
          aria-haspopup="menu"
          onClick={(e) => setMenu({ id, anchor: e.currentTarget })}
        >
          <Icon name="chevron" size={14} />
        </button>
      )}
    </span>
  );

  return (
    <nav className={`loc${path.length === 0 ? ' loc-top' : ''}`} aria-label="Where you are in the pyramid">
      <div className="loc-path" ref={line}>
        {/* "Everything" is only said at the top; inside a branch it is implicit. */}
        {path.length === 0 && step(null, 'Everything', true)}
        {path.map((p, i) => step(p.id, p.title, i === path.length - 1, p.kind))}
      </div>
      <button type="button" className="loc-jump" onClick={openJump} aria-keyshortcuts="Meta+K Control+K">
        <Icon name="search" size={15} />
        <span>Jump to</span>
        <kbd>⌘K</kbd>
      </button>

      {menu && (
        <Popover anchor={menu.anchor} label="Go to" onClose={() => setMenu(null)}>
          <div className="menu-head">Below {menu.id ? ix.byId.get(menu.id)?.title : 'everything'}</div>
          {below(menu.id).map((c) => (
            <button
              type="button"
              key={c.id}
              role="menuitem"
              className={`menu-opt${c.id === scopeId ? ' is-on' : ''}${isOpen(c) || c.ongoing ? '' : ' is-muted'}`}
              onClick={() => {
                setScope(c.id);
                setMenu(null);
              }}
            >
              <KindIcon kind={c.kind} size={18} />
              <span className="menu-text">
                <strong>{c.title}</strong>
                <small>
                  {KIND_LABEL[c.kind]}
                  {branches(childrenOf(ix, c.id)).length ? `, ${branches(childrenOf(ix, c.id)).length} below` : ''}
                </small>
              </span>
            </button>
          ))}
        </Popover>
      )}
    </nav>
  );
}

/**
 * Find anything in the pyramid by name. A branch becomes the focus; a task opens.
 * Up and down arrows move through the results, Enter goes.
 */
export function JumpDialog({ onClose }: { onClose: () => void }) {
  const { ix } = useData();
  const { view } = useUi();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => input.current?.focus(), []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = [...ix.byId.values()].filter((i) => i.status !== 'dropped');
    const hits = q ? all.filter((i) => i.title.toLowerCase().includes(q)) : [];
    // Branches first, then names that start with the search, then shorter paths.
    return hits
      .map((i) => ({ item: i, path: pathOf(ix, i.id) }))
      .sort(
        (a, b) =>
          Number(a.item.kind === 'task') - Number(b.item.kind === 'task') ||
          Number(!a.item.title.toLowerCase().startsWith(q)) - Number(!b.item.title.toLowerCase().startsWith(q)) ||
          a.path.length - b.path.length,
      )
      .slice(0, 30);
  }, [ix, query]);

  // Without a search, offer the branches as a quick list.
  const shortcuts = useMemo(
    () =>
      query.trim()
        ? []
        : [...ix.byId.values()]
            .filter((i) => i.kind !== 'task' && i.status !== 'dropped' && (i.pinned || pathOf(ix, i.id).length <= 3))
            .map((i) => ({ item: i, path: pathOf(ix, i.id) }))
            .sort((a, b) => Number(b.item.pinned) - Number(a.item.pinned) || a.path.length - b.path.length)
            .slice(0, 12),
    [ix, query],
  );
  const shown = query.trim() ? results : shortcuts;

  const choose = (item: Item) => {
    if (item.kind === 'task') openItem(item.id);
    else {
      setScope(item.id);
      // Screens that do not follow the focus switch to the pyramid, so the jump is visible.
      if (view === 'notes' || view === 'inbox' || view === 'settings' || view === 'about') go('pyramid');
    }
    onClose();
  };

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal jump" role="dialog" aria-label="Jump to" onClick={(e) => e.stopPropagation()}>
        <div className="jump-search">
          <Icon name="search" size={18} />
          <input
            ref={input}
            value={query}
            placeholder="Jump to a goal, area, objective, initiative or task"
            aria-label="Search the pyramid"
            role="combobox"
            aria-expanded="true"
            aria-controls="jump-results"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(shown.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter' && shown[active]) choose(shown[active].item);
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="modal-list jump-list" id="jump-results" role="listbox" ref={list}>
          {!query.trim() && <div className="menu-head">Branches</div>}
          {shown.map(({ item, path }, i) => (
            <button
              type="button"
              key={item.id}
              role="option"
              aria-selected={i === active}
              className={`jump-opt${i === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(item)}
            >
              <KindIcon kind={item.kind} />
              <span className="menu-text">
                <strong>{item.title}</strong>
                <small>{path.length > 1 ? path.slice(0, -1).map((p) => p.title).join(' › ') : 'Top of the pyramid'}</small>
              </span>
              <span className="jump-action">{item.kind === 'task' ? 'Open' : 'Go to'}</span>
            </button>
          ))}
          {query.trim() && shown.length === 0 && <p className="hint pad">Nothing in the pyramid is called “{query}”.</p>}
        </div>
      </div>
    </div>
  );
}

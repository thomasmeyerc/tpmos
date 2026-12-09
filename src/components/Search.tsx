import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pathOf } from '../lib/tree';
import type { Item } from '../lib/types';
import { openItem, useData } from '../state';
import { Icon, KindIcon } from './bits';

/** Opens the search from anywhere; the app shell shows it. */
export const openSearch = () => window.dispatchEvent(new Event('tpmos:search'));

/** Find anything in the pyramid by name and open it. Up and down arrows move through the results, Enter opens. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const { ix } = useData();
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

  // Without a search, offer the levels near the top as a quick list.
  const shortcuts = useMemo(
    () =>
      query.trim()
        ? []
        : [...ix.byId.values()]
            .filter((i) => i.kind !== 'task' && i.status !== 'dropped' && pathOf(ix, i.id).length <= 3)
            .map((i) => ({ item: i, path: pathOf(ix, i.id) }))
            .sort((a, b) => a.path.length - b.path.length)
            .slice(0, 12),
    [ix, query],
  );
  const shown = query.trim() ? results : shortcuts;

  const choose = (item: Item) => {
    openItem(item.id);
    onClose();
  };

  useEffect(() => {
    list.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return createPortal(
      <div className="modal-back" onClick={onClose}>
        <div className="modal jump" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
          <div className="jump-search">
            <Icon name="search" size={18} />
            <input
              ref={input}
              value={query}
              placeholder="Search the pyramid"
              aria-label="Search the pyramid"
              role="combobox"
              aria-expanded="true"
              aria-controls="jump-results"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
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
            {!query.trim() && <div className="menu-head">Near the top</div>}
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
                <span className="jump-action">Open</span>
              </button>
            ))}
            {query.trim() && shown.length === 0 && <p className="hint pad">Nothing in the pyramid is called “{query}”.</p>}
          </div>
        </div>
      </div>,
    document.body,
  );
}

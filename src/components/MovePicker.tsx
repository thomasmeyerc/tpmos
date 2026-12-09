import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isUnder, pathOf, visibleRows } from '../lib/tree';
import type { Item } from '../lib/types';
import { store, useData } from '../state';
import { Icon, KindIcon } from './bits';

/** Choose where in the pyramid an item belongs. */
export function MovePicker({ item, onClose }: { item: Item; onClose: () => void }) {
  const { ix } = useData();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleRows(ix, () => true, (i) => i.kind !== 'task')
      .filter((r) => !isUnder(ix, r.item, item.id))
      .filter((r) => !q || pathOf(ix, r.item.id).some((p) => p.title.toLowerCase().includes(q)));
  }, [ix, item.id, query]);

  const choose = (parentId: string | null) => {
    store.moveItem(item.id, parentId);
    onClose();
  };

  return createPortal(
      <div className="modal-back" onClick={onClose}>
        <div className="modal" role="dialog" aria-label={`Move ${item.title}`} onClick={(e) => e.stopPropagation()}>
          <header className="modal-head">
            <h2>Move “{item.title}” under</h2>
            <button type="button" className="iconbtn" aria-label="Cancel" onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
          <input
            ref={input}
            className="field"
            placeholder="Search the pyramid"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
          />
          <div className="modal-list">
            {rows.map((r) => (
              <button
                type="button"
                key={r.item.id}
                className={`pick${r.item.id === item.parentId ? ' is-current' : ''}`}
                style={{ paddingLeft: 12 + r.depth * 18 }}
                onClick={() => choose(r.item.id)}
              >
                <KindIcon kind={r.item.kind} />
                <span>{r.item.title}</span>
                {r.item.id === item.parentId && <em>Here now</em>}
              </button>
            ))}
            {rows.length === 0 && <p className="hint">Nothing in the pyramid matches “{query}”.</p>}
          </div>
          {item.kind !== 'goal' && item.parentId !== null && (
            <button type="button" className="btn" onClick={() => choose(null)}>
              Take it out of the pyramid
            </button>
          )}
        </div>
      </div>,
    document.body,
  );
}

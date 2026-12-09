import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { pathOf, roots, visibleRows } from '../lib/tree';
import { KINDS, KIND_LABEL, parentKinds, type Item, type Kind } from '../lib/types';
import { store, useData } from '../state';
import { Icon, KindIcon } from './bits';
import { articleFor } from './Menus';

/** null = top of the pyramid (goals) or not placed yet (anything else). */
type Place = string | null;

/**
 * Create an item of any type and choose where it goes. Used by the + in the Pyramid view and
 * to turn a line of a note into an item.
 */
export function NewItemDialog({
  heading = 'New item',
  initialTitle = '',
  initialKind,
  confirm = 'Create',
  onCreated,
  onClose,
}: {
  heading?: string;
  initialTitle?: string;
  initialKind?: Kind;
  confirm?: string;
  onCreated?: (item: Item) => void;
  onClose: () => void;
}) {
  const { ix } = useData();
  // There is one goal, at the top; new items go below it unless there is none yet.
  const tops = roots(ix);
  const top = tops.length === 1 ? tops[0] : undefined;
  const [kind, setKind] = useState<Kind>(
    initialKind ?? (top ? 'objective' : 'goal'),
  );
  const [title, setTitle] = useState(initialTitle);
  const [query, setQuery] = useState('');
  const fitsFor = (k: Kind, p: Item) => parentKinds(k).includes(p.kind);
  const fits = (p: Item) => fitsFor(kind, p);
  const defaultPlace = (k: Kind): Place => (top && fitsFor(k, top) ? top.id : null);
  const [place, setPlace] = useState<Place>(() => defaultPlace(kind));
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  /** A new type may not fit where it was going to be placed; then it goes to its usual place. */
  const chooseKind = (k: Kind) => {
    setKind(k);
    const p = place ? ix.byId.get(place) : null;
    if (place && (!p || !fitsFor(k, p))) setPlace(defaultPlace(k));
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleRows(ix, () => true, (i) => i.kind !== 'task')
      .filter((r) => fits(r.item))
      .filter((r) => !q || pathOf(ix, r.item.id).some((p) => p.title.toLowerCase().includes(q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ix, kind, query]);

  const create = () => {
    const clean = title.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const item = store.createItem({ title: clean, parentId: place, kind });
    onCreated?.(item);
    onClose();
  };

  const nowhere = kind === 'goal' ? 'At the top of the pyramid' : 'Not placed yet';

  return createPortal(
      <div className="modal-back" onClick={onClose}>
        <form
          className="modal newitem"
          role="dialog"
          aria-label={heading}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <header className="modal-head">
            <h2>{heading}</h2>
            <button type="button" className="iconbtn" aria-label="Cancel" onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
  
          <div className="kindpick" role="radiogroup" aria-label="Type">
            {KINDS.map((k) => (
              <button
                type="button"
                key={k}
                role="radio"
                aria-checked={kind === k}
                aria-label={KIND_LABEL[k]}
                className={`kindpick-opt${kind === k ? ' is-on' : ''}`}
                onClick={() => chooseKind(k)}
              >
                <KindIcon kind={k} size={20} />
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
  
          <input
            ref={input}
            className="field"
            value={title}
            placeholder={`Name of the ${KIND_LABEL[kind].toLowerCase()}`}
            aria-label="Name"
            onChange={(e) => setTitle(e.target.value)}
          />
  
          <div className="group-label">Place it</div>
          {rows.length > 6 && (
            <input className="field" placeholder="Search the pyramid" value={query} onChange={(e) => setQuery(e.target.value)} />
          )}
          <div className="modal-list" role="radiogroup" aria-label="Place it">
            <button
              type="button"
              role="radio"
              aria-checked={place === null}
              className={`pick${place === null ? ' is-current' : ''}`}
              onClick={() => setPlace(null)}
            >
              <Icon name={kind === 'goal' ? 'pyramid' : 'inbox'} size={18} />
              <span>{nowhere}</span>
              {place === null && <Icon name="check" size={16} />}
            </button>
            {rows.map((r) => (
              <button
                type="button"
                key={r.item.id}
                role="radio"
                aria-checked={place === r.item.id}
                className={`pick${place === r.item.id ? ' is-current' : ''}`}
                style={{ paddingLeft: 12 + r.depth * 16 }}
                onClick={() => setPlace(r.item.id)}
              >
                <KindIcon kind={r.item.kind} />
                <span>{r.item.title}</span>
                {place === r.item.id && <Icon name="check" size={16} />}
              </button>
            ))}
            {rows.length === 0 && kind !== 'goal' && (
              <p className="hint">
                There is nothing in the pyramid {articleFor(kind)} {KIND_LABEL[kind].toLowerCase()} can go under yet.
              </p>
            )}
          </div>
  
          <div className="btnrow modal-foot">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
              {confirm}
            </button>
          </div>
        </form>
      </div>,
    document.body,
  );
}

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { kindBlocked } from '../lib/store';
import { parentOf } from '../lib/tree';
import { KINDS, KIND_HINT, KIND_LABEL, childKinds, parentKinds, type Item, type Kind } from '../lib/types';
import { store, useData } from '../state';
import { Icon, KindIcon } from './bits';

/**
 * A small menu that opens next to the button that opened it. It stays inside the window,
 * and closes on Escape, on a click outside it, or once a choice is made.
 */
export function Popover({
  anchor,
  label,
  onClose,
  children,
  role = 'menu',
}: {
  anchor: HTMLElement;
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** A menu puts the cursor on its first choice; a dialog (a panel of options) on the panel itself. */
  role?: 'menu' | 'dialog';
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(a.left, window.innerWidth - w - 8));
    const below = a.bottom + 6;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, a.top - h - 6) : below;
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    if (role === 'menu') box.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
    else box.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose, role]);

  return createPortal(
    <div
      ref={box}
      className="popover"
      role={role}
      tabIndex={-1}
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      {children}
    </div>,
    document.body,
  );
}

function KindOption({
  kind,
  on,
  note,
  disabled,
  onPick,
}: {
  kind: Kind;
  on?: boolean;
  note?: string;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role={on === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={on}
      className={`menu-opt${on ? ' is-on' : ''}`}
      disabled={disabled}
      onClick={onPick}
    >
      <KindIcon kind={kind} size={18} />
      <span className="menu-text">
        <strong>{KIND_LABEL[kind]}</strong>
        <small>{note ?? KIND_HINT[kind]}</small>
      </span>
      {on && <Icon name="check" size={16} />}
    </button>
  );
}

/** Change what level an item is on. */
export function KindMenu({ item, anchor, onClose }: { item: Item; anchor: HTMLElement; onClose: () => void }) {
  const { ix } = useData();
  const parent = parentOf(ix, item);
  return (
    <Popover anchor={anchor} label={`Type of ${item.title}`} onClose={onClose}>
      <div className="menu-head">Change type</div>
      {KINDS.map((k) => {
        const blocked = kindBlocked(ix, item, k);
        const unusual = !blocked && k !== item.kind && parent && !parentKinds(k).includes(parent.kind);
        return (
          <KindOption
            key={k}
            kind={k}
            on={item.kind === k}
            disabled={!!blocked}
            note={blocked ?? (unusual ? `Unusual under ${articleFor(parent.kind)} ${KIND_LABEL[parent.kind].toLowerCase()}` : undefined)}
            onPick={() => {
              store.setKind(item.id, k);
              onClose();
            }}
          />
        );
      })}
    </Popover>
  );
}

/** Choose what to add under an item: only the levels that belong below it. */
export function AddMenu({
  item,
  anchor,
  onPick,
  onClose,
}: {
  item: Item;
  anchor: HTMLElement;
  onPick: (kind: Kind) => void;
  onClose: () => void;
}) {
  return (
    <Popover anchor={anchor} label={`Add under ${item.title}`} onClose={onClose}>
      <div className="menu-head">Add under “{item.title}”</div>
      {childKinds(item.kind).map((k) => (
        <KindOption
          key={k}
          kind={k}
          onPick={() => {
            onPick(k);
            onClose();
          }}
        />
      ))}
    </Popover>
  );
}

export function articleFor(kind: Kind) {
  return kind === 'area' || kind === 'objective' || kind === 'initiative' ? 'an' : 'a';
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { relativeDate, today } from '../lib/dates';
import { pathOf, type Index, type Progress } from '../lib/tree';
import { KIND_LABEL, STATUS_LABEL, type Item, type Kind, type Status } from '../lib/types';
import { store } from '../state';

const PATHS: Record<string, ReactNode> = {
  today: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  todo: <path d="m3.5 6.6 1.6 1.6L8 5.2M3.5 12.6l1.6 1.6L8 11.2M3.5 18.6l1.6 1.6L8 17.2M11.5 7h9M11.5 13h9M11.5 19h9" />,
  pyramid: <path d="M12 4 3.5 19h17L12 4ZM8.6 10h6.8M6 14.5h12" />,
  timeline: <path d="M4 7h9M8 12h11M5 17h7" />,
  habit: <path d="M20 12a8 8 0 1 1-8-8M20 4v4h-4M8.5 12.5l2.4 2.4 4.6-5" />,
  chore: <path d="M4 11.5 12 5l8 6.5M6.5 9.5V19h11V9.5M10 19v-5h4v5" />,
  flame: <path d="M12 21c3.6 0 6-2.4 6-5.8 0-3.2-2.3-5.3-3.6-7.7-.6 1.6-1.4 2.6-2.6 3C12.4 7.6 11 5 8.7 3.5 8.9 7 6 9.4 6 14.3 6 18.3 8.5 21 12 21Z" />,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  sort: <path d="M8 4v16m0 0-3.5-3.5M8 20l3.5-3.5M16 20V4m0 0-3.5 3.5M16 4l3.5 3.5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  zoom: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5M10.5 8v5M8 10.5h5" />
    </>
  ),
  grip: (
    <>
      <circle cx="9" cy="6" r="1.1" />
      <circle cx="15" cy="6" r="1.1" />
      <circle cx="9" cy="12" r="1.1" />
      <circle cx="15" cy="12" r="1.1" />
      <circle cx="9" cy="18" r="1.1" />
      <circle cx="15" cy="18" r="1.1" />
    </>
  ),
  ongoing: <path d="M12 12c-1.7-2.2-3.2-3.6-5-3.6a3.6 3.6 0 0 0 0 7.2c1.8 0 3.3-1.4 5-3.6Zm0 0c1.7 2.2 3.2 3.6 5 3.6a3.6 3.6 0 0 0 0-7.2c-1.8 0-3.3 1.4-5 3.6Z" />,
  notes: (
    <>
      <path d="M6 3.5h10.5L19 6v14.5H6a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 6 3.5Z" />
      <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="18.5" cy="12" r="1.3" />
    </>
  ),
  emoji: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 14.2a4.2 4.2 0 0 0 7 0M9.3 9.6v.3M14.7 9.6v.3" />
    </>
  ),
  bullet: <path d="M10 7h10M10 12h10M10 17h10M5 7h.01M5 12h.01M5 17h.01" />,
  numbered: <path d="M10 7h10M10 12h10M10 17h10M4.5 5.5 6 5v4M4.3 14.5a1.2 1.2 0 1 1 2 .9L4.3 18h2.4" />,
  checklist: <path d="m3.5 7 1.5 1.5L8 5.5M3.5 15l1.5 1.5L8 13.5M11 7h9M11 15h9" />,
  heading: <path d="M6 5v14M16 5v14M6 12h10" />,
  text: <path d="M5 6h14M5 11h14M5 16h9" />,
  indent: <path d="M10 7h10M10 12h10M10 17h10M4 9.5l2.5 2.5L4 14.5" />,
  outdent: <path d="M10 7h10M10 12h10M10 17h10M6.5 9.5 4 12l2.5 2.5" />,
  stats: <path d="M5 20v-8M12 20V5M19 20v-5M3.5 20h17" />,
  gauge: <path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0M12 13.5l3.6-4.2M12 13.5h.01" />,
  inbox: <path d="M4 13 6.5 5h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5Zm0 0h4.5a3.5 3.5 0 0 0 7 0H20" />,
  settings: (
    <>
      <path d="M4 7h9M19 7h1M4 17h1M11 17h9" />
      <circle cx="16" cy="7" r="2.6" />
      <circle cx="8" cy="17" r="2.6" />
    </>
  ),
  goal: <path d="M3 20 9.5 9l3.5 5.5 2.5-3.5L21 20H3ZM9.5 9V3.5l4.2 1.7-4.2 1.7" />,
  objective: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.6" />
      <circle cx="12" cy="12" r="0.9" />
    </>
  ),
  initiative: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />,
  task: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="m8.4 12.3 2.5 2.5 4.7-5.2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.6v.2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  pin: <path d="M12 21s6.5-5.6 6.5-10.5a6.5 6.5 0 1 0-13 0C5.5 15.4 12 21 12 21Zm0-8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12h8.4L17 7M10.5 10.5v5M13.5 10.5v5" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  move: <path d="M4 7h7l2 2h7v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm8 4v5m0 0-2-2m2 2 2-2" />,
  repeat: <path d="M17 3.5 20 6.5l-3 3M4 11V9.5a3 3 0 0 1 3-3h13M7 20.5l-3-3 3-3M20 13v1.5a3 3 0 0 1-3 3H4" />,
  back: <path d="m15 6-6 6 6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  select: <path d="M9 4.5h6M9 19.5h6M12 4.5v15M4.5 8v8M19.5 8v8" />,
  copy: <path d="M9 9h10v11H9zM15 9V5a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />,
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/**
 * One picture per level of the pyramid: a summit for the goal, a target for an objective, a bolt for an initiative, a ticked box for a task.
 */
export function KindIcon({ kind, size = 18 }: { kind: Kind; size?: number }) {
  return (
    <span className={`kind kind-${kind}`} role="img" aria-label={KIND_LABEL[kind]} title={KIND_LABEL[kind]}>
      <Icon name={kind} size={size} />
    </span>
  );
}

/** The sign that an item runs on without an end. */
export function OngoingMark({ size = 14 }: { size?: number }) {
  return (
    <span className="ongoing-mark" role="img" aria-label="Ongoing" title="Ongoing">
      <Icon name="ongoing" size={size} />
    </span>
  );
}

/** In a list row, where an end date would be: the loop mark and the word. */
export function OngoingChip() {
  return (
    <span className="chip chip-plain ongoing-chip" title="Ongoing: no end date">
      <Icon name="ongoing" size={13} />
      Ongoing
    </span>
  );
}

export function StatusTag({ status }: { status: Status }) {
  return <span className={`tag tag-${status}`}>{STATUS_LABEL[status]}</span>;
}

/** The tick box on a task. Stops the click from also opening the task. */
export function Check({ item }: { item: Item }) {
  const done = item.status === 'done';
  return (
    <button
      type="button"
      className={`check${done ? ' is-done' : ''}${item.status === 'active' ? ' is-active' : ''}`}
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Reopen ${item.title}` : `Finish ${item.title}`}
      onClick={(e) => {
        e.stopPropagation();
        store.toggleDone(item.id);
      }}
    >
      {done && <Icon name="check" size={14} />}
    </button>
  );
}

/**
 * Progress as a bar. Counted tasks read as done of total; when measures are part of it (a share
 * rather than a count) it reads as a percentage.
 */
export function Bar({ p, compact = false }: { p: Progress; compact?: boolean }) {
  if (p.total === 0) return null;
  const pct = Math.round((p.done / p.total) * 100);
  const counted = !p.measured && Number.isInteger(p.done);
  return (
    <span
      className={`bar${compact ? ' bar-compact' : ''}${pct === 100 ? ' is-full' : ''}${p.measured ? ' is-measured' : ''}`}
      title={p.measured ? `${pct}% of the way, from its measures` : `${pct}% done`}
    >
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="bar-label">{counted ? `${p.done}/${p.total}` : `${pct}%`}</span>
    </span>
  );
}

/**
 * Where an item hangs in the pyramid, as text. The nearest levels say the most about a task,
 * so a long path keeps those and shortens the top.
 */
export function Crumbs({ ix, item }: { ix: Index; item: Item }) {
  const path = pathOf(ix, item.id).slice(0, -1);
  if (!path.length) return null;
  // Only the level right above; the whole path is in the tooltip.
  return (
    <span className="crumbs" title={path.map((p) => p.title).join(' › ')}>
      {path[path.length - 1].title}
    </span>
  );
}

/** The date a task is asking for attention on, coloured when it has passed. */
export function DateChip({ item, quietToday = false }: { item: Item; quietToday?: boolean }) {
  const now = today();
  if (item.status === 'done' || item.status === 'dropped') return null;
  if (quietToday && !item.end && item.planned === now) return null;
  if (item.end) {
    const late = item.end < now;
    return <span className={`chip${late ? ' chip-late' : item.end === now ? ' chip-now' : ''}`}>Due {relativeDate(item.end, now)}</span>;
  }
  if (item.planned) {
    const carried = item.planned < now;
    return <span className={`chip${carried ? ' chip-carried' : ''}`}>{carried ? `From ${relativeDate(item.planned, now)}` : relativeDate(item.planned, now)}</span>;
  }
  return null;
}

/** A one-line box for adding things quickly. Enter adds and keeps the cursor in place. */
export function QuickAdd({
  placeholder,
  onAdd,
  autoFocus = false,
  onCancel,
}: {
  placeholder: string;
  onAdd: (title: string) => void;
  autoFocus?: boolean;
  onCancel?: () => void;
}) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  const submit = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
  };
  return (
    <form
      className="quickadd"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Icon name="plus" size={18} />
      <input
        ref={ref}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="done"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setText('');
            onCancel?.();
          }
        }}
        onBlur={() => !text.trim() && onCancel?.()}
      />
      {text.trim() && (
        <button type="submit" className="btn btn-small btn-primary">
          Add
        </button>
      )}
    </form>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="empty-body">{children}</p>}
    </div>
  );
}


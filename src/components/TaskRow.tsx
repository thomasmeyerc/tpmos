import type { ReactNode } from 'react';
import type { Index } from '../lib/tree';
import type { Item } from '../lib/types';
import { openItem, useSettings, useUi } from '../state';
import { Check, Crumbs, DateChip, Icon, KindIcon, StatusTag } from './bits';
import { RatingBadge } from './Rating';

/** One line in a flat list (Today, Inbox, Review). Clicking it opens the detail panel. */
export function TaskRow({
  ix,
  item,
  actions,
  quietToday,
  attention,
}: {
  ix: Index;
  item: Item;
  actions?: ReactNode;
  /** Leave out the "Today" chip where the list itself already says so. */
  quietToday?: boolean;
  /** Counted on the To do badge: drawn in the badge's colour. */
  attention?: boolean;
}) {
  const { selectedId } = useUi();
  const { showPaths } = useSettings();
  const done = item.status === 'done';
  return (
    <div
      className={`row${attention && !done ? ' is-now' : ''}${selectedId === item.id ? ' is-selected' : ''}${done ? ' is-done' : ''}`}
      onClick={() => openItem(item.id)}
    >
      {item.kind === 'task' && !item.ongoing ? <Check item={item} /> : <KindIcon kind={item.kind} />}
      <div className="row-main">
        <button type="button" className="row-title" onClick={() => openItem(item.id)}>
          <span>{item.title || 'Untitled'}</span>
          {item.repeat && <Icon name="repeat" size={13} />}
        </button>
        {item.chore ? (
          <span className="crumbs crumbs-chore">
            <Icon name="chore" size={12} /> Chore
          </span>
        ) : (
          showPaths && <Crumbs ix={ix} item={item} />
        )}
      </div>
      <div className="row-meta">
        {item.status === 'blocked' && !item.ongoing && <StatusTag status="blocked" />}
        {item.ongoing ? <RatingBadge item={item} /> : <DateChip item={item} quietToday={quietToday} />}
        {actions}
      </div>
    </div>
  );
}

export function RowList({ children }: { children: ReactNode }) {
  return <div className="sheet">{children}</div>;
}

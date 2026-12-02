import { today } from '../lib/dates';
import { needsCheckIn, ratingAge, type Index } from '../lib/tree';
import type { Item } from '../lib/types';
import { openItem, useSettings, useUi } from '../state';
import { Crumbs, KindIcon } from './bits';
import { OngoingMark, RatingPicker } from './Rating';

/**
 * Ongoing items with a five-step rating on each row, so checking in on all of them takes a few
 * taps. Rows whose rating has gone stale say so.
 */
export function OngoingList({ ix, items }: { ix: Index; items: Item[] }) {
  const { selectedId } = useUi();
  const { showPaths } = useSettings();
  const now = today();
  return (
    <div className="sheet">
      {items.map((item) => {
        const age = ratingAge(item, now);
        const stale = needsCheckIn(item, now);
        return (
          <div
            key={item.id}
            className={`row row-ongoing${selectedId === item.id ? ' is-selected' : ''}`}
            onClick={() => openItem(item.id)}
          >
            <KindIcon kind={item.kind} />
            <div className="row-main">
              <button type="button" className="row-title" onClick={() => openItem(item.id)}>
                <span>{item.title || 'Untitled'}</span>
                <OngoingMark size={13} />
              </button>
              {showPaths && <Crumbs ix={ix} item={item} />}
            </div>
            <div className="row-rate">
              <RatingPicker item={item} compact />
              <span className={`row-rate-age${stale ? ' is-stale' : ''}`}>
                {age === null ? 'Not rated yet' : age === 0 ? 'Rated today' : stale ? `Check in: ${age} days` : `${age} ${age === 1 ? 'day' : 'days'} ago`}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

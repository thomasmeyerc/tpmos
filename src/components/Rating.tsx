import { shortDate, toDay, today } from '../lib/dates';
import { needsCheckIn, ratingAge, ratingHistory } from '../lib/tree';
import { RATINGS, RATING_LABEL, type Item, type LogEntry } from '../lib/types';
import { store } from '../state';
import { Icon } from './bits';

/** The sign that an item runs on without an end. */
export function OngoingMark({ size = 14 }: { size?: number }) {
  return (
    <span className="ongoing-mark" role="img" aria-label="Ongoing" title="Ongoing">
      <Icon name="ongoing" size={size} />
    </span>
  );
}

function ageText(item: Item): string {
  const age = ratingAge(item, today());
  if (age === null) return 'Not rated yet';
  if (age === 0) return 'Rated today';
  if (age === 1) return 'Rated yesterday';
  return `Rated ${age} days ago`;
}

/**
 * How an ongoing item is going, as a coloured pill. Five pips repeat the rating as a count, so
 * it reads without telling red from green. A rating that has gone stale looks faded.
 */
export function RatingBadge({ item }: { item: Item }) {
  const stale = needsCheckIn(item, today());
  if (!item.rating) {
    return (
      <span className="ratebadge is-unrated" title="Not rated yet">
        <OngoingMark size={13} />
        Rate it
      </span>
    );
  }
  return (
    <span
      className={`ratebadge rate-${item.rating}${stale ? ' is-stale' : ''}`}
      title={`${RATING_LABEL[item.rating]}. ${ageText(item)}${stale ? '. Time to check in.' : ''}`}
    >
      <OngoingMark size={13} />
      <span className="pips" aria-hidden="true">
        {RATINGS.map((r) => (
          <i key={r} className={r <= item.rating! ? 'on' : ''} />
        ))}
      </span>
      <span className="ratebadge-label">{RATING_LABEL[item.rating]}</span>
    </span>
  );
}

/**
 * Choose how it is going on a five-step scale from struggling to excellent. Tapping the current
 * step again keeps it, so a quick check-in that nothing changed is one tap.
 */
export function RatingPicker({ item, compact = false }: { item: Item; compact?: boolean }) {
  return (
    <div
      className={`ratepick${compact ? ' ratepick-compact' : ''}`}
      role="radiogroup"
      aria-label={`How is “${item.title}” going?`}
      onClick={(e) => e.stopPropagation()}
    >
      {RATINGS.map((r) => (
        <button
          type="button"
          key={r}
          role="radio"
          aria-checked={item.rating === r}
          aria-label={RATING_LABEL[r]}
          title={RATING_LABEL[r]}
          className={`ratepick-step rate-${r}${item.rating === r ? ' is-on' : ''}`}
          onClick={() => store.rate(item.id, r)}
        >
          {!compact && <span>{RATING_LABEL[r]}</span>}
        </button>
      ))}
    </div>
  );
}

/** The last check-ins as small columns, so a trend shows at a glance. */
export function RatingHistory({ logs, item }: { logs: Iterable<LogEntry>; item: Item }) {
  const history = ratingHistory(logs, item.id);
  if (history.length < 2) return null;
  return (
    <div className="ratehist" role="img" aria-label={`Last ${history.length} check-ins: ${history.map((h) => RATING_LABEL[h.value]).join(', ')}`}>
      {history.map((h) => (
        <i
          key={h.at}
          className={`rate-${h.value}`}
          style={{ height: `${h.value * 20}%` }}
          title={`${shortDate(toDay(new Date(h.at)))}: ${RATING_LABEL[h.value]}`}
        />
      ))}
    </div>
  );
}

/** The rating block in the detail panel. */
export function RatingPanel({ item, logs }: { item: Item; logs: Iterable<LogEntry> }) {
  const stale = needsCheckIn(item, today());
  return (
    <div className="group ratepanel">
      <div className="ratepanel-head">
        <span className="group-label">How is it going?</span>
        <span className={`hint${stale && item.rating ? ' ratepanel-stale' : ''}`}>
          {item.ratedAt ? `${ageText(item)}${stale ? ', time to check in' : ''}` : 'Not rated yet'}
        </span>
      </div>
      <RatingPicker item={item} />
      <RatingHistory logs={logs} item={item} />
    </div>
  );
}

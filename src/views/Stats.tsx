import { useMemo, useState, type ReactNode } from 'react';
import { Empty, Icon, KindIcon } from '../components/bits';
import { HabitDots, StreakBadge } from '../components/HabitBits';
import { FREQ_LABEL } from '../lib/habits';
import { formatHour, getWeekStartsOn, today } from '../lib/dates';
import { computeStats, measureReview, niceMax, RANGE_LABEL, type Range } from '../lib/stats';
import { formatValue, goalText, measuresLabel, readingsOf } from '../lib/measures';
import { MeasureSpark } from '../components/Measures';
import { RATING_LABEL, STATUS_LABEL, type Status } from '../lib/types';
import { ongoingItems } from '../lib/tree';
import { RatingBadge, RatingHistory } from '../components/Rating';
import { openItem, useData } from '../state';
import { ViewHead } from '../components/ViewHead';

const RANGES: Range[] = ['week', 'month', 'quarter', 'year'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAYS_LONG = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
/** Too few finished tasks say nothing about habits, so patterns wait for this many. */
const ENOUGH = 5;

const tasks = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`;
const hour = (h: number) => formatHour(h);

/** A card around one chart, with the same numbers available as a table. */
function ChartCard({
  title,
  note,
  table,
  columns,
  children,
}: {
  title: string;
  note?: string;
  table: [string, string | number][];
  columns: [string, string];
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="sheet chart">
      <figcaption className="chart-head">
        <div>
          <h2>{title}</h2>
          {note && <p>{note}</p>}
        </div>
        <button type="button" className="link" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </figcaption>
      {asTable ? (
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">{columns[0]}</th>
              <th scope="col">{columns[1]}</th>
            </tr>
          </thead>
          <tbody>
            {table.map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        children
      )}
    </figure>
  );
}

interface Column {
  label: string;
  name: string;
  value: number;
}

/**
 * A column chart of counts. The whole slot of a column answers to hover, touch and the keyboard,
 * not just the thin bar. With `emphasis`, the tallest column carries the colour and the rest
 * step back, for charts whose point is "which one is the peak".
 */
function Columns({ data, emphasis = false, everyLabel = 1 }: { data: Column[]; emphasis?: boolean; everyLabel?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const peak = Math.max(...data.map((d) => d.value));
  const top = niceMax(peak);
  const peakAt = peak > 0 ? data.findIndex((d) => d.value === peak) : -1;
  const shown = active !== null ? data[active] : null;

  return (
    <div className="cols">
      <div className="cols-ticks" aria-hidden="true">
        <span>{top}</span>
        <span>{top / 2}</span>
        <span>0</span>
      </div>
      <div className="cols-main">
        <div className="cols-plot">
          <i className="cols-grid" style={{ top: 0 }} />
          <i className="cols-grid" style={{ top: '50%' }} />
          {data.map((d, i) => (
            <button
              type="button"
              key={d.name}
              className={`col${emphasis && i !== peakAt ? ' col-quiet' : ''}${active === i ? ' is-active' : ''}`}
              aria-label={`${d.name}: ${tasks(d.value)}`}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive((a) => (a === i ? null : a))}
              onFocus={() => setActive(i)}
              onBlur={() => setActive((a) => (a === i ? null : a))}
            >
              {i === peakAt && active === null && <b style={{ bottom: `${(d.value / top) * 100}%` }}>{d.value}</b>}
              <i style={{ height: `${(d.value / top) * 100}%` }} />
            </button>
          ))}
          {shown && active !== null && (
            <div
              className="tip"
              role="status"
              style={{
                left: `${((active + 0.5) / data.length) * 100}%`,
                bottom: `calc(${(shown.value / top) * 100}% + 8px)`,
                transform: `translateX(-${active < data.length * 0.2 ? 15 : active > data.length * 0.8 ? 85 : 50}%)`,
              }}
            >
              <strong>{shown.value}</strong>
              <span>{shown.name}</span>
            </div>
          )}
        </div>
        <div className="cols-x" aria-hidden="true">
          {data.map((d, i) => (
            <span key={d.name}>{i % everyLabel === 0 ? <em>{d.label}</em> : null}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, note, hero = false }: { label: string; value: string; note?: ReactNode; hero?: boolean }) {
  return (
    <div className={`tile${hero ? ' tile-hero' : ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="tile-note">{note}</div>}
    </div>
  );
}

const MIX: { key: 'goals' | 'chores' | 'unfiled' | 'habits'; label: string }[] = [
  { key: 'goals', label: 'For the pyramid' },
  { key: 'chores', label: 'Chores' },
  { key: 'unfiled', label: 'Not filed' },
  { key: 'habits', label: 'Habit check-ins' },
];

/** Order chosen so red and green never touch, which keeps the bar readable without colour vision. */
const STATUS_ORDER: Status[] = ['done', 'active', 'todo', 'blocked'];

export function Stats() {
  const { ix, logs } = useData();
  const [range, setRange] = useState<Range>('month');
  const now = today();
  const s = useMemo(() => computeStats(ix, logs.values(), range, now), [ix, logs, range, now]);
  const review = useMemo(() => measureReview(ix), [ix]);
  const targets = review.filter((r) => r.measure.type === 'target');
  const limits = review.filter((r) => r.measure.type === 'keep');

  const ongoing = useMemo(() => ongoingItems(ix), [ix]);
  const rated = ongoing.filter((i) => i.rating);
  const delta = s.done - s.donePrev;
  const bestDay = s.byWeekday.indexOf(Math.max(...s.byWeekday));
  /** Weekdays in the order of the week as set: Monday first, or Sunday first. */
  const dayOrder = getWeekStartsOn() === 0 ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
  const bestHour = s.byHour.indexOf(Math.max(...s.byHour));
  const enough = s.done >= ENOUGH;
  const counted = STATUS_ORDER.reduce((n, k) => n + s.status[k], 0);
  const maxBranch = Math.max(1, ...s.branches.map((b) => b.done));
  const mixTotal = s.mix.goals + s.mix.chores + s.mix.unfiled + s.mix.habits;
  const everyLabel = range === 'month' ? 5 : range === 'quarter' ? 3 : range === 'year' ? 2 : 1;

  // Working hours with a little room either side, widened when something was finished outside them.
  const hours = s.byHour.map((value, h) => ({ label: hour(h), name: `${hour(h)} to ${hour((h + 1) % 24)}`, value, h }));
  const firstHour = Math.min(6, ...hours.filter((h) => h.value > 0).map((h) => h.h));
  const lastHour = Math.max(21, ...hours.filter((h) => h.value > 0).map((h) => h.h));
  const dayHours = hours.slice(firstHour, lastHour + 1);

  return (
    <div className="view view-wide stats">
      <ViewHead title="Statistics">
        <div className="seg seg-small" role="radiogroup" aria-label="Period">
          {RANGES.map((r) => (
            <button
              type="button"
              key={r}
              role="radio"
              aria-checked={range === r}
              className={`seg-btn${range === r ? ' is-on' : ''}`}
              onClick={() => setRange(r)}
            >
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
      </ViewHead>

      <div className="tiles">
        <Tile
          hero
          label={`Tasks done, last ${RANGE_LABEL[range]}`}
          value={String(s.done)}
          note={
            delta === 0 ? (
              `Same as the ${RANGE_LABEL[range]} before`
            ) : (
              <span className={delta > 0 ? 'up' : 'down'}>
                {delta > 0 ? '▲' : '▼'} {Math.abs(delta)} {delta > 0 ? 'more' : 'fewer'} than the {RANGE_LABEL[range]} before
              </span>
            )
          }
        />
        <Tile
          label="New tasks added"
          value={String(s.added)}
          note={
            s.added > s.done
              ? `The list grew by ${s.added - s.done}`
              : s.added < s.done
                ? `The list shrank by ${s.done - s.added}`
                : 'As many added as done'
          }
        />
        <Tile
          label="Finished by the due date"
          value={s.onTime.total ? `${Math.round((s.onTime.met / s.onTime.total) * 100)}%` : 'None yet'}
          note={s.onTime.total ? `${s.onTime.met} of ${tasks(s.onTime.total)} with a due date` : 'No finished task had a due date'}
        />
        <Tile
          label="Done toward your goals"
          value={s.done ? `${Math.round((s.mix.goals / s.done) * 100)}%` : 'None yet'}
          note={s.done ? `${s.mix.goals} for the pyramid, ${s.mix.chores} ${s.mix.chores === 1 ? 'chore' : 'chores'}${s.mix.unfiled ? `, ${s.mix.unfiled} unfiled` : ''}` : 'Finish a task to see the split'}
        />
        <Tile
          label="Typical time to finish a task"
          value={s.medianDays === null ? 'None yet' : s.medianDays === 0 ? 'Same day' : `${s.medianDays} ${s.medianDays === 1 ? 'day' : 'days'}`}
          note="From adding it to ticking it off"
        />
      </div>

      <ChartCard
        title="Tasks done over time"
        note={range === 'quarter' ? 'Per week' : range === 'year' ? 'Per month' : 'Per day'}
        columns={[range === 'quarter' ? 'Week' : range === 'year' ? 'Month' : 'Day', 'Tasks done']}
        table={s.series.map((b) => [b.name, b.value])}
      >
        <Columns data={s.series} everyLabel={everyLabel} />
      </ChartCard>

      <ChartCard
        title="Where your effort went"
        note={[
          'What you ticked off in the period: tasks that move the pyramid, chores that just needed doing, and habit check-ins.',
          s.chores.open
            ? `${s.chores.open} ${s.chores.open === 1 ? 'chore is' : 'chores are'} open${s.chores.oldestDays ? `, the oldest for ${s.chores.oldestDays} ${s.chores.oldestDays === 1 ? 'day' : 'days'}` : ''}.`
            : 'No chores are waiting.',
        ].join(' ')}
        columns={['Kind', 'Done']}
        table={MIX.map((m): [string, number] => [m.label, s.mix[m.key]])}
      >
        {mixTotal ? (
          <>
            <div className="split" role="img" aria-label={MIX.map((m) => `${m.label}: ${s.mix[m.key]}`).join(', ')}>
              {MIX.filter((m) => s.mix[m.key] > 0).map((m) => (
                <span key={m.key} className={`split-mix-${m.key}`} style={{ flexGrow: s.mix[m.key] }} title={`${m.label}: ${s.mix[m.key]}`}>
                  {s.mix[m.key] / mixTotal > 0.07 ? s.mix[m.key] : ''}
                </span>
              ))}
            </div>
            <ul className="legend">
              {MIX.filter((m) => m.key !== 'unfiled' || s.mix.unfiled > 0).map((m) => (
                <li key={m.key}>
                  <i className={`split-mix-${m.key}`} />
                  {m.label}
                  <strong>{s.mix[m.key]}</strong>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="chart-empty">Nothing ticked off in this period yet.</p>
        )}
      </ChartCard>

      {s.habits.length > 0 && (
        <ChartCard
          title="How your habits hold up"
          note={
            s.habitKept.total
              ? `Kept ${s.habitKept.kept} of ${s.habitKept.total} times in the period (${Math.round((s.habitKept.kept / s.habitKept.total) * 100)}%). A weekly habit counts once a week, a daily one once a day. The dots are the last 14 days.`
              : 'The share kept shows once a habit has had a full day, week or month.'
          }
          columns={['Habit', 'Kept in the period']}
          table={s.habits.map((h) => [
            h.item.title,
            h.s.rate === null ? 'New' : `${Math.round(h.s.rate * 100)}% (${h.s.kept} of ${h.s.total}), streak ${h.s.current}, best ${h.s.best}`,
          ])}
        >
          <ul className="ranks habit-ranks">
            {s.habits.map((h) => (
              <li key={h.item.id}>
                <button type="button" className="rank-name" onClick={() => openItem(h.item.id)}>
                  <Icon name="habit" size={16} />
                  <span>{h.item.title}</span>
                  <em className="rank-freq">{FREQ_LABEL[h.item.repeat!]}</em>
                </button>
                <div className="rank-bar" title={`${h.item.title}: ${h.s.rate === null ? 'new' : `${Math.round(h.s.rate * 100)}% kept`}`}>
                  <i style={{ width: `${(h.s.rate ?? 0) * 100}%` }} />
                  <b>{h.s.rate === null ? 'New' : `${Math.round(h.s.rate * 100)}%`}</b>
                </div>
                <span className="rank-share habit-rank-meta">
                  <HabitDots item={h.item} logs={logs.values()} now={now} />
                  <StreakBadge s={h.s} />
                </span>
              </li>
            ))}
          </ul>
        </ChartCard>
      )}

      <ChartCard
        title={s.branchParent ? `Where “${s.branchParent.title}” is moving` : 'Where the pyramid is moving'}
        note="Tasks done in the period under each branch, most active first. The share is how much of the branch is finished overall."
        columns={['Branch', 'Tasks done']}
        table={s.branches.map((b) => [b.item.title, b.done])}
      >
        {s.branches.length ? (
          <ul className="ranks">
            {s.branches.map((b) => {
              const share = b.progress.total ? Math.round((b.progress.done / b.progress.total) * 100) : null;
              return (
                <li key={b.item.id}>
                  <button type="button" className="rank-name" onClick={() => openItem(b.item.id)} title={`Open ${b.item.title}`}>
                    <KindIcon kind={b.item.kind} size={16} />
                    <span>{b.item.title}</span>
                  </button>
                  <div className="rank-bar" title={`${b.item.title}: ${tasks(b.done)} done`}>
                    <i style={{ width: `${(b.done / maxBranch) * 100}%` }} />
                    <b>{b.done}</b>
                  </div>
                  <span className="rank-share">{share === null ? 'No tasks yet' : `${share}% finished`}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="chart-empty">There are no branches below this level to compare.</p>
        )}
      </ChartCard>

      {review.length > 0 && (
        <ChartCard
          title="Key results and measures"
          note={[
            targets.length
              ? `${Math.round((targets.reduce((t, r) => t + r.progress, 0) / targets.length) * 100)}% of the way on average across ${targets.length} ${targets.length === 1 ? 'target' : 'targets'}.`
              : '',
            limits.length ? `${limits.filter((r) => r.met).length} of ${limits.length} ${limits.length === 1 ? 'limit' : 'limits'} kept.` : '',
            'Furthest behind first.',
          ]
            .filter(Boolean)
            .join(' ')}
          columns={['Measure', 'Value']}
          table={review.map((r) => [`${r.item.title}: ${r.measure.name}`, `${formatValue(r.value, r.measure.unit)} (${goalText(r.measure).toLowerCase()})`])}
        >
          <ul className="mstats">
            {review.map((r) => (
              <li key={r.measure.id}>
                <button type="button" className="rank-name" onClick={() => openItem(r.item.id)} title={`Open ${r.item.title}`}>
                  <KindIcon kind={r.item.kind} size={16} />
                  <span>{r.measure.name}</span>
                </button>
                <span className="mstats-item" title={measuresLabel(r.item).many}>
                  {r.item.title}
                </span>
                <MeasureSpark m={r.measure} readings={readingsOf(logs.values(), r.measure.id)} />
                <span className="mstats-value">
                  <strong>{formatValue(r.value, r.measure.unit)}</strong>
                  {r.measure.type === 'target' ? (
                    <span className={`mstats-pct${r.progress >= 1 ? ' is-met' : ''}`}>{Math.round(r.progress * 100)}%</span>
                  ) : (
                    <span className={`mtag ${r.met === null ? '' : r.met ? 'is-met' : 'is-missed'}`}>
                      {r.met === null ? 'No value' : r.met ? 'Kept' : 'Not kept'}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </ChartCard>
      )}

      <div className="chart-pair">
        <ChartCard
          title="Which days you finish things"
          note={enough ? `Most gets done on ${WEEKDAYS_LONG[bestDay]}.` : 'Finish a few more tasks and a pattern will show.'}
          columns={['Weekday', 'Tasks done']}
          table={dayOrder.map((i) => [WEEKDAYS_LONG[i], s.byWeekday[i]])}
        >
          <Columns emphasis data={dayOrder.map((i) => ({ label: WEEKDAYS[i], name: WEEKDAYS_LONG[i], value: s.byWeekday[i] }))} />
        </ChartCard>
        <ChartCard
          title="What time of day"
          note={
            enough
              ? `The peak is between ${hour(bestHour)} and ${hour((bestHour + 1) % 24)}. This is when you ticked tasks off, which can be later than when you did the work.`
              : 'Finish a few more tasks and a pattern will show.'
          }
          columns={['Hour', 'Tasks done']}
          table={dayHours.map((h) => [h.name, h.value])}
        >
          <Columns emphasis data={dayHours} everyLabel={3} />
        </ChartCard>
      </div>

      <ChartCard
        title="Everything in the pyramid, by status"
        note={
          [
            s.status.dropped ? `${s.status.dropped} dropped ${s.status.dropped === 1 ? 'item is' : 'items are'} left out.` : '',
            ongoing.length ? `${ongoing.length} ongoing ${ongoing.length === 1 ? 'item has' : 'items have'} no status and ${ongoing.length === 1 ? 'is' : 'are'} rated instead.` : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined
        }
        columns={['Status', 'Items']}
        table={[...STATUS_ORDER.map((k): [string, number] => [STATUS_LABEL[k], s.status[k]]), ['Dropped', s.status.dropped]]}
      >
        {counted ? (
          <>
            <div
              className="split"
              role="img"
              aria-label={STATUS_ORDER.map((k) => `${STATUS_LABEL[k]}: ${s.status[k]}`).join(', ')}
            >
              {STATUS_ORDER.filter((k) => s.status[k] > 0).map((k) => (
                <span key={k} className={`split-${k}`} style={{ flexGrow: s.status[k] }} title={`${STATUS_LABEL[k]}: ${s.status[k]}`}>
                  {s.status[k] / counted > 0.07 ? s.status[k] : ''}
                </span>
              ))}
            </div>
            <ul className="legend">
              {STATUS_ORDER.map((k) => (
                <li key={k}>
                  <i className={`split-${k}`} />
                  {STATUS_LABEL[k]}
                  <strong>{Math.round((s.status[k] / counted) * 100)}%</strong>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="chart-empty">Nothing to count yet.</p>
        )}
      </ChartCard>

      {ongoing.length > 0 && (
        <ChartCard
          title="How your ongoing items are going"
          note={
            rated.length
              ? `${rated.filter((i) => i.rating! >= 4).length} of ${ongoing.length} going well or better. The columns show the last check-ins, oldest on the left.`
              : 'None of them is rated yet. Rate them in Habits or their details.'
          }
          columns={['Item', 'Current rating']}
          table={ongoing.map((i) => [i.title, i.rating ? `${i.rating} of 5, ${RATING_LABEL[i.rating].toLowerCase()}` : 'Not rated'])}
        >
          <ul className="ongoing-stats">
            {ongoing.map((i) => (
              <li key={i.id}>
                <button type="button" className="rank-name" onClick={() => openItem(i.id)}>
                  <KindIcon kind={i.kind} size={16} />
                  <span>{i.title}</span>
                </button>
                <RatingHistory logs={logs.values()} item={i} />
                <RatingBadge item={i} />
              </li>
            ))}
          </ul>
        </ChartCard>
      )}

      <section className="section">
        <h2 className="section-title">Open the longest</h2>
        {s.oldest.length ? (
          <div className="sheet">
            {s.oldest.map(({ item, days }) => (
              <div key={item.id} className="row" onClick={() => openItem(item.id)}>
                <div className="row-main">
                  <button type="button" className="row-title" onClick={() => openItem(item.id)}>
                    <span>{item.title}</span>
                  </button>
                  {item.chore && (
                    <span className="crumbs crumbs-chore">
                      <Icon name="chore" size={12} /> Chore
                    </span>
                  )}
                </div>
                <div className="row-meta">
                  <span className="chip">{days === 0 ? 'Added today' : `${days} ${days === 1 ? 'day' : 'days'}`}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No open tasks" />
        )}
      </section>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  addDays,
  addMonths,
  diffDays,
  endOfMonth,
  endOfQuarter,
  endOfYear,
  formatTime,
  relativeDate,
  startOfNextMonth,
  thisFriday,
  toDay,
  today,
  weekStart,
} from '../lib/dates';
import { logsFor } from '../lib/store';
import { childrenOf, defaultChildKind, isHabit, progress } from '../lib/tree';
import { FREQ_LABEL, habitStats, periodWord } from '../lib/habits';
import { DayBubbles, HabitGrid } from './HabitBits';
import {
  KIND_LABEL,
  REPEAT_LABEL,
  STATUSES,
  STATUS_LABEL,
  type Day,
  type Item,
  type Kind,
  type Repeat,
  RATINGS,
  RATING_LABEL,
} from '../lib/types';
import { openItem, store, useData, useSettings } from '../state';
import { Bar, Check, Icon, KindIcon, QuickAdd } from './bits';
import { KindMenu } from './Menus';
import { RatingPanel } from './Rating';
import { MovePicker } from './MovePicker';
import { DateInput } from './DateInput';
import { MeasuresPanel, readingLogText } from './Measures';
import { canMeasure, measuresLabel, measuresOf } from '../lib/measures';

/**
 * Text that is edited locally and saved shortly after typing stops, so a half-typed note is
 * not lost if the app is closed, and other devices are not flooded with every keystroke.
 */
function useDraft(id: string, value: string, save: (v: string) => void) {
  type Box = { draft: string; saved: string; save: (v: string) => void; timer?: ReturnType<typeof setTimeout> };
  const [draft, setDraft] = useState(value);
  const box = useRef<Box>({ draft: value, saved: value, save });

  const flushBox = (b: Box) => {
    clearTimeout(b.timer);
    if (b.draft !== b.saved) {
      b.saved = b.draft;
      b.save(b.draft);
    }
  };

  // Another item: start from its text (the panel is keyed by item, so this is a safety net).
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setDraft(value);
  }

  // Each item gets its own box, so text typed for one item can never be saved onto another.
  useEffect(() => {
    const b: Box = { draft: value, saved: value, save };
    box.current = b;
    return () => flushBox(b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // The value changed elsewhere (the other device) while nothing is being typed here.
  useEffect(() => {
    const b = box.current;
    if (b.draft === b.saved && value !== b.saved) {
      b.draft = b.saved = value;
      setDraft(value);
    }
  }, [value]);

  const change = (v: string) => {
    const b = box.current;
    b.draft = v;
    setDraft(v);
    clearTimeout(b.timer);
    b.timer = setTimeout(() => flushBox(b), 700);
  };
  return { draft, change, flush: () => flushBox(box.current) };
}

function DateField({ label, value, onChange }: { label: string; value: Day | null; onChange: (d: Day | null) => void }) {
  return (
    <label className="datefield">
      <span>{label}</span>
      <DateInput value={value} onChange={onChange} placeholder="None" />
    </label>
  );
}

function timeLabel(iso: string) {
  const d = new Date(iso);
  return `${relativeDate(toDay(d))}, ${formatTime(d)}`;
}

/**
 * Dates in one tap. A start, then how long it runs (counted from the start, or from today).
 * Tasks get due dates instead, since a task is usually done within days.
 */
function QuickDates({ item }: { item: Item }) {
  const now = today();
  const isTask = item.kind === 'task';
  const from = item.start ?? now;
  const set = (patch: Partial<Item>) => store.updateItem(item.id, patch);
  const pill = (label: string, on: boolean, onClick: () => void) => (
    <button type="button" key={label} className={`pill${on ? ' is-on' : ''}`} onClick={onClick}>
      {label}
    </button>
  );
  if (isTask) {
    const due: [string, Day][] = [
      ['Today', now],
      ['Tomorrow', addDays(now, 1)],
      ['Friday', thisFriday(now)],
      ['Next Friday', addDays(thisFriday(now), 7)],
      ['End of month', endOfMonth(now)],
    ];
    return (
      <div className="group">
        <div className="group-label">Due</div>
        <div className="quickdates">
          {due.map(([label, d]) => pill(label, item.end === d, () => set({ end: item.end === d ? null : d })))}
        </div>
      </div>
    );
  }
  const starts: [string, Day][] = [
    ['Today', now],
    ['Next week', addDays(weekStart(now), 7)],
    ['Next month', startOfNextMonth(now)],
  ];
  const lengths: [string, Day][] = [
    ['2 weeks', addDays(from, 13)],
    ['1 month', addDays(addMonths(from, 1), -1)],
    ['3 months', addDays(addMonths(from, 3), -1)],
    ['End of quarter', endOfQuarter(from)],
    ['End of year', endOfYear(from)],
  ];
  return (
    <div className="group">
      <div className="group-label">Starts</div>
      <div className="quickdates">
        {starts.map(([label, d]) =>
          pill(label, item.start === d, () => {
            // Moving the start keeps the length, so the plan shifts as a whole.
            const length = item.start && item.end ? diffDays(item.start, item.end) : null;
            set({ start: d, end: length !== null ? addDays(d, length) : item.end });
          }),
        )}
      </div>
      <div className="group-label">Runs for</div>
      <div className="quickdates">
        {lengths.map(([label, d]) => pill(label, item.end === d, () => set({ start: item.start ?? now, end: d })))}
      </div>
    </div>
  );
}

/** How often a habit repeats, then its streaks, its last days and its history. */
function HabitPanel({ item }: { item: Item }) {
  const { logs } = useData();
  const { weekStartsOn } = useSettings();
  const now = today();
  const s = habitStats(item, logs.values(), now);
  return (
    <>
      <div className="group">
        <div className="group-label">How often</div>
        <div className="seg seg-small" role="radiogroup" aria-label="How often">
          {(Object.keys(FREQ_LABEL) as Repeat[]).map((r) => (
            <button
              type="button"
              key={r}
              role="radio"
              aria-checked={item.repeat === r}
              className={`seg-btn${item.repeat === r ? ' is-on' : ''}`}
              onClick={() => store.updateItem(item.id, { repeat: r })}
            >
              {FREQ_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <div className="group habit-panel">
        <div className="habit-panel-nums">
          <div>
            <strong>{s.current}</strong>
            <span>{periodWord(s.repeat, s.current)} in a row</span>
          </div>
          <div>
            <strong>{s.best}</strong>
            <span>best streak</span>
          </div>
          <div>
            <strong>{s.rate === null ? 'New' : `${Math.round(s.rate * 100)}%`}</strong>
            <span>kept, last 30 days</span>
          </div>
        </div>
        <DayBubbles item={item} logs={logs.values()} now={now} />
        <HabitGrid item={item} logs={logs.values()} now={now} startsOn={weekStartsOn} maxWeeks={20} />
      </div>
    </>
  );
}

export function Detail({ item }: { item: Item }) {
  const { ix, logs } = useData();
  const [moving, setMoving] = useState(false);
  const [kindAnchor, setKindAnchor] = useState<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const title = useDraft(item.id, item.title, (v) => store.updateItem(item.id, { title: v.trim() || 'Untitled' }));
  const notes = useDraft(item.id, item.notes, (v) => store.updateItem(item.id, { notes: v }));

  const kids = childrenOf(ix, item.id);
  const isTask = item.kind === 'task';
  const habit = isHabit(item);
  const now = today();
  // A habit's ticks already show in its days and history, so its log keeps only what was written.
  const entries = logsFor(logs, item.id).filter((l) => !habit || l.kind !== 'done');
  const patch = (p: Partial<Item>) => store.updateItem(item.id, p);
  const below = kids.length ? ` and the ${kids.length === 1 ? 'item' : 'items'} below it` : '';
  // An ongoing item is rated, not finished, so its KPIs do not turn into progress.
  const measured = !item.ongoing && measuresOf(item).length > 0;

  return (
    <aside className="detail" aria-label="Item details">
      <header className="detail-head">
        <button type="button" className="iconbtn detail-back" aria-label="Close details" onClick={() => openItem(null)}>
          <Icon name="back" />
        </button>
        <button
          type="button"
          className="typebtn"
          aria-haspopup="menu"
          aria-label={`Type: ${KIND_LABEL[item.kind]}. Change type`}
          onClick={(e) => setKindAnchor(e.currentTarget)}
        >
          <KindIcon kind={item.kind} />
          {KIND_LABEL[item.kind]}
          <Icon name="chevron" size={14} />
        </button>
        <span className="spacer" />
        <button type="button" className="iconbtn detail-close" aria-label="Close details" onClick={() => openItem(null)}>
          <Icon name="close" />
        </button>
      </header>

      <div className="detail-body">
        <textarea
          className="detail-title"
          rows={1}
          value={title.draft}
          aria-label="Title"
          onChange={(e) => title.change(e.target.value.replace(/\n/g, ' '))}
          onBlur={title.flush}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
          ref={(el) => {
            if (el) {
              el.style.height = 'auto';
              el.style.height = `${el.scrollHeight}px`;
            }
          }}
        />

        {isTask && (
          <div className="group">
            <div className="group-label">What kind of task</div>
            <div className="seg seg-small" role="radiogroup" aria-label="What kind of task">
              <button
                type="button"
                role="radio"
                aria-checked={!item.chore && !isHabit(item)}
                className={`seg-btn${!item.chore && !isHabit(item) ? ' is-on' : ''}`}
                onClick={() => {
                  store.setChore(item.id, false);
                  if (item.repeat) patch({ repeat: null });
                  if (!item.parentId) setMoving(true);
                }}
              >
                <Icon name="pyramid" size={15} /> For a goal
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!!item.chore}
                className={`seg-btn${item.chore ? ' is-on' : ''}`}
                onClick={() => store.setChore(item.id, true)}
              >
                <Icon name="chore" size={15} /> Chore
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isHabit(item)}
                className={`seg-btn${isHabit(item) ? ' is-on' : ''}`}
                onClick={() => {
                  store.setChore(item.id, false);
                  if (!item.repeat) patch({ repeat: 'daily', planned: item.planned ?? now });
                }}
              >
                <Icon name="habit" size={15} /> Habit
              </button>
            </div>
          </div>
        )}

        {habit && <HabitPanel item={item} />}

        {/* An ongoing item has no status: it is never started or done, only rated. A habit is ticked off by the day instead. */}
        {!item.ongoing && !habit && (
          <div className="seg" role="radiogroup" aria-label="Status">
            {STATUSES.map((s) => (
              <button
                type="button"
                key={s}
                role="radio"
                aria-checked={item.status === s}
                className={`seg-btn seg-${s}${item.status === s ? ' is-on' : ''}`}
                onClick={() => store.setStatus(item.id, s)}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        )}

        {!isTask && measured && (
          <div className="detail-progress detail-progress-split">
            <span className="hint">From {measuresLabel(item).many.toLowerCase()}</span>
            <Bar p={progress(ix, item.id)} />
            {kids.length > 0 && progress(ix, item.id, false).total > 0 && (
              <>
                <span className="hint">Tasks below</span>
                <Bar p={progress(ix, item.id, false)} />
              </>
            )}
          </div>
        )}
        {!isTask && !measured && kids.length > 0 && (
          <div className="detail-progress">
            <Bar p={progress(ix, item.id)} />
          </div>
        )}

        {canMeasure(item) && !item.ongoing && <MeasuresPanel item={item} />}

        {!isTask && (
        <div className="group">
          <div className="group-label">Timing</div>
          <div className="seg seg-small" role="radiogroup" aria-label="Timing">
            <button
              type="button"
              role="radio"
              aria-checked={!item.ongoing}
              className={`seg-btn${item.ongoing ? '' : ' is-on'}`}
              onClick={() => store.setOngoing(item.id, false)}
            >
              Start and end
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!!item.ongoing}
              className={`seg-btn${item.ongoing ? ' is-on' : ''}`}
              onClick={() => store.setOngoing(item.id, true)}
            >
              <Icon name="ongoing" size={15} /> Ongoing
            </button>
          </div>
        </div>
        )}

        {item.ongoing && <RatingPanel item={item} logs={logs.values()} />}
        {canMeasure(item) && item.ongoing && <MeasuresPanel item={item} />}

        {isTask && !habit && (
          <div className="group">
            <div className="group-label">Work on it</div>
            <div className="quickdates">
              {(
                [
                  ['Today', now],
                  ['Tomorrow', addDays(now, 1)],
                  ['Next week', addDays(weekStart(now), 7)],
                ] as const
              ).map(([label, day]) => (
                <button
                  type="button"
                  key={label}
                  className={`pill${item.planned === day ? ' is-on' : ''}`}
                  onClick={() => patch({ planned: item.planned === day ? null : day })}
                >
                  {label}
                </button>
              ))}
              <DateInput
                className={`pill pill-date${item.planned && ![now, addDays(now, 1), addDays(weekStart(now), 7)].includes(item.planned) ? ' is-on' : ''}`}
                label="Planned day"
                placeholder="Pick a day"
                value={item.planned}
                onChange={(d) => patch({ planned: d })}
              />
            </div>
          </div>
        )}

        {!item.ongoing && !habit && <QuickDates item={item} />}

        {habit ? null : item.ongoing ? (
          <div className="group dates">
            <DateField label="Since" value={item.start} onChange={(d) => patch({ start: d })} />
          </div>
        ) : (
          <div className="group dates">
            <DateField label="Start" value={item.start} onChange={(d) => patch({ start: d })} />
            <DateField label={isTask ? 'Due' : 'End'} value={item.end} onChange={(d) => patch({ end: d })} />
            {item.chore && (
              <label className="datefield">
                <span>Repeat</span>
                <select value={item.repeat ?? ''} onChange={(e) => patch({ repeat: (e.target.value || null) as Repeat | null })}>
                  <option value="">Does not repeat</option>
                  {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
                    <option key={r} value={r}>
                      {REPEAT_LABEL[r]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {!item.ongoing && item.start && item.end && item.start > item.end && (
          <p className="warn">The start date is after the {isTask ? 'due' : 'end'} date.</p>
        )}

        <div className="group">
          <label className="group-label" htmlFor="notes">
            Notes
          </label>
          <textarea
            id="notes"
            className="notes"
            value={notes.draft}
            placeholder={habit ? 'Why it matters, how to make it easy' : 'Context, links, the definition of done'}
            onChange={(e) => notes.change(e.target.value)}
            onBlur={notes.flush}
          />
        </div>

        {!isTask && (
          <div className="group">
            <div className="group-label">Below this {KIND_LABEL[item.kind].toLowerCase()}</div>
            {kids.length > 0 && (
              <ul className="kids">
                {kids.map((k) => (
                  <li key={k.id}>
                    <div className={`kid${k.status === 'done' ? ' is-done' : ''}`}>
                      {k.kind === 'task' ? <Check item={k} /> : <KindIcon kind={k.kind} />}
                      <button type="button" onClick={() => openItem(k.id)}>
                        {k.title}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <QuickAdd
              placeholder={`Add ${article(defaultChildKind(item))} ${KIND_LABEL[defaultChildKind(item)].toLowerCase()}`}
              onAdd={(t) => store.createItem({ title: t, parentId: item.id })}
            />
          </div>
        )}

        <div className="group">
          <div className="group-label">Log</div>
          <QuickAdd placeholder="Write down what happened" onAdd={(t) => store.addLog(item.id, t)} />
          {entries.length > 0 && (
            <ol className="log">
              {entries.map((l) => (
                <li key={l.id} className={`log-entry log-${l.kind}`}>
                  <div className="log-when">
                    {timeLabel(l.at)}
                    <button type="button" className="link link-quiet" onClick={() => store.deleteLog(l.id)}>
                      Remove
                    </button>
                  </div>
                  {l.kind === 'measure' ? (
                    <p className="log-reading">
                      <Icon name="gauge" size={14} /> {readingLogText(item, l)}
                    </p>
                  ) : l.kind === 'rating' && RATING_LABEL[Number(l.text)] ? (
                    <p className="log-rating">
                      <span className={`pips rate-${l.text}`} aria-hidden="true">
                        {RATINGS.map((r) => (
                          <i key={r} className={r <= Number(l.text) ? 'on' : ''} />
                        ))}
                      </span>
                      Rated {RATING_LABEL[Number(l.text)].toLowerCase()}
                    </p>
                  ) : (
                    <p>{l.text}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="detail-actions">
          <button type="button" className="btn" onClick={() => setMoving(true)}>
            <Icon name="move" size={16} /> Move
          </button>
          <button type="button" className="btn" aria-label="Move up" title="Move up" onClick={() => store.reorder(item.id, -1)}>
            <Icon name="up" size={16} />
          </button>
          <button type="button" className="btn" aria-label="Move down" title="Move down" onClick={() => store.reorder(item.id, 1)}>
            <Icon name="down" size={16} />
          </button>
          <span className="spacer" />
          {habit &&
            (item.status === 'dropped' ? (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  store.setStatus(item.id, 'todo');
                  patch({ planned: now });
                }}
              >
                <Icon name="habit" size={16} /> Resume
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => store.setStatus(item.id, 'dropped')}>
                Pause
              </button>
            ))}
          {confirmDelete ? (
            <>
              <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
                Keep
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  store.deleteItem(item.id);
                  openItem(null);
                }}
              >
                Delete this{below}
              </button>
            </>
          ) : (
            <button type="button" className="btn" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" size={16} /> Delete
            </button>
          )}
        </div>
      </div>

      {moving && <MovePicker item={item} onClose={() => setMoving(false)} />}
      {kindAnchor && <KindMenu item={item} anchor={kindAnchor} onClose={() => setKindAnchor(null)} />}
    </aside>
  );
}

function article(kind: Kind) {
  return kind === 'objective' || kind === 'initiative' ? 'an' : 'a';
}

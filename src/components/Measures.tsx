import { useState } from 'react';
import { dayOf, diffDays, today } from '../lib/dates';
import {
  currentValue,
  formatNumber,
  formatValue,
  goalText,
  isMet,
  measureProgress,
  measuresLabel,
  measuresOf,
  metCount,
  parseNumber,
  parseReading,
  readingsOf,
  type Reading,
} from '../lib/measures';
import type { Item, LogEntry, Measure, MeasureType } from '../lib/types';
import { store, useData } from '../state';
import { Icon } from './bits';

/** Examples that fit the level, so an empty form shows what a good measure looks like. */
function examples(item: Item): { name: string; unit: string } {
  if (item.ongoing) return { name: 'Resting heart rate', unit: 'bpm' };
  if (item.kind === 'objective') return { name: 'Monthly revenue', unit: 'm kr' };
  return { name: 'Suppliers compared', unit: '' };
}

/** A progress track with the share as a number beside it. */
function Track({ p, label }: { p: number; label?: string }) {
  const pct = Math.round(p * 100);
  return (
    <span className={`bar mbar${pct >= 100 ? ' is-full' : ''}`} title={`${pct}% of the way`}>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="bar-label">{label ?? `${pct}%`}</span>
    </span>
  );
}

/** Kept or not kept, for a limit. Words as well as colour. */
function MetTag({ met }: { met: boolean | null }) {
  if (met === null) return <span className="mtag">No value yet</span>;
  return <span className={`mtag ${met ? 'is-met' : 'is-missed'}`}>{met ? 'Kept' : 'Not kept'}</span>;
}

/**
 * The last readings as a small line, so the direction shows at a glance. A dashed line marks the
 * target or limit when it falls inside the range drawn.
 */
export function MeasureSpark({ m, readings }: { m: Measure; readings: Reading[] }) {
  if (readings.length < 2) return null;
  const W = 96;
  const H = 26;
  const values = readings.map((r) => r.value);
  const lo = Math.min(...values, m.target);
  const hi = Math.max(...values, m.target);
  const span = hi - lo || 1;
  const y = (v: number) => H - 3 - ((v - lo) / span) * (H - 6);
  const x = (i: number) => 2 + (i * (W - 4)) / (readings.length - 1);
  const pts = readings.map((r, i) => `${x(i).toFixed(1)},${y(r.value).toFixed(1)}`).join(' ');
  const last = readings[readings.length - 1];
  return (
    <svg
      className="mspark"
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Last ${readings.length} values: ${readings.map((r) => formatValue(r.value, m.unit)).join(', ')}`}
    >
      <line className="mspark-target" x1={0} x2={W} y1={y(m.target)} y2={y(m.target)} />
      <polyline className="mspark-line" points={pts} />
      <circle className="mspark-dot" cx={x(readings.length - 1)} cy={y(last.value)} r={2.6} />
    </svg>
  );
}

type Draft = { name: string; unit: string; type: MeasureType; start: string; target: string; keep: 'above' | 'below' };

const toDraft = (m?: Measure): Draft => ({
  name: m?.name ?? '',
  unit: m?.unit ?? '',
  type: m?.type ?? 'target',
  start: m ? formatNumber(m.start) : '',
  target: m ? formatNumber(m.target) : '',
  keep: m?.keep ?? 'above',
});

/** Adding or changing a measure: what it is called, what kind, where it starts and where it should be. */
function MeasureForm({
  item,
  measure,
  values = 0,
  onDone,
}: {
  item: Item;
  measure?: Measure;
  /** How many values are recorded, to say what removing takes with it. */
  values?: number;
  onDone: () => void;
}) {
  const [d, setD] = useState<Draft>(() => toDraft(measure));
  const [removing, setRemoving] = useState(false);
  const ex = examples(item);
  const start = parseNumber(d.start);
  const target = parseNumber(d.target);
  const problem = !d.name.trim()
    ? 'Give it a name.'
    : target === null
      ? d.type === 'keep'
        ? 'Enter the limit as a number.'
        : 'Enter the target as a number.'
      : d.type === 'target' && start === null
        ? 'Enter where it starts as a number.'
        : null;
  const [tried, setTried] = useState(false);
  const set = (p: Partial<Draft>) => setD((cur) => ({ ...cur, ...p }));

  const save = () => {
    setTried(true);
    if (problem) return;
    const input = {
      name: d.name,
      unit: d.unit,
      type: d.type,
      start: d.type === 'target' ? start! : 0,
      target: target!,
      ...(d.type === 'keep' ? { keep: d.keep } : {}),
    };
    if (measure) store.updateMeasure(item.id, measure.id, input);
    else {
      const m = store.addMeasure(item.id, input);
      // Where it starts is also its first value, so the history begins at the baseline.
      if (m && d.type === 'target' && start !== null) store.recordReading(item.id, m.id, start);
    }
    onDone();
  };

  const seg = <T extends string>(label: string, value: T, options: [T, string][], onPick: (v: T) => void) => (
    <div className="seg seg-small" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          type="button"
          key={v}
          role="radio"
          aria-checked={value === v}
          className={`seg-btn${value === v ? ' is-on' : ''}`}
          onClick={() => onPick(v)}
        >
          {text}
        </button>
      ))}
    </div>
  );

  return (
    <form
      className="mform"
      aria-label={measure ? `Change ${measure.name}` : `New ${measuresLabel(item).one}`}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onDone()}
    >
      <label className="mform-name">
        <span>Name</span>
        <input
          className="field"
          value={d.name}
          autoFocus
          placeholder={`For example: ${ex.name}`}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      {seg<MeasureType>('Kind of measure', d.type, [
        ['target', 'Reach a target'],
        ['keep', 'Stay within a limit'],
      ], (type) => set({ type }))}
      <div className="mform-nums">
        {d.type === 'target' ? (
          <label>
            <span>Starts at</span>
            <input className="field" inputMode="decimal" value={d.start} placeholder="0" onChange={(e) => set({ start: e.target.value })} />
          </label>
        ) : (
          <label>
            <span>Keep it</span>
            <select className="field" value={d.keep} onChange={(e) => set({ keep: e.target.value as 'above' | 'below' })}>
              <option value="above">At least</option>
              <option value="below">At most</option>
            </select>
          </label>
        )}
        <label>
          <span>{d.type === 'target' ? 'Target' : 'Limit'}</span>
          <input className="field" inputMode="decimal" value={d.target} placeholder="0" onChange={(e) => set({ target: e.target.value })} />
        </label>
        <label>
          <span>Unit</span>
          <input className="field" value={d.unit} placeholder={ex.unit || 'kr, %, kg'} onChange={(e) => set({ unit: e.target.value })} />
        </label>
      </div>
      {tried && problem && <p className="warn">{problem}</p>}
      {removing && measure ? (
        <div className="mform-actions">
          <span className="hint">
            Remove {measure.name}
            {values ? ` and its ${values === 1 ? 'value' : `${values} values`}` : ''}?
          </span>
          <span className="spacer" />
          <button type="button" className="btn btn-small" onClick={() => setRemoving(false)}>
            Keep
          </button>
          <button type="button" className="btn btn-small btn-danger" onClick={() => store.removeMeasure(item.id, measure.id)}>
            Remove
          </button>
        </div>
      ) : (
        <div className="mform-actions">
          <button type="submit" className="btn btn-small btn-primary">
            {measure ? 'Save' : 'Add'}
          </button>
          <button type="button" className="btn btn-small" onClick={onDone}>
            Cancel
          </button>
          {measure && (
            <>
              <span className="spacer" />
              <button type="button" className="btn btn-small" onClick={() => setRemoving(true)}>
                <Icon name="trash" size={15} /> Remove
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}

/** Typing today's value. Enter saves it. */
function ReadingInput({ item, m, onDone }: { item: Item; m: Measure; onDone: () => void }) {
  const [text, setText] = useState('');
  const value = parseNumber(text);
  return (
    <form
      className="mreading"
      onSubmit={(e) => {
        e.preventDefault();
        if (value === null) return;
        store.recordReading(item.id, m.id, value);
        onDone();
      }}
    >
      <input
        className="field"
        inputMode="decimal"
        autoFocus
        value={text}
        aria-label={`New value for ${m.name}`}
        placeholder={`Value today${m.unit ? ` (${m.unit})` : ''}`}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onDone()}
      />
      <button type="submit" className="btn btn-small btn-primary" disabled={value === null}>
        Save
      </button>
      <button type="button" className="btn btn-small" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

function updatedText(r: Reading | undefined): string {
  if (!r) return 'No value recorded yet';
  const age = diffDays(dayOf(r.at), today());
  return age <= 0 ? 'Updated today' : age === 1 ? 'Updated yesterday' : `Updated ${age} days ago`;
}

function MeasureRow({ item, m, logs }: { item: Item; m: Measure; logs: Iterable<LogEntry> }) {
  const { ix } = useData();
  const [mode, setMode] = useState<'view' | 'update' | 'edit'>('view');
  const value = currentValue(m, ix.latest);
  const reading = ix.latest.get(m.id);
  const history = readingsOf(logs, m.id);

  if (mode === 'edit') return <li className="measure"><MeasureForm item={item} measure={m} values={history.length} onDone={() => setMode('view')} /></li>;

  return (
    <li className="measure">
      <div className="measure-head">
        <span className="measure-name">{m.name}</span>
        <span className="measure-value">
          <strong>{formatValue(value, m.unit)}</strong>
          <span className="measure-goal">{goalText(m)}</span>
        </span>
      </div>
      <div className="measure-state">
        {m.type === 'target' ? <Track p={measureProgress(m, value)} /> : <MetTag met={isMet(m, reading ? value : null)} />}
        <MeasureSpark m={m} readings={history} />
      </div>
      {mode === 'update' ? (
        <ReadingInput item={item} m={m} onDone={() => setMode('view')} />
      ) : (
        <div className="measure-actions">
          <span className="hint">{updatedText(reading)}</span>
          <span className="spacer" />
          <button type="button" className="btn btn-small" onClick={() => setMode('update')}>
            Update
          </button>
          <button type="button" className="btn btn-small" onClick={() => setMode('edit')} aria-label={`Change ${m.name}`}>
            Edit
          </button>
        </div>
      )}
    </li>
  );
}

/** The measures block in the detail panel: key results, measures or KPIs, after the item's level. */
export function MeasuresPanel({ item }: { item: Item }) {
  const { ix, logs } = useData();
  const [adding, setAdding] = useState(false);
  const list = measuresOf(item);
  const label = measuresLabel(item);
  const { met, total } = metCount(item, ix.latest);
  const hint = item.ongoing
    ? 'Numbers to keep healthy while it runs.'
    : item.kind === 'objective'
      ? 'How you will know the objective is reached. They set its progress.'
      : 'The result this initiative should produce. They set its progress.';
  return (
    <div className="group measures">
      <div className="ratepanel-head">
        <span className="group-label">{label.many}</span>
        <span className="hint">{list.length ? `${met} of ${total} met` : hint}</span>
      </div>
      {list.length > 0 && (
        <ul className="measure-list">
          {list.map((m) => (
            <MeasureRow key={m.id} item={item} m={m} logs={logs.values()} />
          ))}
        </ul>
      )}
      {adding ? (
        <MeasureForm item={item} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className="btn btn-small measure-add" onClick={() => setAdding(true)}>
          <Icon name="plus" size={15} /> Add {list.length ? 'another' : `a ${label.one === 'KPI' ? 'KPI' : label.one}`}
        </button>
      )}
    </div>
  );
}

/**
 * On a row in the pyramid: how many measures are met (target reached or limit kept), with each one in the tooltip.
 * The progress bar beside it already follows the measures.
 */
export function MeasureChip({ item }: { item: Item }) {
  const { ix } = useData();
  const list = measuresOf(item);
  if (!list.length) return null;
  const { met, total } = metCount(item, ix.latest);
  const label = measuresLabel(item);
  const lines = list.map((m) => `${m.name}: ${formatValue(currentValue(m, ix.latest), m.unit)} (${goalText(m).toLowerCase()})`);
  return (
    <span
      className={`chip mchip${met === total ? ' is-met' : ''}`}
      title={`${label.many}, ${met} of ${total} met\n${lines.join('\n')}`}
      aria-label={`${label.many}: ${met} of ${total} met`}
    >
      <Icon name="gauge" size={13} />
      {met}/{total}
    </span>
  );
}

/** A reading as it shows in an item's log: "Monthly revenue: 4.2 m kr". */
export function readingLogText(item: Item, l: LogEntry): string | null {
  const r = parseReading(l);
  if (!r) return null;
  const m = (item.measures ?? []).find((x) => x.id === r.measureId);
  return m ? `${m.name}: ${formatValue(r.value, m.unit)}` : `Value recorded: ${formatNumber(r.value)}`;
}

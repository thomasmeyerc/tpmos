import type { Item, LogEntry, Measure } from './types';

/**
 * Measures: the numbers that show whether an objective or initiative is working.
 *
 * The frameworks behind it: an objective carries key results (OKR), an initiative carries the
 * outcome it should produce, and an ongoing item carries KPIs, numbers to keep healthy. The
 * goal at the top is not measured directly (its progress comes from below) and neither is a
 * task (it is either done or not).
 *
 * A measure is defined on its item. Each value recorded for it is a log entry, so its history is
 * kept and two devices can record values without overwriting each other. The current value is the
 * latest reading.
 */

export interface Reading {
  measureId: string;
  value: number;
  at: string;
}

/** Can this item carry measures? Objectives and initiatives, dated or ongoing. */
export function canMeasure(item: Item): boolean {
  return item.kind === 'objective' || item.kind === 'initiative';
}

/** The live measures of an item, or none. */
export function measuresOf(item: Item): Measure[] {
  return canMeasure(item) && Array.isArray(item.measures) ? item.measures : [];
}

/** What the measures are called on this item, after the framework that fits its level. */
export function measuresLabel(item: Item): { many: string; one: string } {
  if (item.ongoing) return { many: 'KPIs', one: 'KPI' };
  if (item.kind === 'objective') return { many: 'Key results', one: 'key result' };
  return { many: 'Measures', one: 'measure' };
}

export function readingText(measureId: string, value: number): string {
  return JSON.stringify({ m: measureId, v: value });
}

/** The reading a log entry holds, or null when it is not a valid reading. */
export function parseReading(l: LogEntry): Reading | null {
  if (l.deleted || l.kind !== 'measure') return null;
  try {
    const o = JSON.parse(l.text) as { m?: unknown; v?: unknown };
    if (typeof o.m !== 'string' || typeof o.v !== 'number' || !Number.isFinite(o.v)) return null;
    return { measureId: o.m, value: o.v, at: l.at };
  } catch {
    return null;
  }
}

/** The latest reading of every measure. */
export function latestReadings(logs: Iterable<LogEntry>): Map<string, Reading> {
  const out = new Map<string, Reading>();
  for (const l of logs) {
    const r = parseReading(l);
    if (!r) continue;
    const cur = out.get(r.measureId);
    if (!cur || r.at > cur.at) out.set(r.measureId, r);
  }
  return out;
}

/** The last readings of one measure, oldest first. */
export function readingsOf(logs: Iterable<LogEntry>, measureId: string, n = 12): Reading[] {
  const out: Reading[] = [];
  for (const l of logs) {
    const r = parseReading(l);
    if (r && r.measureId === measureId) out.push(r);
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-n);
}

/**
 * The value a measure stands at: its latest reading. A target with no readings yet stands at
 * its baseline; a limit with no readings is unknown.
 */
export function currentValue(m: Measure, latest: Map<string, Reading>): number | null {
  const r = latest.get(m.id);
  if (r) return r.value;
  return m.type === 'target' ? m.start : null;
}

/** Is a limit kept? Null when there is no value yet. Only for 'keep' measures. */
export function isMet(m: Measure, value: number | null): boolean | null {
  if (value === null) return null;
  if (m.type === 'target') return measureProgress(m, value) >= 1;
  return m.keep === 'below' ? value <= m.target : value >= m.target;
}

/**
 * How far a measure has come, 0 to 1. A target counts the share of the way from the baseline to
 * the target, either direction (up for revenue, down for weight), and never below 0 or above 1.
 * A limit counts 1 when kept and 0 when not (or not known yet).
 */
export function measureProgress(m: Measure, value: number | null): number {
  if (value === null) return 0;
  if (m.type === 'keep') return isMet(m, value) ? 1 : 0;
  const span = m.target - m.start;
  if (span === 0) return value === m.target ? 1 : 0;
  return Math.min(1, Math.max(0, (value - m.start) / span));
}

/** The average progress of an item's measures, 0 to 1, or null when it has none. */
export function measureScore(item: Item, latest: Map<string, Reading>): number | null {
  const list = measuresOf(item);
  if (!list.length) return null;
  return list.reduce((t, m) => t + measureProgress(m, currentValue(m, latest)), 0) / list.length;
}

/** How many of an item's measures are reached or kept. */
export function metCount(item: Item, latest: Map<string, Reading>): { met: number; total: number } {
  const list = measuresOf(item);
  return { met: list.filter((m) => isMet(m, currentValue(m, latest)) === true).length, total: list.length };
}

/** A number for people: no more than two decimals, grouped the way the device writes numbers. */
export function formatNumber(v: number, locale?: string): string {
  return v.toLocaleString(locale, { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2 });
}

/** A number with its unit: 45%, 4.2 m kr, 7 hours. */
export function formatValue(v: number | null, unit: string, locale?: string): string {
  if (v === null) return '–';
  const n = formatNumber(v, locale);
  const u = unit.trim();
  if (!u) return n;
  return u === '%' ? `${n}%` : `${n} ${u}`;
}

/** What a measure asks for, in words: "From 4 to 6 m kr", "At most 75 kg". */
export function goalText(m: Measure, locale?: string): string {
  if (m.type === 'keep') return `${m.keep === 'below' ? 'At most' : 'At least'} ${formatValue(m.target, m.unit, locale)}`;
  return `From ${formatNumber(m.start, locale)} to ${formatValue(m.target, m.unit, locale)}`;
}

/**
 * Reads a number typed by a person. Accepts a comma or a point as the decimal mark (4,5 and 4.5)
 * and spaces or the other mark as thousands separators (1 000, 1.000,5, 1,000.5).
 */
export function parseNumber(text: string): number | null {
  let s = text.trim().replace(/[\s ']/g, '').replace(/^\+/, '').replace(/−/g, '-');
  if (!s) return null;
  const comma = s.lastIndexOf(',');
  const point = s.lastIndexOf('.');
  if (comma >= 0 && point >= 0) {
    // Both marks: the last one is the decimal mark.
    const dec = comma > point ? ',' : '.';
    const thou = dec === ',' ? '.' : ',';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (comma >= 0) {
    s = s.split(',').length > 2 ? s.split(',').join('') : s.replace(',', '.');
  } else if (point >= 0 && s.split('.').length > 2) {
    s = s.split('.').join('');
  }
  if (!/^-?\d*\.?\d+$/.test(s) && !/^-?\d+\.$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

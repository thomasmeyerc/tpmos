import type { Store } from './store';
import type { Item, LogEntry, Measure, Note, NoteBlock } from './types';

/** The server side of sync, reduced to what the engine needs. */
export interface Remote {
  /** Rows changed on the server after `cursor` (null = everything), plus the new cursor. */
  pullItems(cursor: string | null): Promise<{ rows: Item[]; cursor: string | null }>;
  pullLogs(cursor: string | null): Promise<{ rows: LogEntry[]; cursor: string | null }>;
  pullNotes(cursor: string | null): Promise<{ rows: Note[]; cursor: string | null }>;
  pushItems(rows: Item[]): Promise<void>;
  pushLogs(rows: LogEntry[]): Promise<void>;
  pushNotes(rows: Note[]): Promise<void>;
}

/**
 * One round of sync: take what changed on the server, then send what changed here.
 * Pulling first means a local edit is only pushed if it is still the newest version.
 */
export async function syncOnce(store: Store, remote: Remote): Promise<{ pulled: number; pushed: number }> {
  const cursor = (key: string) => (store.meta[`cursor:${key}`] as string | undefined) ?? null;
  const [items, logs, notes] = await Promise.all([
    remote.pullItems(cursor('items')),
    remote.pullLogs(cursor('logs')),
    remote.pullNotes(cursor('notes')),
  ]);
  store.applyRemote({ items: items.rows, logs: logs.rows, notes: notes.rows });
  if (items.cursor) store.setMeta('cursor:items', items.cursor);
  if (logs.cursor) store.setMeta('cursor:logs', logs.cursor);
  if (notes.cursor) store.setMeta('cursor:notes', notes.cursor);

  const pick = <T>(ids: Set<string>, from: Map<string, T>) =>
    [...ids].map((id) => from.get(id)).filter((r): r is T => !!r);
  const out = {
    items: pick(store.dirtyItems, store.items),
    logs: pick(store.dirtyLogs, store.logs),
    notes: pick(store.dirtyNotes, store.notes),
  };
  if (out.items.length) await remote.pushItems(out.items);
  if (out.logs.length) await remote.pushLogs(out.logs);
  if (out.notes.length) await remote.pushNotes(out.notes);
  store.clearDirty(out);
  return {
    pulled: items.rows.length + logs.rows.length + notes.rows.length,
    pushed: out.items.length + out.logs.length + out.notes.length,
  };
}

/* ---------- database row shapes ---------- */

export interface ItemRow {
  id: string;
  parent_id: string | null;
  kind: string;
  title: string;
  notes: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  planned_date: string | null;
  repeat_rule: string | null;
  ongoing: boolean;
  rating: number | null;
  rated_at: string | null;
  /** Missing on a database that has not had the chore column added yet. */
  chore?: boolean;
  /** Missing on a database that has not had the measures column added yet. */
  measures?: Measure[];
  sort_order: number;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  deleted: boolean;
  server_at?: string;
}

export interface LogRow {
  id: string;
  item_id: string;
  kind: string;
  body: string;
  logged_at: string;
  updated_at: string;
  deleted: boolean;
  server_at?: string;
}

/** Postgres returns timestamps in its own format; the app compares them as ISO UTC strings. */
const iso = (t: string) => new Date(t).toISOString();

export function itemToRow(i: Item): ItemRow {
  return {
    id: i.id,
    parent_id: i.parentId,
    kind: i.kind,
    title: i.title,
    notes: i.notes,
    status: i.status,
    start_date: i.start,
    end_date: i.end,
    planned_date: i.planned,
    repeat_rule: i.repeat,
    ongoing: !!i.ongoing,
    rating: i.rating ?? null,
    rated_at: i.ratedAt ?? null,
    chore: !!i.chore,
    measures: i.measures ?? [],
    sort_order: i.sort,
    created_at: i.createdAt,
    updated_at: i.updatedAt,
    completed_at: i.completedAt,
    deleted: i.deleted,
  };
}

export function itemFromRow(r: ItemRow): Item {
  return {
    id: r.id,
    parentId: r.parent_id,
    kind: r.kind as Item['kind'],
    title: r.title,
    notes: r.notes ?? '',
    status: r.status as Item['status'],
    start: r.start_date,
    end: r.end_date,
    planned: r.planned_date,
    repeat: r.repeat_rule as Item['repeat'],
    ongoing: !!r.ongoing,
    rating: r.rating ?? null,
    ratedAt: r.rated_at ? iso(r.rated_at) : null,
    chore: !!r.chore,
    measures: Array.isArray(r.measures) ? r.measures : [],
    sort: r.sort_order,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    completedAt: r.completed_at ? iso(r.completed_at) : null,
    deleted: r.deleted,
  };
}

export function logToRow(l: LogEntry): LogRow {
  return {
    id: l.id,
    item_id: l.itemId,
    kind: l.kind,
    body: l.text,
    logged_at: l.at,
    updated_at: l.updatedAt,
    deleted: l.deleted,
  };
}

export function logFromRow(r: LogRow): LogEntry {
  return {
    id: r.id,
    itemId: r.item_id,
    kind: r.kind as LogEntry['kind'],
    text: r.body,
    at: iso(r.logged_at),
    updatedAt: iso(r.updated_at),
    deleted: r.deleted,
  };
}

export interface NoteRow {
  id: string;
  title: string;
  blocks: NoteBlock[];
  created_at: string;
  updated_at: string;
  deleted: boolean;
  server_at?: string;
}

export function noteToRow(n: Note): NoteRow {
  return {
    id: n.id,
    title: n.title,
    blocks: n.blocks,
    created_at: n.createdAt,
    updated_at: n.updatedAt,
    deleted: n.deleted,
  };
}

export function noteFromRow(r: NoteRow): Note {
  return {
    id: r.id,
    title: r.title ?? '',
    blocks: Array.isArray(r.blocks) ? r.blocks : [],
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    deleted: r.deleted,
  };
}

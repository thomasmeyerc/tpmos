import { addDays, dayOf, diffDays, fromDay } from './dates';
import { MemoryPersistence, type Persistence, type Rows } from './db';
import { newBlock } from './notes';
import {
  buildIndex,
  childrenOf,
  defaultChildKind,
  descendants,
  isUnder,
  nextSort,
  rollForward,
  type Index,
} from './tree';
import { canMeasure, parseReading, readingText } from './measures';
import { KINDS, type Day, type Item, type Kind, type LogEntry, type LogKind, type Measure, type Note, type Status } from './types';

export interface Snapshot {
  items: Map<string, Item>;
  logs: Map<string, LogEntry>;
  notes: Map<string, Note>;
  ix: Index;
  ready: boolean;
  /** True when the browser refused storage, so nothing survives closing the app. */
  volatile: boolean;
  version: number;
}

export interface Backup {
  app: 'work-os';
  exportedAt: string;
  items: Item[];
  logs: LogEntry[];
  notes?: Note[];
}

type Synced = { id: string; updatedAt: string };

export function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
}

export class Store {
  items = new Map<string, Item>();
  logs = new Map<string, LogEntry>();
  notes = new Map<string, Note>();
  ix: Index = buildIndex([]);
  dirtyItems = new Set<string>();
  dirtyLogs = new Set<string>();
  dirtyNotes = new Set<string>();
  meta: Record<string, unknown> = {};
  /** Called after every local edit so sync can schedule a push. */
  onLocalChange: (() => void) | null = null;

  private ready = false;
  private volatile = false;
  private version = 0;
  private listeners = new Set<() => void>();
  private snap: Snapshot;

  constructor(
    private persistence: Persistence,
    private clock: () => Date = () => new Date(),
  ) {
    this.snap = this.makeSnapshot();
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snap;

  async init() {
    let loaded;
    try {
      loaded = await this.persistence.loadAll();
    } catch {
      this.persistence = new MemoryPersistence();
      loaded = await this.persistence.loadAll();
    }
    this.volatile = !this.persistence.durable;
    for (const i of loaded.items) this.items.set(i.id, i);
    for (const l of loaded.logs) this.logs.set(l.id, l);
    for (const n of loaded.notes ?? []) this.notes.set(n.id, n);
    this.meta = loaded.meta;
    const dirty = (this.meta.dirty ?? {}) as { items?: string[]; logs?: string[]; notes?: string[] };
    this.dirtyItems = new Set(dirty.items ?? []);
    this.dirtyLogs = new Set(dirty.logs ?? []);
    this.dirtyNotes = new Set(dirty.notes ?? []);
    this.ready = true;
    this.publish();
    this.migrate();
  }

  /** Brings data from older versions up to date. Safe to run any number of times. */
  migrate() {
    this.migrateLevels();
    this.migrateStandards();
  }

  /**
   * Habits used to come in two sorts: repeating ones, ticked off, and ongoing "standards", rated
   * now and then. Now every habit is ticked off, so a standard becomes a daily habit.
   */
  migrateStandards() {
    const standards = [...this.items.values()].filter((i) => !i.deleted && i.kind === 'task' && i.ongoing);
    if (!standards.length) return;
    const now = dayOf(this.clock().toISOString());
    this.commit({ items: standards.map((i) => this.touch(i, asHabit(i, now))) });
  }

  /**
   * The pyramid used to have areas, and goals inside them. Now there is one goal at the top,
   * then objectives, initiatives and tasks. Data from before is moved over once:
   *  - an area goes away and what was in it moves up to the area's place, in the same order;
   *  - every goal below the top becomes an objective, and every objective an initiative.
   * A note on the top goal marks it as done, and it travels with sync, so another device never
   * shifts the levels a second time. After that only stray areas and goals (from an old version
   * of the app on another device) are tidied, without shifting anything else.
   */
  migrateLevels() {
    const live = [...this.items.values()].filter((i) => !i.deleted);
    const isArea = (i: Item) => (i.kind as string) === 'area';
    const areas = live.filter(isArea);
    const strayGoals = live.filter((i) => i.kind === 'goal' && i.parentId !== null);
    if (!areas.length && !strayGoals.length) return;
    const tops = live.filter((i) => i.kind === 'goal' && i.parentId === null);
    const shift = !this.logs.has(LEVELS_NOTE_ID) && areas.length > 0;

    const changed = new Map<string, Item>();
    const put = (cur: Item, patch: Partial<Item>) => changed.set(cur.id, { ...(changed.get(cur.id) ?? cur), ...patch });
    for (const i of live) {
      if (i.kind === 'goal' && i.parentId !== null) put(i, { kind: 'objective' });
      else if (shift && i.kind === 'objective') put(i, { kind: 'initiative' });
    }
    // Areas step aside: their contents take their place under the same parent.
    const home = (a: Item) => a.parentId ?? (tops.length === 1 ? tops[0].id : null);
    const kidsOf = (id: string | null) =>
      live.filter((i) => i.parentId === id && i.id !== id).sort((a, b) => a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
    const flatten = (list: Item[], guard = 0): Item[] =>
      list.flatMap((i) => (isArea(i) && guard < 8 ? flatten(kidsOf(i.id), guard + 1) : [i]));
    const parents = new Set(areas.map(home));
    for (const p of parents) {
      const before = kidsOf(p);
      // Areas sitting at the very top go under the top goal, after what is there.
      const lifted = p === null ? [] : areas.filter((a) => a.parentId === null && home(a) === p);
      flatten([...before, ...lifted]).forEach((i, n) => put(i, { parentId: p, sort: n }));
    }
    for (const a of areas) put(a, { deleted: true });

    const items = [...changed.values()].map((next) => this.touch(this.items.get(next.id)!, next));
    const logs: LogEntry[] = [];
    if (shift && tops.length) {
      const stamp = this.clock().toISOString();
      logs.push({
        id: LEVELS_NOTE_ID,
        itemId: tops[0].id,
        kind: 'note',
        text: 'The pyramid now has one goal at the top. Areas were removed and what was in them moved up; goals below the top became objectives, and objectives became initiatives.',
        at: stamp,
        updatedAt: stamp,
        deleted: false,
      });
    }
    this.commit({ items, logs });
  }

  /* ---------- items ---------- */

  createItem(input: Partial<Item> & { title: string; parentId: string | null }): Item {
    const parent = input.parentId ? this.ix.byId.get(input.parentId) ?? null : null;
    const stamp = this.clock().toISOString();
    const item: Item = {
      id: uuid(),
      kind: defaultChildKind(parent),
      notes: '',
      status: 'todo',
      start: null,
      end: null,
      planned: null,
      repeat: null,
      sort: nextSort(this.ix, input.parentId),
      createdAt: stamp,
      updatedAt: stamp,
      completedAt: null,
      deleted: false,
      ...input,
      title: input.title.trim(),
    };
    this.commit({ items: [item] });
    return item;
  }

  updateItem(id: string, patch: Partial<Item>) {
    const cur = this.items.get(id);
    if (!cur) return;
    this.commit({ items: [this.touch(cur, patch)] });
  }

  /**
   * Changes what level an item is on. A task cannot hold other items, and a top goal stays a
   * goal (anything else at the top level is not placed yet). Returns false when refused.
   */
  setKind(id: string, kind: Kind): boolean {
    const cur = this.ix.byId.get(id);
    if (!cur || cur.kind === kind || kindBlocked(this.ix, cur, kind)) return false;
    // A task never runs on unrated: an ongoing item made a task becomes a daily habit.
    const patch: Partial<Item> = kind === 'task' && cur.ongoing ? { kind, ...asHabit(cur, dayOf(this.clock().toISOString())) } : { kind };
    this.commit({ items: [this.touch(cur, patch)] });
    return true;
  }

  /**
   * Switches an objective or initiative between having dates and running on without an end.
   * Tasks are never ongoing: what runs on at task level is a habit, which repeats.
   */
  setOngoing(id: string, ongoing: boolean) {
    const cur = this.items.get(id);
    if (!cur || cur.kind === 'task' || !!cur.ongoing === ongoing) return;
    // An ongoing item has no status of its own; it is stored as running so nothing treats it as
    // finished, dropped or blocked. Switching back starts it as not started.
    const patch: Partial<Item> = ongoing ? { ongoing, status: 'active', completedAt: null } : { ongoing, status: 'todo' };
    this.commit({ items: [this.touch(cur, patch)] });
  }

  /**
   * Records how an ongoing item is going. Each day keeps one rating in the log, so changing
   * your mind the same day replaces it instead of adding another.
   */
  rate(id: string, rating: number) {
    const cur = this.items.get(id);
    if (!cur || rating < 1 || rating > 5) return;
    const stamp = this.clock().toISOString();
    const day = dayOf(stamp);
    const sameDay = [...this.logs.values()].find(
      (l) => !l.deleted && l.itemId === id && l.kind === 'rating' && dayOf(l.at) === day,
    );
    const log: LogEntry = sameDay
      ? { ...sameDay, text: String(rating), at: stamp, updatedAt: this.nextStamp(sameDay.updatedAt) }
      : { id: uuid(), itemId: id, kind: 'rating', text: String(rating), at: stamp, updatedAt: stamp, deleted: false };
    this.commit({ items: [this.touch(cur, { rating, ratedAt: stamp })], logs: [log] });
  }

  /* ---------- measures ---------- */

  /** Adds a measure to an objective or initiative. Returns it, or null when the item cannot carry one. */
  addMeasure(itemId: string, input: Omit<Measure, 'id'>): Measure | null {
    const cur = this.items.get(itemId);
    if (!cur || !canMeasure(cur)) return null;
    const m: Measure = { ...cleanMeasure(input), id: uuid() };
    this.commit({ items: [this.touch(cur, { measures: [...(cur.measures ?? []), m] })] });
    return m;
  }

  updateMeasure(itemId: string, measureId: string, patch: Partial<Omit<Measure, 'id'>>) {
    const cur = this.items.get(itemId);
    const list = cur?.measures ?? [];
    if (!cur || !list.some((m) => m.id === measureId)) return;
    const measures = list.map((m) => (m.id === measureId ? { ...cleanMeasure({ ...m, ...patch }), id: m.id } : m));
    this.commit({ items: [this.touch(cur, { measures })] });
  }

  /** Removes a measure and the readings recorded for it. */
  removeMeasure(itemId: string, measureId: string) {
    const cur = this.items.get(itemId);
    const list = cur?.measures ?? [];
    if (!cur || !list.some((m) => m.id === measureId)) return;
    const readings = [...this.logs.values()].filter((l) => l.itemId === itemId && parseReading(l)?.measureId === measureId);
    this.commit({
      items: [this.touch(cur, { measures: list.filter((m) => m.id !== measureId) })],
      logs: readings.map((l) => ({ ...l, deleted: true, updatedAt: this.nextStamp(l.updatedAt) })),
    });
  }

  /**
   * Records the value a measure stands at today. Each day keeps one reading per measure, so
   * correcting a number the same day replaces it instead of adding another.
   */
  recordReading(itemId: string, measureId: string, value: number): LogEntry | null {
    const cur = this.items.get(itemId);
    if (!cur || !Number.isFinite(value) || !(cur.measures ?? []).some((m) => m.id === measureId)) return null;
    const stamp = this.clock().toISOString();
    const day = dayOf(stamp);
    const text = readingText(measureId, value);
    const sameDay = [...this.logs.values()].find(
      (l) => l.itemId === itemId && parseReading(l)?.measureId === measureId && dayOf(l.at) === day,
    );
    const log: LogEntry = sameDay
      ? { ...sameDay, text, at: stamp, updatedAt: this.nextStamp(sameDay.updatedAt) }
      : { id: uuid(), itemId, kind: 'measure', text, at: stamp, updatedAt: stamp, deleted: false };
    this.commit({ logs: [log] });
    return log;
  }

  /**
   * Changing status keeps the completion time honest. Finishing a repeating task records the
   * completion in its log and moves the task to its next occurrence instead of closing it.
   */
  setStatus(id: string, status: Status) {
    const cur = this.items.get(id);
    if (!cur || cur.status === status || cur.ongoing) return;
    const stamp = this.clock().toISOString();
    if (status === 'done' && cur.repeat) {
      const log: LogEntry = {
        id: uuid(),
        itemId: id,
        kind: 'done',
        text: 'Done',
        at: stamp,
        updatedAt: stamp,
        deleted: false,
      };
      this.commit({ items: [this.touch(cur, { ...rollForward(cur, dayOf(stamp)), status: 'todo' })], logs: [log] });
      return;
    }
    this.commit({ items: [this.touch(cur, { status, completedAt: status === 'done' ? stamp : null })] });
  }

  toggleDone(id: string) {
    const cur = this.items.get(id);
    if (cur) this.setStatus(id, cur.status === 'done' ? 'todo' : 'done');
  }

  /** Deletes the item and everything below it. */
  deleteItem(id: string) {
    const cur = this.ix.byId.get(id);
    if (!cur) return;
    const doomed = [cur, ...descendants(this.ix, id)];
    this.commit({ items: doomed.map((d) => this.touch(d, { deleted: true })) });
  }

  /**
   * What was deleted, one entry per delete: the item that was deleted and how many items below
   * it went with it. Deleted items are only marked, never wiped, so all of it can come back.
   */
  deletedGroups(): { item: Item; count: number }[] {
    const out: { item: Item; count: number }[] = [];
    for (const it of this.items.values()) {
      // A removed area cannot come back; what was in it already moved up.
      if (!it.deleted || !KINDS.includes(it.kind)) continue;
      const parent = it.parentId ? this.items.get(it.parentId) : undefined;
      // A child deleted together with its parent belongs to the parent's entry.
      if (parent?.deleted && sameDelete(parent, it)) continue;
      out.push({ item: it, count: this.deletedWith(it).length - 1 });
    }
    return out.sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt));
  }

  /** The item and everything below it that was deleted in the same go. */
  private deletedWith(root: Item): Item[] {
    const kids = new Map<string, Item[]>();
    for (const it of this.items.values()) {
      if (!it.deleted || !it.parentId) continue;
      const list = kids.get(it.parentId);
      if (list) list.push(it);
      else kids.set(it.parentId, [it]);
    }
    const out: Item[] = [];
    const walk = (it: Item, guard: number) => {
      out.push(it);
      if (guard > 64) return;
      for (const k of kids.get(it.id) ?? []) if (sameDelete(root, k)) walk(k, guard + 1);
    };
    walk(root, 0);
    return out;
  }

  /** Brings back a deleted item and everything that was deleted with it. Returns how many came back. */
  restoreItem(id: string): number {
    const root = this.items.get(id);
    if (!root?.deleted) return 0;
    const back = this.deletedWith(root);
    this.commit({ items: back.map((d) => this.touch(d, { deleted: false })) });
    this.migrate();
    return back.length;
  }

  /** Files an item under a new parent (null = top level). Refuses to create a loop. */
  moveItem(id: string, parentId: string | null): boolean {
    const cur = this.ix.byId.get(id);
    if (!cur) return false;
    if (parentId) {
      const target = this.ix.byId.get(parentId);
      if (!target || target.kind === 'task' || isUnder(this.ix, target, id)) return false;
    }
    // Filing a chore under the pyramid makes it an ordinary task: chores stay outside.
    const patch: Partial<Item> = { parentId, sort: nextSort(this.ix, parentId) };
    if (parentId && cur.chore) patch.chore = false;
    this.commit({ items: [this.touch(cur, patch)] });
    return true;
  }

  /**
   * Makes a task a chore (outside the pyramid, it just needs doing) or takes the mark off. A
   * chore leaves the pyramid.
   */
  setChore(id: string, chore: boolean) {
    const cur = this.items.get(id);
    if (!cur || cur.kind !== 'task' || !!cur.chore === chore) return;
    const patch: Partial<Item> = chore
      ? { chore, parentId: null, sort: nextSort(this.ix, null) }
      : { chore };
    this.commit({ items: [this.touch(cur, patch)] });
  }

  /**
   * Takes back today's tick on a repeating habit: removes the logged completion and moves its
   * dates back so it is due today again.
   */
  /**
   * Ticks a habit off on a day, or takes the tick back. Today works as the round check does;
   * an earlier day only records (or removes) that it was done, so the next due day stays put.
   */
  setHabitDay(id: string, day: Day, done: boolean) {
    const cur = this.items.get(id);
    if (!cur || !cur.repeat) return;
    const now = dayOf(this.clock().toISOString());
    if (day > now) return;
    const that = [...this.logs.values()].filter((l) => !l.deleted && l.itemId === id && l.kind === 'done' && dayOf(l.at) === day);
    if (day === now) {
      if (done && !that.length) this.setStatus(id, 'done');
      if (!done && that.length) this.undoHabitToday(id);
      return;
    }
    if (done) {
      if (that.length) return;
      const at = new Date(fromDay(day).getTime() + 12 * 3600 * 1000).toISOString();
      const stamp = this.clock().toISOString();
      this.commit({ logs: [{ id: uuid(), itemId: id, kind: 'done', text: 'Done', at, updatedAt: stamp, deleted: false }] });
    } else if (that.length) {
      this.commit({ logs: that.map((l) => ({ ...l, deleted: true, updatedAt: this.nextStamp(l.updatedAt) })) });
    }
  }

  undoHabitToday(id: string) {
    const cur = this.items.get(id);
    if (!cur || !cur.repeat) return;
    const now = dayOf(this.clock().toISOString());
    const log = [...this.logs.values()]
      .filter((l) => !l.deleted && l.itemId === id && l.kind === 'done' && dayOf(l.at) === now)
      .sort((a, b) => b.at.localeCompare(a.at))[0];
    if (!log) return;
    const base = cur.planned ?? cur.end ?? cur.start;
    const shift = base && base > now ? diffDays(base, now) : 0;
    const move = (d: Day | null) => (d ? addDays(d, shift) : d);
    this.commit({
      items: [this.touch(cur, { start: move(cur.start), end: move(cur.end), planned: move(cur.planned) })],
      logs: [{ ...log, deleted: true, updatedAt: this.nextStamp(log.updatedAt) }],
    });
  }

  /**
   * Puts an item at a given position under a parent, as drag and drop does. `index` counts the
   * new siblings without the item itself. Returns false when the move is not allowed.
   */
  placeItem(id: string, parentId: string | null, index: number): boolean {
    const cur = this.ix.byId.get(id);
    if (!cur || placeBlocked(this.ix, cur, parentId)) return false;
    const sibs = childrenOf(this.ix, parentId).filter((s) => s.id !== id);
    const at = Math.max(0, Math.min(index, sibs.length));
    const order = [...sibs.slice(0, at), cur, ...sibs.slice(at)];
    const changed: Item[] = [];
    order.forEach((s, i) => {
      if (s.id === id) {
        if (s.sort !== i || (cur.parentId ?? null) !== parentId)
          changed.push(this.touch(s, parentId && s.chore ? { parentId, sort: i, chore: false } : { parentId, sort: i }));
      } else if (s.sort !== i) changed.push(this.touch(s, { sort: i }));
    });
    this.commit({ items: changed });
    return true;
  }

  /** Moves an item one place up (-1) or down (+1) among its siblings. */
  reorder(id: string, dir: -1 | 1) {
    const cur = this.ix.byId.get(id);
    if (!cur) return;
    const key = cur.parentId && this.ix.byId.has(cur.parentId) ? cur.parentId : null;
    const sibs = [...childrenOf(this.ix, key)];
    const from = sibs.findIndex((s) => s.id === id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= sibs.length) return;
    [sibs[from], sibs[to]] = [sibs[to], sibs[from]];
    const changed = sibs
      .map((s, i) => (s.sort === i ? null : this.touch(s, { sort: i })))
      .filter((s): s is Item => s !== null);
    this.commit({ items: changed });
  }

  /* ---------- logs ---------- */

  addLog(itemId: string, text: string, kind: LogKind = 'note'): LogEntry | null {
    const clean = text.trim();
    if (!clean || !this.items.has(itemId)) return null;
    const stamp = this.clock().toISOString();
    const log: LogEntry = { id: uuid(), itemId, kind, text: clean, at: stamp, updatedAt: stamp, deleted: false };
    this.commit({ logs: [log] });
    return log;
  }

  deleteLog(id: string) {
    const cur = this.logs.get(id);
    if (!cur) return;
    this.commit({ logs: [{ ...cur, deleted: true, updatedAt: this.nextStamp(cur.updatedAt) }] });
  }

  /* ---------- notes ---------- */

  createNote(title = ''): Note {
    const stamp = this.clock().toISOString();
    const note: Note = { id: uuid(), title, blocks: [newBlock()], createdAt: stamp, updatedAt: stamp, deleted: false };
    this.commit({ notes: [note] });
    return note;
  }

  updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'blocks'>>) {
    const cur = this.notes.get(id);
    if (!cur || cur.deleted) return;
    this.commit({ notes: [{ ...cur, ...patch, id, updatedAt: this.nextStamp(cur.updatedAt) }] });
  }

  deleteNote(id: string) {
    const cur = this.notes.get(id);
    if (!cur) return;
    this.commit({ notes: [{ ...cur, deleted: true, updatedAt: this.nextStamp(cur.updatedAt) }] });
  }

  /** A first pyramid to edit, so the app does not open empty. */
  seedStarter() {
    const stamp = this.clock().toISOString();
    const make = (n: number, parent: number | null, kind: Kind, title: string, sort: number): Item => ({
      id: starterId(n),
      parentId: parent === null ? null : starterId(parent),
      kind,
      title,
      notes: '',
      status: 'active',
      start: null,
      end: null,
      planned: null,
      repeat: null,
      sort,
      createdAt: stamp,
      updatedAt: stamp,
      completedAt: null,
      deleted: false,
    });
    const rows = [
      make(1, null, 'goal', 'Happy life', 0),
      make(2, 1, 'objective', 'Health', 0),
      make(3, 1, 'objective', 'Wealth', 1),
      make(4, 1, 'objective', 'Happiness', 2),
      make(5, 3, 'objective', 'Career development', 0),
      make(6, 3, 'objective', 'Job search', 1),
      make(7, 3, 'objective', 'Current job', 2),
    ].filter((r) => !this.items.has(r.id));
    this.commit({ items: rows });
  }

  /* ---------- backup ---------- */

  exportData(): Backup {
    return {
      app: 'work-os',
      exportedAt: this.clock().toISOString(),
      items: [...this.items.values()],
      logs: [...this.logs.values()],
      notes: [...this.notes.values()],
    };
  }

  /** Merges a backup into the current data. For each row the newer version wins. */
  importData(backup: Backup): number {
    if (backup?.app !== 'work-os' || !Array.isArray(backup.items)) throw new Error('This is not a TPMos backup file.');
    const items = backup.items.filter((r) => newer(r, this.items.get(r.id)));
    const logs = (backup.logs ?? []).filter((r) => newer(r, this.logs.get(r.id)));
    const notes = (backup.notes ?? []).filter((r) => newer(r, this.notes.get(r.id)));
    this.commit({ items, logs, notes });
    this.migrate();
    return items.length + logs.length + notes.length;
  }

  /* ---------- sync support ---------- */

  /**
   * Takes rows from the server. A remote row replaces the local one unless the local one is
   * newer; a local row that is at least matched by the server no longer needs pushing.
   */
  applyRemote(rows: Rows) {
    this.commit(
      {
        items: (rows.items ?? []).filter((r) => this.settle(r, this.items.get(r.id), this.dirtyItems)),
        logs: (rows.logs ?? []).filter((r) => this.settle(r, this.logs.get(r.id), this.dirtyLogs)),
        notes: (rows.notes ?? []).filter((r) => this.settle(r, this.notes.get(r.id), this.dirtyNotes)),
      },
      true,
    );
    this.migrate();
  }

  private settle<T extends Synced>(remote: T, local: T | undefined, dirty: Set<string>) {
    if (local && local.updatedAt > remote.updatedAt) {
      dirty.add(remote.id);
      return false;
    }
    dirty.delete(remote.id);
    return !local || remote.updatedAt > local.updatedAt;
  }

  /** Marks rows as safely on the server, unless they were edited again while the push ran. */
  clearDirty(sent: { items?: Synced[]; logs?: Synced[]; notes?: Synced[] }) {
    for (const r of sent.items ?? []) if (this.items.get(r.id)?.updatedAt === r.updatedAt) this.dirtyItems.delete(r.id);
    for (const r of sent.logs ?? []) if (this.logs.get(r.id)?.updatedAt === r.updatedAt) this.dirtyLogs.delete(r.id);
    for (const r of sent.notes ?? []) if (this.notes.get(r.id)?.updatedAt === r.updatedAt) this.dirtyNotes.delete(r.id);
    this.saveDirty();
    this.publish(false);
  }

  setMeta(key: string, value: unknown) {
    this.meta[key] = value;
    void this.persistence.setMeta(key, value);
  }

  /**
   * Marks everything on this device as waiting to be sent. Used the first time a device signs in,
   * so all of its data reaches the server, not only what changed since it was set up.
   */
  markAllDirty() {
    for (const id of this.items.keys()) this.dirtyItems.add(id);
    for (const id of this.logs.keys()) this.dirtyLogs.add(id);
    for (const id of this.notes.keys()) this.dirtyNotes.add(id);
    this.saveDirty();
    this.publish(false);
  }

  pendingCount() {
    return this.dirtyItems.size + this.dirtyLogs.size + this.dirtyNotes.size;
  }

  /* ---------- internals ---------- */

  private nextStamp(prev: string): string {
    const now = this.clock().toISOString();
    return now > prev ? now : new Date(new Date(prev).getTime() + 1).toISOString();
  }

  private touch(cur: Item, patch: Partial<Item>): Item {
    return { ...cur, ...patch, id: cur.id, updatedAt: this.nextStamp(cur.updatedAt) };
  }

  private commit(rows: Rows, remote = false) {
    const items = rows.items ?? [];
    const logs = rows.logs ?? [];
    const notes = rows.notes ?? [];
    if (!items.length && !logs.length && !notes.length) {
      if (remote) {
        this.saveDirty();
        this.publish(false);
      }
      return;
    }
    // Each changed collection becomes a new Map, so screens that remember what they last drew
    // (React's memo) see that something changed. Without this, a new note never appeared.
    if (items.length) this.items = new Map(this.items);
    if (logs.length) this.logs = new Map(this.logs);
    if (notes.length) this.notes = new Map(this.notes);
    for (const i of items) {
      this.items.set(i.id, i);
      if (!remote) this.dirtyItems.add(i.id);
    }
    for (const l of logs) {
      this.logs.set(l.id, l);
      if (!remote) this.dirtyLogs.add(l.id);
    }
    for (const n of notes) {
      this.notes.set(n.id, n);
      if (!remote) this.dirtyNotes.add(n.id);
    }
    void this.persistence.put({ items, logs, notes });
    this.saveDirty();
    this.publish(items.length > 0 || logs.length > 0);
    if (!remote) this.onLocalChange?.();
  }

  private saveDirty() {
    void this.persistence.setMeta('dirty', {
      items: [...this.dirtyItems],
      logs: [...this.dirtyLogs],
      notes: [...this.dirtyNotes],
    });
  }

  private makeSnapshot(): Snapshot {
    return {
      items: this.items,
      logs: this.logs,
      notes: this.notes,
      ix: this.ix,
      ready: this.ready,
      volatile: this.volatile,
      version: this.version,
    };
  }

  /** Typing in a note does not need the pyramid index rebuilt, so that only happens when items or logs change (logs hold the readings of measures). */
  private publish(itemsChanged = true) {
    if (itemsChanged) this.ix = buildIndex(this.items.values(), this.logs.values());
    this.version++;
    this.snap = this.makeSnapshot();
    for (const fn of this.listeners) fn();
  }
}

/** Why an item cannot be placed under this parent (null = top level), or null when it can. */
export function placeBlocked(ix: Index, item: Item, parentId: string | null): string | null {
  if (parentId === null) return item.kind === 'goal' ? null : 'Only goals can sit at the top of the pyramid.';
  if (parentId === item.id) return 'An item cannot go inside itself.';
  if (item.kind === 'goal') return 'The goal stays at the top of the pyramid.';
  const target = ix.byId.get(parentId);
  if (!target) return 'That place no longer exists.';
  if (target.kind === 'task') return 'A task cannot hold other items.';
  if (isUnder(ix, target, item.id)) return 'An item cannot go inside something that is below it.';
  return null;
}

/** Why an item cannot become this kind, or null when it can. */
export function kindBlocked(ix: Index, item: Item, kind: Kind): string | null {
  if (kind === item.kind) return null;
  if (kind === 'task' && childrenOf(ix, item.id).length > 0) return 'It has items below it, and a task cannot hold any.';
  if (item.kind === 'goal' && item.parentId === null) return 'The top goal stays a goal.';
  if (kind === 'goal') return 'There is one goal, at the top of the pyramid.';
  return null;
}

/** A measure as stored: a name, a unit without stray spaces, numbers that are numbers. */
function cleanMeasure(m: Omit<Measure, 'id'>): Omit<Measure, 'id'> {
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const out: Omit<Measure, 'id'> = {
    name: m.name.trim() || 'Untitled',
    unit: m.unit.trim(),
    type: m.type === 'keep' ? 'keep' : 'target',
    start: num(m.start),
    target: num(m.target),
  };
  if (out.type === 'keep') out.keep = m.keep === 'below' ? 'below' : 'above';
  return out;
}

function newer<T extends { updatedAt: string }>(incoming: T, existing: T | undefined) {
  return !existing || incoming.updatedAt > existing.updatedAt;
}

/** What turns a task into a habit: it repeats (daily unless it already had a rule), is due from today and is never ongoing. */
function asHabit(cur: Item, today: Day): Partial<Item> {
  return {
    ongoing: false,
    rating: null,
    ratedAt: null,
    chore: false,
    repeat: cur.repeat ?? 'daily',
    planned: cur.planned ?? today,
    status: cur.status === 'dropped' ? 'dropped' : 'todo',
    completedAt: null,
  };
}

/** The note that marks the move to one goal without areas. A fixed id, so every device writes the same one. */
export const LEVELS_NOTE_ID = '00000000-0000-4000-8000-00000000a7e2';

/** Fixed ids, so starting from the starter pyramid on two devices merges instead of duplicating. */
function starterId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Log entries for one item, newest first. */
export function logsFor(logs: Map<string, LogEntry>, itemId: string): LogEntry[] {
  const out: LogEntry[] = [];
  for (const l of logs.values()) if (!l.deleted && l.itemId === itemId) out.push(l);
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Items deleted in one go get their marks within moments of each other. */
function sameDelete(a: Item, b: Item): boolean {
  return Math.abs(Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) < 5000;
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Store } from './store';
import {
  itemFromRow,
  itemToRow,
  logFromRow,
  logToRow,
  noteFromRow,
  noteToRow,
  syncOnce,
  type ItemRow,
  type LogRow,
  type NoteRow,
  type Remote,
} from './syncCore';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False until the app has been built with the address and key of a sync database. */
export const syncConfigured = Boolean(url && key);

export type SyncPhase = 'off' | 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncState {
  phase: SyncPhase;
  email: string | null;
  lastSync: string | null;
  error: string | null;
  /** The database is missing a column this version uses (run supabase/schema.sql again). */
  needsDbUpdate: boolean;
}

let state: SyncState = {
  phase: syncConfigured ? 'signed-out' : 'off',
  email: null,
  lastSync: null,
  error: null,
  needsDbUpdate: false,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
};

export const subscribeSync = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getSyncState = () => state;

let client: SupabaseClient | null = null;
let store: Store | null = null;
let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const PAGE = 1000;
/** Re-read a little before the cursor, so a write that was still committing is not missed. */
const OVERLAP_MS = 60_000;

async function pullTable<R extends { server_at?: string }>(table: string, cursor: string | null) {
  const since = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : null;
  const rows: R[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = client!.from(table).select('*').order('server_at').order('id').range(from, from + PAGE - 1);
    if (since) q = q.gt('server_at', since);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...(data as R[]));
    if (!data || data.length < PAGE) break;
  }
  let next = cursor;
  for (const r of rows) {
    if (r.server_at && (!next || Date.parse(r.server_at) > Date.parse(next))) next = r.server_at;
  }
  return { rows, cursor: next };
}

async function pushTable(table: string, rows: object[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await client!.from(table).upsert(rows.slice(i, i + 500), { onConflict: 'id' });
    if (error) throw error;
  }
}

/** Item columns added after the first version. A database that has not been updated lacks them. */
const LATE_COLUMNS = ['chore', 'measures'] as const;
type LateColumn = (typeof LATE_COLUMNS)[number];

/** Shows the database update notice in Settings while anything waits for it. */
function refreshDbNotice() {
  const waiting = !!store && (LATE_COLUMNS.some((c) => store!.meta[`${c}-unsynced`]) || !!store.meta['readings-unsynced']);
  if (waiting !== state.needsDbUpdate) set({ needsDbUpdate: waiting });
}

const remote: Remote = {
  async pullItems(cursor) {
    const r = await pullTable<ItemRow>('items', cursor);
    return { rows: r.rows.map(itemFromRow), cursor: r.cursor };
  },
  async pullLogs(cursor) {
    const r = await pullTable<LogRow>('log_entries', cursor);
    return { rows: r.rows.map(logFromRow), cursor: r.cursor };
  },
  async pullNotes(cursor) {
    const r = await pullTable<NoteRow>('notes', cursor);
    return { rows: r.rows.map(noteFromRow), cursor: r.cursor };
  },
  async pushItems(rows) {
    let full: Record<string, unknown>[] = rows.map((r) => ({ ...itemToRow(r) }));
    const missing = new Set<LateColumn>();
    for (;;) {
      try {
        await pushTable('items', full);
        break;
      } catch (e) {
        // A database set up before chores or measures existed lacks their column. Keep syncing
        // everything else, and ask for the database update in Settings.
        const message = String((e as { message?: string })?.message ?? e);
        const col = LATE_COLUMNS.find((c) => !missing.has(c) && new RegExp(c, 'i').test(message));
        if (!col) throw e;
        missing.add(col);
        full = full.map(({ [col]: _, ...rest }) => rest);
      }
    }
    // A column that is there (again) means what was marked meanwhile has now been sent in full.
    for (const c of LATE_COLUMNS) store?.setMeta(`${c}-unsynced`, missing.has(c));
    refreshDbNotice();
  },
  async pushLogs(rows) {
    const full = rows.map(logToRow);
    try {
      await pushTable('log_entries', full);
      store?.setMeta('readings-unsynced', false);
    } catch (e) {
      // A database set up before measures existed refuses readings. Send the rest.
      const message = String((e as { message?: string })?.message ?? e);
      if (!/log_entries_kind_check/i.test(message)) throw e;
      store?.setMeta('readings-unsynced', true);
      await pushTable('log_entries', full.filter((r) => r.kind !== 'measure'));
    }
    refreshDbNotice();
  },
  pushNotes: (rows) => pushTable('notes', rows.map(noteToRow)),
};

export async function syncNow(): Promise<void> {
  if (!client || !store || !state.email) return;
  if (running) {
    again = true;
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    set({ phase: 'offline' });
    return;
  }
  running = true;
  set({ phase: 'syncing', error: null });
  // What was marked while the database lacked a column for it is sent again on every sync until
  // it has one, even when nothing else changed, so it arrives as soon as the update is run.
  if (store.meta['chore-unsynced']) {
    for (const it of store.items.values()) if (it.chore) store.dirtyItems.add(it.id);
  }
  if (store.meta['measures-unsynced']) {
    for (const it of store.items.values()) if (it.measures?.length) store.dirtyItems.add(it.id);
  }
  if (store.meta['readings-unsynced']) {
    for (const l of store.logs.values()) if (l.kind === 'measure') store.dirtyLogs.add(l.id);
  }
  try {
    await syncOnce(store, remote);
    set({ phase: 'idle', lastSync: new Date().toISOString() });
  } catch (e) {
    const message = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
    const offline = /fetch|network|load failed/i.test(message);
    set(offline ? { phase: 'offline' } : { phase: 'error', error: message });
  } finally {
    running = false;
    if (again) {
      again = false;
      void syncNow();
    }
  }
}

function soon(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

export async function initSync(s: Store) {
  store = s;
  if (!syncConfigured) return;
  client = createClient(url!, key!);
  store.onLocalChange = () => soon();

  client.auth.onAuthStateChange((_event, session) => {
    const email = session?.user.email ?? null;
    const changed = email !== state.email;
    set({ email, phase: email ? (state.phase === 'signed-out' ? 'idle' : state.phase) : 'signed-out' });
    if (email && changed) {
      // First sign-in with this account on this device: send all of its data, in full.
      if (store!.meta['sync-user'] !== email) {
        store!.markAllDirty();
        store!.setMeta('sync-user', email);
      }
      soon(0);
      listenForRemoteChanges();
    }
  });

  window.addEventListener('online', () => soon(0));
  window.addEventListener('offline', () => state.email && set({ phase: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon(0);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, 60_000);
}

let listening = false;
/** The other device's edits arrive within a second or two instead of at the next check. */
function listenForRemoteChanges() {
  if (listening || !client) return;
  listening = true;
  client
    .channel('work-os')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, () => soon(400))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'log_entries' }, () => soon(400))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => soon(400))
    .subscribe();
}

export async function signIn(email: string, password: string): Promise<string | null> {
  if (!client) return 'Sync is not set up in this build.';
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  return error ? error.message : null;
}

export async function signOut() {
  await client?.auth.signOut();
}

/** A device that gets reminders, as stored for the scheduled sender. */
export interface PushRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  time_zone: string;
  morning_at: string | null;
  evening_at: string | null;
  week_starts_on: number;
}

/** Saves this device's reminder subscription and times. Returns an error message, or null. */
export async function savePushSubscription(row: PushRow): Promise<string | null> {
  if (!client || !state.email) return 'Sign in to sync first: reminders are sent from the sync database.';
  const { error } = await client.from('push_subscriptions').upsert({ ...row, updated_at: new Date().toISOString() });
  if (!error) return null;
  return /push_subscriptions/.test(error.message) ? 'The database needs an update: run supabase/schema.sql again.' : error.message;
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  if (!client || !state.email) return;
  await client.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

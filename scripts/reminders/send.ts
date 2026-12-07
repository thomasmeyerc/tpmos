// Sends the reminders that are due. Runs every 15 minutes in GitHub Actions
// (.github/workflows/reminders.yml), so reminders arrive with the app closed.
//
//   node --import ./scripts/reminders/resolve-ts.mjs scripts/reminders/send.ts
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.
// DRY_RUN=1 prints what would be sent and changes nothing. NOW=<ISO time> pretends it is then.
// oxlint-disable no-console -- a command-line job: its log is the output.
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { setWeekStartsOn } from '../../src/lib/dates';
import { eveningReminder, isDue, localClock, morningReminder, type Reminder } from '../../src/lib/reminders';
import { itemFromRow, logFromRow, type ItemRow, type LogRow } from '../../src/lib/syncCore';
import { buildIndex } from '../../src/lib/tree';

interface SubRow {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  time_zone: string;
  morning_at: string | null;
  evening_at: string | null;
  week_starts_on: number;
  morning_sent: string | null;
  evening_sent: string | null;
}

const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};

const dry = !!process.env.DRY_RUN;
// Until the secrets are added, there is nothing to do: stop quietly instead of failing every 15 minutes.
const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', ...(dry ? [] : ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'])].filter((n) => !process.env[n]);
if (missing.length) {
  console.warn(`Reminders are not set up yet (missing ${missing.join(', ')}). Nothing sent.`);
  process.exit(0);
}
const now = process.env.NOW ? new Date(process.env.NOW) : new Date();
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
if (!dry) webpush.setVapidDetails('https://thomasmeyerc.github.io/tpmos/', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const subs = await all<SubRow>((a, b) => db.from('push_subscriptions').select('*').order('endpoint').range(a, b));
const due = subs
  .map((sub) => {
    const clock = localClock(now, sub.time_zone);
    return {
      sub,
      clock,
      morning: isDue(clock, sub.morning_at, sub.morning_sent),
      evening: isDue(clock, sub.evening_at, sub.evening_sent),
    };
  })
  .filter((d) => d.morning || d.evening);
console.log(`${subs.length} device(s), ${due.length} with a reminder due at ${now.toISOString()}`);

const since = new Date(now.getTime() - 45 * 86_400_000).toISOString();
const data = new Map<string, { items: ReturnType<typeof itemFromRow>[]; logs: ReturnType<typeof logFromRow>[] }>();
async function dataFor(userId: string) {
  let d = data.get(userId);
  if (!d) {
    const items = await all<ItemRow>((a, b) =>
      db.from('items').select('*').eq('user_id', userId).eq('deleted', false).order('id').range(a, b),
    );
    const logs = await all<LogRow>((a, b) =>
      db.from('log_entries').select('*').eq('user_id', userId).eq('kind', 'done').eq('deleted', false).gte('logged_at', since).order('id').range(a, b),
    );
    d = { items: items.map(itemFromRow), logs: logs.map(logFromRow) };
    data.set(userId, d);
  }
  return d;
}

async function send(sub: SubRow, r: Reminder): Promise<'sent' | 'gone' | 'failed'> {
  if (dry) {
    console.log(`  would send to …${sub.endpoint.slice(-12)}: ${r.title} | ${r.body.replace(/\n/g, ' / ')}`);
    return 'sent';
  }
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(r), {
      TTL: 60 * 60 * 3,
      urgency: 'normal',
      topic: r.tag,
    });
    return 'sent';
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    console.error(`  push failed (${status ?? 'no status'}) for …${sub.endpoint.slice(-12)}`);
    return status === 404 || status === 410 ? 'gone' : 'failed';
  }
}

let failed = 0;
for (const { sub, clock, morning, evening } of due) {
  // The app's own rules read days in the device's time zone and week.
  process.env.TZ = sub.time_zone;
  setWeekStartsOn(sub.week_starts_on === 0 ? 0 : 1);
  const { items, logs } = await dataFor(sub.user_id);
  const ix = buildIndex(items);
  const update: Partial<SubRow> = {};
  let gone = false;
  for (const [kind, on, make] of [
    ['morning', morning, () => morningReminder(ix, clock.day)],
    ['evening', evening, () => eveningReminder(ix, logs, clock.day)],
  ] as const) {
    if (!on || gone) continue;
    const r = make();
    const result = r ? await send(sub, r) : 'sent';
    if (!r) console.log(`  ${kind}: nothing to say, skipped`);
    if (result === 'gone') gone = true;
    else if (result === 'failed') failed++;
    // Marked as done for today even when there was nothing to say, so it is not checked again.
    else update[`${kind}_sent`] = clock.day;
  }
  if (dry) continue;
  if (gone) {
    // The device unsubscribed or the app was removed: forget it.
    await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  } else if (Object.keys(update).length) {
    const { error } = await db.from('push_subscriptions').update(update).eq('endpoint', sub.endpoint);
    if (error) throw new Error(error.message);
  }
}
if (failed) process.exitCode = 1;

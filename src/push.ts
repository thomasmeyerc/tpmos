import { getSettings, subscribeSettings, updateSettings } from './lib/settings';
import { removePushSubscription, savePushSubscription, syncConfigured } from './lib/sync';

/**
 * Reminders as push notifications. The app subscribes this device and stores the subscription
 * with the chosen times in the sync database; a scheduled job (.github/workflows/reminders.yml)
 * sends the reminders, so they arrive with the app closed.
 */

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

export type PushSupport = 'ok' | 'no-sync' | 'not-installed' | 'unsupported';

/** Whether this device can get reminders, and if not, why. */
export function pushSupport(): PushSupport {
  if (!syncConfigured || !VAPID) return 'no-sync';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installed =
    window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  // On iPhone, web apps only get notifications once added to the Home Screen.
  if (ios && !installed) return 'not-installed';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return 'ok';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('The offline worker is not running yet. Reload the app and try again.');
  return navigator.serviceWorker.ready;
}

async function save(sub: PushSubscription): Promise<string | null> {
  const json = sub.toJSON();
  const s = getSettings();
  return savePushSubscription({
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? '',
    auth: json.keys?.auth ?? '',
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    morning_at: s.morningAt,
    evening_at: s.eveningAt,
    week_starts_on: s.weekStartsOn,
  });
}

/** Asks for permission, subscribes this device and saves it. Returns an error message, or null. */
export async function enableReminders(): Promise<string | null> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return 'Notifications are not allowed for TPMos. Turn them on in the system settings.';
    const reg = await registration();
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID!) }));
    const error = await save(sub);
    if (error) return error;
    updateSettings({ reminders: true });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export async function disableReminders(): Promise<void> {
  updateSettings({ reminders: false });
  try {
    const sub = await (await registration()).pushManager.getSubscription();
    if (!sub) return;
    await removePushSubscription(sub.endpoint);
    await sub.unsubscribe();
  } catch {
    // Turned off on this device either way; a stale row is cleaned up when a send fails.
  }
}

/** Sends the new times (or time zone) along with the subscription. */
export async function updateReminderTimes(): Promise<string | null> {
  if (!getSettings().reminders) return null;
  try {
    const sub = await (await registration()).pushManager.getSubscription();
    return sub ? save(sub) : enableReminders();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Shows a notification right away on this device, to check that they come through. */
export async function testReminder(): Promise<string | null> {
  try {
    const reg = await registration();
    await reg.showNotification('TPMos reminders are on', {
      body: 'This is how reminders will look.',
      icon: 'icons/icon-192.png',
      tag: 'test',
    });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Keeps the stored subscription in step with the settings the sender reads besides the times:
 * the start of the week decides which day ends a weekly habit's week.
 */
export function watchReminderSettings() {
  let week = getSettings().weekStartsOn;
  return subscribeSettings(() => {
    const s = getSettings();
    if (s.weekStartsOn === week) return;
    week = s.weekStartsOn;
    if (s.reminders && pushSupport() === 'ok') void updateReminderTimes();
  });
}

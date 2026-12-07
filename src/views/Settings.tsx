import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, KindIcon } from '../components/bits';
import { dayOf, formatTime, relativeDate, toDay } from '../lib/dates';
import {
  DEFAULT_LEVEL_NAMES,
  MENU_VIEWS,
  resetSettings,
  updateSettings,
  type Accent,
  type MenuView,
  type Settings as Prefs,
} from '../lib/settings';
import { KINDS } from '../lib/types';
import { signIn, signOut, syncConfigured, syncNow } from '../lib/sync';
import { store, takeSyncWanted, useData, useSettings, useSync } from '../state';
import { ViewHead } from './ViewHead';

declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

/** "2 Dec 2026, 21:45": when this copy of the app was built and published. */
function built() {
  const d = new Date(__BUILD_TIME__);
  return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}, ${formatTime(d)}`;
}

function when(iso: string) {
  const d = new Date(iso);
  return `${relativeDate(toDay(d)).toLowerCase()} at ${formatTime(d)}`;
}

function SyncPanel() {
  const sync = useSync();
  useData();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = store.pendingCount();

  if (!syncConfigured) {
    return (
      <p>
        Sync is not connected yet, so your data is stored on this device only. It becomes available
        once the app is linked to a sync database.
      </p>
    );
  }

  if (!sync.email) {
    return (
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(await signIn(email, password));
          setBusy(false);
        }}
      >
        <p>Sign in to keep this device in step with your other one.</p>
        <label>
          Email
          <input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="warn">Sign-in failed: {error}</p>}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Signing in' : 'Sign in'}
        </button>
      </form>
    );
  }

  const status =
    sync.phase === 'syncing'
      ? 'Syncing now.'
      : sync.phase === 'offline'
        ? `Offline. ${pending ? `${pending} ${pending === 1 ? 'change waits' : 'changes wait'} on this device and will be sent when the connection is back.` : 'Nothing is waiting to be sent.'}`
        : sync.phase === 'error'
          ? `Sync failed: ${sync.error}. Your changes are safe on this device and will be sent on the next try.`
          : sync.lastSync
            ? `In sync. Last checked ${when(sync.lastSync)}.`
            : 'Signed in.';

  return (
    <div className="form">
      <p>
        Signed in as <strong>{sync.email}</strong>.
      </p>
      <p className={sync.phase === 'error' ? 'warn' : undefined}>{status}</p>
      {sync.needsDbUpdate && (
        <p className="warn">
          The sync database needs a small update before chores sync between devices. Everything else still syncs. Open
          the SQL editor in Supabase and run supabase/schema.sql from the app's code again; it is safe to run twice.
        </p>
      )}
      <div className="btnrow">
        <button type="button" className="btn btn-primary" onClick={() => void syncNow()} disabled={sync.phase === 'syncing'}>
          Sync now
        </button>
        <button type="button" className="btn" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function deletedWhen(iso: string): string {
  const d = relativeDate(dayOf(iso));
  const day = d === 'Today' || d === 'Yesterday' ? d.toLowerCase() : `on ${d}`;
  return `${day} at ${formatTime(new Date(iso))}`;
}

/** Everything deleted, newest first, each with a button to bring it back with what was below it. */
function DeletedPanel() {
  useData(); // Re-render when items change.
  const [all, setAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const groups = store.deletedGroups();
  const shown = all ? groups : groups.slice(0, 10);
  return (
    <div className="form">
      <p>Deleting never wipes anything. Restore brings an item back where it was, with everything that was deleted along with it.</p>
      {groups.length === 0 ? (
        <p className="hint">Nothing has been deleted.</p>
      ) : (
        <ul className="deleted-list">
          {shown.map(({ item, count }) => (
            <li key={item.id}>
              <KindIcon kind={item.kind} />
              <span className="deleted-name">
                <strong>{item.title || 'Untitled'}</strong>
                <span className="hint">
                  {count > 0 ? `and ${count} ${count === 1 ? 'item' : 'items'} below it · ` : ''}deleted {deletedWhen(item.updatedAt)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-small"
                onClick={() => {
                  const n = store.restoreItem(item.id);
                  setMessage(`Restored “${item.title || 'Untitled'}”${n > 1 ? ` and ${n - 1} ${n - 1 === 1 ? 'item' : 'items'} below it` : ''}.`);
                }}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {groups.length > shown.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {groups.length}
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function BackupPanel() {
  const file = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);

  const download = () => {
    const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tpmos-backup-${toDay(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const restore = async (f: File) => {
    try {
      const n = store.importData(JSON.parse(await f.text()));
      setMessage(n ? `Restored ${n} ${n === 1 ? 'entry' : 'entries'} from the backup.` : 'Everything in that backup is already here.');
    } catch (e) {
      setMessage(`That file could not be restored: ${e instanceof Error ? e.message : 'it is not readable'}`);
    }
  };

  return (
    <div className="form">
      <p>A backup is one file with your whole pyramid, notes and logs. Restoring merges it with what is here and never deletes anything.</p>
      <div className="btnrow">
        <button type="button" className="btn" onClick={download}>
          Download backup
        </button>
        <button type="button" className="btn" onClick={() => file.current?.click()}>
          Restore from backup
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void restore(f);
            e.target.value = '';
          }}
        />
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

const VIEW_NAME: Record<MenuView, string> = {
  pyramid: 'Pyramid',
  today: 'To do',
  habits: 'Habits',
  timeline: 'Timeline',
  review: 'Review',
  stats: 'Statistics',
  inbox: 'Inbox',
  notes: 'Notes',
};

const VIEW_ICON: Record<MenuView, string> = {
  pyramid: 'pyramid',
  today: 'todo',
  habits: 'habit',
  timeline: 'timeline',
  review: 'review',
  stats: 'stats',
  inbox: 'inbox',
  notes: 'notes',
};

const ACCENTS: { id: Accent; name: string }[] = [
  { id: 'amber', name: 'Amber' },
  { id: 'blue', name: 'Blue' },
  { id: 'violet', name: 'Violet' },
  { id: 'graphite', name: 'Graphite' },
];

/** One setting: what it is on the left, the control on the right (below it on a phone). */
function Row({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id?: string }) {
  return (
    <div className="setrow">
      <div className="setrow-text">
        <label className="setrow-label" htmlFor={id}>
          {label}
        </label>
        {hint && <p className="setrow-hint">{hint}</p>}
      </div>
      <div className="setrow-control">{children}</div>
    </div>
  );
}

function Choice<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg seg-small" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={value === o.value}
          className={`seg-btn${value === o.value ? ' is-on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' is-on' : ''}`} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2 className="section-title">{title}</h2>
      <div className="sheet setgroup">{children}</div>
    </section>
  );
}

/** The menu in order: move items up or down, hide them, and choose which four sit in the iPhone tab bar. */
function MenuEditor({ s }: { s: Prefs }) {
  const hidden = MENU_VIEWS.filter((v) => !s.menu.includes(v));
  const move = (v: MenuView, dir: -1 | 1) => {
    const menu = [...s.menu];
    const i = menu.indexOf(v);
    const j = i + dir;
    if (j < 0 || j >= menu.length) return;
    [menu[i], menu[j]] = [menu[j], menu[i]];
    updateSettings({ menu });
  };
  const toggleTab = (v: MenuView) => {
    const tabs = s.tabs.includes(v) ? s.tabs.filter((t) => t !== v) : [...s.tabs, v];
    if (tabs.length > 4) return;
    // Tabs keep the menu order.
    updateSettings({ tabs: s.menu.filter((m) => tabs.includes(m)) });
  };
  return (
    <div className="menued">
      <ol className="menued-list">
        {s.menu.map((v, i) => (
          <li key={v}>
            <Icon name={VIEW_ICON[v]} />
            <span className="menued-name">{VIEW_NAME[v]}</span>
            <label className="toggle menued-tab" title="Show in the iPhone tab bar (up to four)">
              <input
                type="checkbox"
                checked={s.tabs.includes(v)}
                disabled={!s.tabs.includes(v) && s.tabs.length >= 4}
                onChange={() => toggleTab(v)}
              />
              iPhone tab
            </label>
            <button type="button" className="iconbtn" aria-label={`Move ${VIEW_NAME[v]} up`} disabled={i === 0} onClick={() => move(v, -1)}>
              <Icon name="up" size={16} />
            </button>
            <button type="button" className="iconbtn" aria-label={`Move ${VIEW_NAME[v]} down`} disabled={i === s.menu.length - 1} onClick={() => move(v, 1)}>
              <Icon name="down" size={16} />
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={s.menu.length === 1}
              onClick={() => updateSettings({ menu: s.menu.filter((m) => m !== v) })}
            >
              Hide
            </button>
          </li>
        ))}
      </ol>
      {hidden.length > 0 && (
        <div className="menued-hidden">
          <span className="hint">Hidden:</span>
          {hidden.map((v) => (
            <button type="button" key={v} className="pill" onClick={() => updateSettings({ menu: [...s.menu, v] })}>
              <Icon name="plus" size={14} /> {VIEW_NAME[v]}
            </button>
          ))}
        </div>
      )}
      <p className="hint">The iPhone tab bar has room for four. Everything else in the menu is under “More”.</p>
    </div>
  );
}

export function Settings() {
  const s = useSettings();
  const [confirmReset, setConfirmReset] = useState(false);
  const syncRef = useRef<HTMLElement>(null);

  // Opened from "Sign in to sync": show the form with the cursor in the email field.
  useEffect(() => {
    if (!takeSyncWanted()) return;
    syncRef.current?.scrollIntoView({ block: 'start' });
    syncRef.current?.querySelector<HTMLInputElement>('input[type="email"]')?.focus();
  }, []);
  const set = updateSettings;

  return (
    <div className="view settings">
      <ViewHead title="Settings" focus={false} summary="Changes apply at once and are kept on this device." />

      <section className="section" id="sync" ref={syncRef}>
        <h2 className="section-title">Sync between devices</h2>
        <div className="sheet pad">
          <SyncPanel />
        </div>
      </section>

      <Group title="Appearance">
        <Row label="Theme">
          <Choice
            label="Theme"
            value={s.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'system', label: 'Same as device' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
        <Row label="Accent colour" hint="Marks today, what is in progress and your focus.">
          <div className="swatches" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button
                type="button"
                key={a.id}
                role="radio"
                aria-checked={s.accent === a.id}
                aria-label={a.name}
                title={a.name}
                className={`swatch swatch-${a.id}${s.accent === a.id ? ' is-on' : ''}`}
                onClick={() => set({ accent: a.id })}
              >
                {s.accent === a.id && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Text size">
          <Choice
            label="Text size"
            value={s.textSize}
            onChange={(textSize) => set({ textSize })}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'default', label: 'Default' },
              { value: 'large', label: 'Large' },
              { value: 'larger', label: 'Larger' },
            ]}
          />
        </Row>
        <Row label="Spacing" hint="Compact fits more on the screen.">
          <Choice
            label="Spacing"
            value={s.density}
            onChange={(density) => set({ density })}
            options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]}
          />
        </Row>
        <Row label="Expressive headings" hint="Off uses the same plain typeface for headings as for text.">
          <Switch label="Expressive headings" on={s.expressiveHeadings} onChange={(expressiveHeadings) => set({ expressiveHeadings })} />
        </Row>
        <Row label="Reduce motion" hint="Turns off animations such as opening branches.">
          <Switch label="Reduce motion" on={s.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
        </Row>
        <Row label="Typeface in notes">
          <Choice
            label="Typeface in notes"
            value={s.noteFont}
            onChange={(noteFont) => set({ noteFont })}
            options={[
              { value: 'sans', label: 'Sans' },
              { value: 'serif', label: 'Serif' },
              { value: 'mono', label: 'Mono' },
            ]}
          />
        </Row>
      </Group>

      <Group title="Menu and navigation">
        <Row label="Open on" hint="The screen TPMos shows when you open it.">
          <select
            id="startview"
            className="field field-inline"
            value={s.startView}
            onChange={(e) => set({ startView: e.target.value as Prefs['startView'] })}
          >
            <option value="last">The screen I used last</option>
            {s.menu.map((v) => (
              <option key={v} value={v}>
                {VIEW_NAME[v]}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Counts in the menu" hint="The number of tasks for today and in the inbox.">
          <Switch label="Counts in the menu" on={s.showCounts} onChange={(showCounts) => set({ showCounts })} />
        </Row>
        <div className="setrow setrow-block">
          <div className="setrow-text">
            <span className="setrow-label">Menu order</span>
          </div>
          <MenuEditor s={s} />
        </div>
      </Group>

      <Group title="Pyramid">
        <Row label="Levels open in the outline" hint="Until you open or close a branch yourself.">
          <Choice
            label="Levels open in the outline"
            value={s.openDepth}
            onChange={(openDepth) => set({ openDepth })}
            options={[
              { value: 1, label: '1' },
              { value: 2, label: '2' },
              { value: 3, label: '3' },
              { value: 99, label: 'All' },
            ]}
          />
        </Row>
        <Row label="Dates in the outline">
          <Switch label="Dates in the outline" on={s.showDates} onChange={(showDates) => set({ showDates })} />
        </Row>
        <Row label="Progress bars in the outline">
          <Switch label="Progress bars in the outline" on={s.showProgress} onChange={(showProgress) => set({ showProgress })} />
        </Row>
        <Row label="Path under each task" hint="Shows what a task belongs to in To do, Inbox and Review.">
          <Switch label="Path under each task" on={s.showPaths} onChange={(showPaths) => set({ showPaths })} />
        </Row>
        <div className="setrow setrow-block">
          <div className="setrow-text">
            <span className="setrow-label">Names of the levels</span>
            <p className="setrow-hint">Use your own words, for example “Key result” instead of “Objective”.</p>
          </div>
          <div className="levelnames">
            {KINDS.map((k) => (
              <label key={k} className="levelname">
                <KindIcon kind={k} />
                <input
                  className="field"
                  value={s.levelNames[k]}
                  placeholder={DEFAULT_LEVEL_NAMES[k]}
                  aria-label={`Name for ${DEFAULT_LEVEL_NAMES[k]}`}
                  maxLength={24}
                  onChange={(e) => set({ levelNames: { ...s.levelNames, [k]: e.target.value } })}
                />
              </label>
            ))}
          </div>
        </div>
      </Group>

      <Group title="To do and check-ins">
        <Row label="Look ahead" hint="How far “Coming up” in To do reaches.">
          <Choice
            label="Look ahead"
            value={s.horizon}
            onChange={(horizon) => set({ horizon })}
            options={[
              { value: 3, label: '3 days' },
              { value: 7, label: '7 days' },
              { value: 14, label: '14 days' },
            ]}
          />
        </Row>
        <Row label="Show what is done today">
          <Switch label="Show what is done today" on={s.showDoneToday} onChange={(showDoneToday) => set({ showDoneToday })} />
        </Row>
        <Row label="Ask to rate ongoing items after" hint="A rating older than this fades and asks for a check-in.">
          <Choice
            label="Ask to rate ongoing items after"
            value={s.checkInDays}
            onChange={(checkInDays) => set({ checkInDays })}
            options={[
              { value: 3, label: '3 days' },
              { value: 7, label: '1 week' },
              { value: 14, label: '2 weeks' },
            ]}
          />
        </Row>
      </Group>

      <Group title="Date and time">
        <Row label="Weeks start on">
          <Choice
            label="Weeks start on"
            value={s.weekStartsOn}
            onChange={(weekStartsOn) => set({ weekStartsOn })}
            options={[
              { value: 1, label: 'Monday' },
              { value: 0, label: 'Sunday' },
            ]}
          />
        </Row>
        <Row label="Clock">
          <Choice
            label="Clock"
            value={s.clock}
            onChange={(clock) => set({ clock })}
            options={[
              { value: '24h', label: '24-hour' },
              { value: '12h', label: '12-hour' },
            ]}
          />
        </Row>
      </Group>

      <section className="section">
        <h2 className="section-title">Recently deleted</h2>
        <div className="sheet pad">
          <DeletedPanel />
        </div>
      </section>
      <section className="section">
        <h2 className="section-title">Backup</h2>
        <div className="sheet pad">
          <BackupPanel />
        </div>
      </section>
      <section className="section">
        <h2 className="section-title">Install as an app</h2>
        <div className="sheet pad form">
          <p>
            <strong>iPhone:</strong> open this page in Safari, tap Share, then “Add to Home Screen”.
          </p>
          <p>
            <strong>Mac:</strong> open this page in Safari and choose File, “Add to Dock”. In Chrome or Edge, use the
            install button at the right end of the address bar.
          </p>
        </div>
      </section>

      <div className="btnrow">
        {confirmReset ? (
          <>
            <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
              Keep my settings
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                resetSettings();
                setConfirmReset(false);
              }}
            >
              Reset all settings
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setConfirmReset(true)}>
            Reset settings to default
          </button>
        )}
      </div>
      <p className="hint">
        TPMos {__APP_VERSION__}, published {built()}. Resetting settings does not touch your pyramid, notes or logs.
      </p>
    </div>
  );
}

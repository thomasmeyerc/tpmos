import { useEffect, useMemo, useState } from 'react';
import { JumpDialog, openJump } from './components/Location';
import { Popover } from './components/Menus';
import { Icon, KindIcon, QuickAdd } from './components/bits';
import { Detail } from './components/Detail';
import { PullToRefresh } from './components/PullToRefresh';
import { today } from './lib/dates';
import { syncConfigured, type SyncState } from './lib/sync';
import { isDue } from './lib/habits';
import { attentionDay, habitItems, inbox, isOpen, pathOf, todoTasks } from './lib/tree';
import { updateSettings, type MenuView } from './lib/settings';
import { applyOrder } from './lib/order';
import { useReorder } from './components/useReorder';
import { go, goToSync, openItem, setScope, store, useData, useSettings, useSync, useUi, useUpdateReady, type View } from './state';
import { About } from './views/About';
import { Inbox } from './views/Inbox';
import { Notes } from './views/Notes';
import { Pyramid } from './views/Pyramid';
import { Review } from './views/Review';
import { Settings } from './views/Settings';
import { Stats } from './views/Stats';
import { Timeline } from './views/Timeline';
import { Habits } from './views/Habits';
import { Today } from './views/Today';

interface NavItem {
  view: MenuView;
  label: string;
  icon: string;
  short?: string;
}

const NAV_ALL: NavItem[] = [
  { view: 'pyramid', label: 'Pyramid', icon: 'pyramid' },
  { view: 'today', label: 'To do', icon: 'todo' },
  { view: 'habits', label: 'Habits', icon: 'habit' },
  { view: 'timeline', label: 'Timeline', icon: 'timeline' },
  { view: 'review', label: 'Review', icon: 'review' },
  { view: 'stats', label: 'Statistics', short: 'Stats', icon: 'stats' },
  { view: 'inbox', label: 'Inbox', icon: 'inbox' },
  { view: 'notes', label: 'Notes', icon: 'notes' },
];

const navItem = (v: MenuView) => NAV_ALL.find((n) => n.view === v)!;

/** Pages about the app itself, reached from the More menu on the phone. */
const APP_VIEWS: View[] = ['about', 'settings'];

function syncLabel(sync: SyncState, pending: number): { text: string; tone: 'ok' | 'wait' | 'bad' | 'off' } {
  if (!syncConfigured) return { text: 'On this device only', tone: 'off' };
  switch (sync.phase) {
    case 'signed-out':
      return { text: 'Sign in to sync', tone: 'wait' };
    case 'syncing':
      return { text: 'Syncing', tone: 'ok' };
    case 'offline':
      return { text: pending ? `Offline, ${pending} to send` : 'Offline', tone: 'wait' };
    case 'error':
      return { text: 'Sync problem', tone: 'bad' };
    default:
      return { text: 'In sync', tone: 'ok' };
  }
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      TPMos
    </div>
  );
}

function Welcome() {
  const sync = useSync();
  return (
    <div className="view welcome">
      <Brand />
      <h1>Build your pyramid from the top down</h1>
      <p>
        One goal at the top. Below it the areas, objectives and initiatives that get you there, and at the
        bottom the tasks you do today. Every task shows what it is for.
      </p>
      <button type="button" className="btn btn-primary btn-big" onClick={() => store.seedStarter()}>
        Start with a starter pyramid
      </button>
      <p className="hint">
        Happy life, with Health, Wealth and Happiness below it, and Career development, Job search and Current
        job under Wealth. Rename and reshape everything afterwards.
      </p>
      <QuickAdd
        placeholder="Or name your own top goal"
        onAdd={(title) => store.createItem({ title, parentId: null, kind: 'goal', status: 'active' })}
      />
      {syncConfigured && !sync.email && (
        <button type="button" className="link" onClick={goToSync}>
          Already using TPMos on another device? Sign in to bring your data here
        </button>
      )}
    </div>
  );
}

export function App() {
  const data = useData();
  const ui = useUi();
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [jumping, setJumping] = useState(false);

  // ⌘K (Ctrl+K) or the Jump to buttons open the search from any screen.
  useEffect(() => {
    const open = () => setJumping(true);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setJumping(true);
      }
    };
    window.addEventListener('tpmos:jump', open);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('tpmos:jump', open);
      window.removeEventListener('keydown', key);
    };
  }, []);
  const settings = useSettings();
  const updateReady = useUpdateReady();
  // The menu follows the order and choices in Settings. The phone has room for four views and
  // "More"; everything else in the menu sits behind "More".
  const NAV = settings.menu.map(navItem);
  const TABS: View[] = settings.tabs;
  const MORE: View[] = settings.menu.filter((v) => !settings.tabs.includes(v));
  const sync = useSync();
  const { ix } = data;
  const now = today();

  const selected = ui.selectedId ? ix.byId.get(ui.selectedId) : undefined;
  // The Focus shortcuts, in the order dragged into (Settings keeps it on this device).
  const pinnedSorted = useMemo(
    () =>
      applyOrder(
        [...ix.byId.values()].filter((i) => i.pinned),
        settings.pinOrder,
        (a, b) => pathOf(ix, a.id).length - pathOf(ix, b.id).length || a.title.localeCompare(b.title),
      ),
    [ix, settings.pinOrder],
  );
  const reorder = useReorder(
    pinnedSorted.map((p) => p.id),
    (ids) => updateSettings({ pinOrder: ids }),
  );
  const pinned = reorder.order.map((id) => ix.byId.get(id)!).filter(Boolean);
  const counts = useMemo(() => {
    // To do counts what is due or planned by today; Habits counts the ones still to tick today.
    const todo = todoTasks(ix, ui.scopeId).filter((t) => {
      const d = attentionDay(t);
      return d !== null && d <= now;
    }).length;
    const habits = habitItems(ix, ui.scopeId).filter((h) => isDue(h, now)).length;
    return { today: todo, habits, inbox: inbox(ix).filter(isOpen).length };
  }, [ix, ui.scopeId, now]);

  // Every screen starts at the top, and so does a new focus.
  useEffect(() => {
    document.querySelector('.main')?.scrollTo({ top: 0 });
  }, [ui.view, ui.scopeId]);

  // A focus that was deleted (here or on the other device) falls back to everything.
  useEffect(() => {
    if (data.ready && ui.scopeId && !ix.byId.has(ui.scopeId)) setScope(null);
  }, [data.ready, ui.scopeId, ix]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal')) return;
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.matches('input, textarea, select')) el.blur();
      else openItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!data.ready) return <div className="boot" aria-busy="true" />;

  const status = syncLabel(sync, store.pendingCount());
  const empty = ix.byId.size === 0;
  /** Pages that are about the app itself, not about the data in it. */
  const standalone = ui.view === 'about' || ui.view === 'settings' || ui.view === 'notes' || ui.view === 'inbox';
  const count = (view: View) =>
    !settings.showCounts
      ? 0
      : view === 'today'
        ? counts.today
        : view === 'habits'
          ? counts.habits
          : view === 'inbox'
            ? counts.inbox
            : 0;

  const scopes = (
    <>
      <button type="button" className={`scope${ui.scopeId === null ? ' is-on' : ''}`} onClick={() => setScope(null)}>
        <Icon name="all" size={16} />
        <span>Everything</span>
      </button>
      {ui.scopeId && !pinned.some((p) => p.id === ui.scopeId) && ix.byId.get(ui.scopeId) && (
        <button type="button" className="scope is-on" onClick={() => setScope(ui.scopeId)} title="The branch you are in now">
          <KindIcon kind={ix.byId.get(ui.scopeId)!.kind} />
          <span>{ix.byId.get(ui.scopeId)!.title}</span>
        </button>
      )}
      {pinned.map((p) => (
        <button
          type="button"
          key={p.id}
          className={`scope${ui.scopeId === p.id ? ' is-on' : ''}${reorder.dragId === p.id ? ' is-lifted' : ''}`}
          onClick={() => setScope(p.id)}
          title="Drag to reorder"
          {...reorder.itemProps(p.id)}
        >
          <KindIcon kind={p.kind} />
          <span>{p.title}</span>
        </button>
      ))}
    </>
  );

  return (
    <div className={`app${selected ? ' has-detail' : ''}`}>
      <nav className="rail" aria-label="Main">
        <Brand />
        <div className="rail-nav">
          {NAV.map((n) => (
            <button
              type="button"
              key={n.view}
              className={`navbtn${ui.view === n.view ? ' is-on' : ''}`}
              aria-current={ui.view === n.view ? 'page' : undefined}
              onClick={() => go(n.view)}
            >
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {count(n.view) > 0 && <span className={`navcount${n.view === 'today' ? ' navcount-now' : ''}`}>{count(n.view)}</span>}
            </button>
          ))}
        </div>
        <div className="rail-label">Focus</div>
        <div className="rail-nav">{scopes}</div>
        {pinned.length === 0 && !empty && (
          <p className="rail-hint">Pin a branch of the pyramid to work inside it. Open an item and use the pin at the top.</p>
        )}
        <span className="spacer" />
        <button
          type="button"
          className={`navbtn${ui.view === 'about' ? ' is-on' : ''}`}
          aria-current={ui.view === 'about' ? 'page' : undefined}
          onClick={() => go('about')}
        >
          <Icon name="info" />
          <span>How it works</span>
        </button>
        <button
          type="button"
          className={`navbtn${ui.view === 'settings' ? ' is-on' : ''}`}
          aria-current={ui.view === 'settings' ? 'page' : undefined}
          aria-label={`Settings. ${status.text}`}
          onClick={() => (syncConfigured && !sync.email ? goToSync() : go('settings'))}
        >
          <span className={`syncdot syncdot-${status.tone}`} aria-hidden="true" />
          <span>{status.text}</span>
          <Icon name="settings" size={16} />
        </button>
      </nav>

      <main className="main">
        <PullToRefresh scroller=".main" />
        <div className="topbar">
          <Brand />
          <span className="spacer" />
          {syncConfigured && !sync.email && (
            <button type="button" className="btn btn-small topbar-signin" onClick={goToSync}>
              Sign in
            </button>
          )}
          {/* How it works and Settings live in the More menu on the phone; only search stays here. */}
          <button type="button" className="topbar-btn" onClick={openJump} aria-label="Jump to a place in the pyramid">
            <Icon name="search" size={22} />
          </button>
        </div>
        {!empty && !standalone && <div className="scopes" data-scroll-x>{scopes}</div>}
        {updateReady && (
          <div className="banner banner-update" role="status">
            <span>A new version of TPMos is ready.</span>
            <button type="button" className="btn btn-small btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )}
        {data.volatile && (
          <p className="banner" role="alert">
            This browser is not letting the app save data, so changes are lost when you close it. Private
            browsing does this. Open the app in a normal window.
          </p>
        )}
        {empty && !standalone ? (
          <Welcome />
        ) : (
          <>
            {ui.view === 'today' && <Today />}
            {ui.view === 'habits' && <Habits />}
            {ui.view === 'pyramid' && <Pyramid />}
            {ui.view === 'timeline' && <Timeline />}
            {ui.view === 'review' && <Review />}
            {ui.view === 'stats' && <Stats />}
            {ui.view === 'inbox' && <Inbox />}
            {ui.view === 'notes' && <Notes />}
            {ui.view === 'about' && <About />}
            {ui.view === 'settings' && <Settings />}
          </>
        )}
        <footer className="watermark">Made by TPM, for TPM</footer>
      </main>

      {selected && <Detail key={selected.id} item={selected} />}
      {jumping && <JumpDialog onClose={() => setJumping(false)} />}

      <nav
        className="tabs"
        aria-label="Main"
        style={{ gridTemplateColumns: `repeat(${NAV.filter((n) => TABS.includes(n.view)).length + 1}, 1fr)` }}
      >
        {NAV.filter((n) => TABS.includes(n.view)).map((n) => (
          <button
            type="button"
            key={n.view}
            className={`tab${ui.view === n.view ? ' is-on' : ''}`}
            aria-current={ui.view === n.view ? 'page' : undefined}
            onClick={() => {
              openItem(null);
              go(n.view);
            }}
          >
            <span className="tab-icon">
              <Icon name={n.icon} size={22} />
              {count(n.view) > 0 && <span className="tab-count">{count(n.view)}</span>}
            </span>
            {n.short ?? n.label}
          </button>
        ))}
        <button
          type="button"
          className={`tab${MORE.includes(ui.view) || APP_VIEWS.includes(ui.view) ? ' is-on' : ''}`}
          aria-haspopup="menu"
          aria-expanded={!!moreAnchor}
          aria-label={status.tone === 'bad' || status.tone === 'wait' ? `More. ${status.text}` : undefined}
          onClick={(e) => setMoreAnchor(moreAnchor ? null : e.currentTarget)}
        >
          <span className="tab-icon">
            <Icon name="more" size={22} />
            {(status.tone === 'bad' || status.tone === 'wait') && <span className={`tab-dot syncdot-${status.tone}`} aria-hidden="true" />}
          </span>
          {MORE.includes(ui.view)
            ? navItem(ui.view as MenuView).short ?? navItem(ui.view as MenuView).label
            : ui.view === 'about'
              ? 'Help'
              : ui.view === 'settings'
                ? 'Settings'
                : 'More'}
        </button>
      </nav>
      {moreAnchor && (
        <Popover anchor={moreAnchor} label="More views" onClose={() => setMoreAnchor(null)}>
          {NAV.filter((n) => MORE.includes(n.view)).map((n) => (
            <button
              type="button"
              key={n.view}
              role="menuitem"
              className={`menu-opt${ui.view === n.view ? ' is-on' : ''}`}
              onClick={() => {
                openItem(null);
                go(n.view);
                setMoreAnchor(null);
              }}
            >
              <Icon name={n.icon} size={20} />
              <span className="menu-text">
                <strong>{n.label}</strong>
              </span>
              {ui.view === n.view && <Icon name="check" size={16} />}
            </button>
          ))}
          {NAV.some((n) => MORE.includes(n.view)) && <div className="menu-sep" role="separator" />}
          <button
            type="button"
            role="menuitem"
            className={`menu-opt${ui.view === 'about' ? ' is-on' : ''}`}
            onClick={() => {
              openItem(null);
              go('about');
              setMoreAnchor(null);
            }}
          >
            <Icon name="info" size={20} />
            <span className="menu-text">
              <strong>How it works</strong>
            </span>
            {ui.view === 'about' && <Icon name="check" size={16} />}
          </button>
          <button
            type="button"
            role="menuitem"
            className={`menu-opt${ui.view === 'settings' ? ' is-on' : ''}`}
            onClick={() => {
              openItem(null);
              if (syncConfigured && !sync.email) goToSync();
              else go('settings');
              setMoreAnchor(null);
            }}
          >
            <Icon name="settings" size={20} />
            <span className="menu-text">
              <strong>Settings</strong>
              <small>
                <span className={`syncdot syncdot-${status.tone}`} aria-hidden="true" /> {status.text}
              </small>
            </span>
            {ui.view === 'settings' && <Icon name="check" size={16} />}
          </button>
        </Popover>
      )}
    </div>
  );
}

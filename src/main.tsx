import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/bricolage-grotesque';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initSettings } from './applySettings';
import { initSync } from './lib/sync';
import { watchReminderSettings } from './push';
import { go, markUpdateReady, store, type View } from './state';
import './styles.css';

initSettings();
watchReminderSettings();
void store.init().then(() => initSync(store));

// Ask the browser not to clear this app's data when the device runs low on space.
navigator.storage?.persist?.().catch(() => undefined);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // A page that already had a worker is an older version when a new worker takes over.
  const hadWorker = !!navigator.serviceWorker.controller;
  // A tapped reminder, while the app is already open: show the view it is about.
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string; view?: View }>) => {
    if (e.data?.type === 'tpmos:open' && e.data.view) go(e.data.view);
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadWorker) markUpdateReady();
  });
  window.addEventListener('load', () => {
    // Without the worker the app still runs; it only needs a connection to open.
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // An app on the home screen is often resumed rather than restarted, so check for a
        // new version whenever it comes back to the front.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => undefined);
        });
      })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

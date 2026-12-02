import '@fontsource-variable/atkinson-hyperlegible-next';
import '@fontsource-variable/bricolage-grotesque';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initSettings } from './applySettings';
import { initSync } from './lib/sync';
import { store } from './state';
import './styles.css';

initSettings();
void store.init().then(() => initSync(store));

// Ask the browser not to clear this app's data when the device runs low on space.
navigator.storage?.persist?.().catch(() => undefined);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    // Without the worker the app still runs; it only needs a connection to open.
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

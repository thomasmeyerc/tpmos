# TPMos

A personal pyramid from life goal to today's tasks. Runs as an installable web app on Mac and
iPhone. Data is stored on each device first and synced through a private Supabase database.

## Run it on this Mac

```
cd ~/Downloads/work-os
npm run dev
```

Open the address it prints (normally http://localhost:5173). Data you enter is saved in that
browser.

## Checks

```
npm run check      # everything below, in order; run it before every commit
npm run typecheck  # TypeScript, strict
npm run lint       # oxlint: real bugs are errors, React effect smells are warnings
npm test           # unit tests for the logic in src/lib (npm run test:watch while working)
npm run coverage   # the same, with a coverage floor that may only go up
npm run e2e        # browser tests on a desktop and an iPhone-sized screen
```

How the safety net works:

- Unit tests (`src/lib/*.test.ts`) cover the rules: the pyramid and its levels, To do, chores
  and habits, streaks, measures and how they set progress, the stacked layout, stats, sync conflicts, notes editing, restoring. They run on a fake clock, so they do not
  depend on today's date or the time zone.
- Browser tests (`tests/e2e/`) load the sample data from `scripts/preview-seed.js` and open
  every screen on both screen sizes. They fail on any console error and on anything wider
  than the phone screen, and they walk the main flows: add and tick a chore, tick and undo a
  habit, record an earlier habit day, add a key result and record a value, the stacked pyramid, make an item from a note, restore
  something deleted, the phone's More menu.
- GitHub Actions runs all of it on every pull request and on `main`
  (`.github/workflows/ci.yml`). A failing test report is uploaded to the run.
- `scripts/publish.sh` runs the same checks and refuses to publish when one fails.

Rules of thumb: a bug fix comes with a test that failed before the fix. A new screen or flow
gets a browser test. Coverage thresholds in `vite.config.ts` go up when coverage does.

## Connect sync (once)

1. Create a Supabase project in an EU region.
2. In the SQL editor, run `supabase/schema.sql`.
3. Under Authentication > Users, add one user (your email and a password) and mark it confirmed.
   Then turn off new sign-ups under Authentication > Sign In / Providers, so nobody else can
   create an account.
4. Copy `.env.example` to `.env.local` and fill in the project URL and the anon (publishable) key
   from Project settings > API. The anon key is meant to be public; the database only returns
   rows to the signed-in owner.
5. Publish again (`sh scripts/publish.sh`). In the app, open Settings and sign in on each device.

## Reminders (once)

Reminders are push notifications: a morning list of what is planned or due, and an evening nudge
about habits not kept yet. A scheduled GitHub Action (`.github/workflows/reminders.yml`) sends them
every 15 minutes from the sync database, so they arrive with the app closed.

1. Run `supabase/schema.sql` again in the Supabase SQL editor (it adds the `push_subscriptions` table).
2. In GitHub, Settings > Secrets and variables > Actions, add two repository secrets:
   - `SUPABASE_SERVICE_ROLE_KEY`: Supabase, Project settings > API keys, the secret (service_role) key.
   - `VAPID_PRIVATE_KEY`: the private half of the public key in `scripts/publish.sh`.
3. On iPhone, open TPMos from the Home Screen, then Settings > Reminders, and turn them on.

To try the sender without sending anything: `DRY_RUN=1 SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run reminders`.

## Published app

Live at **https://thomasmeyerc.github.io/tpmos/** (GitHub Pages, `gh-pages` branch of
`thomasmeyerc/tpmos`). The published files contain no data; your data stays on your devices
and behind the Supabase sign-in.

To publish a new version: `sh scripts/publish.sh` (runs every check, builds, pushes to `gh-pages`).

Install it:

- iPhone: open the address in Safari, tap Share, then "Add to Home Screen".
- Mac: open the address in Safari, then File > "Add to Dock".

Data entered at `http://localhost:5173` while developing lives in that browser only. Move it
with Settings > Backup: download it there, restore it in the installed app (or sign in with
sync on both).

## Where things are

- `src/lib/` data model, pyramid logic, device storage, sync engine (no UI code)
- `src/views/` Pyramid (Outline and Stacked), To do, Habits, Timeline, Statistics, Notes,
  How it works, Settings
- `src/components/` the detail panel and shared pieces
- `supabase/schema.sql` the database tables, access rules and conflict rule
- `scripts/make-icons.py` redraws the app icons

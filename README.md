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
npm test         # logic and sync tests
npm run build    # type-check and build into dist/
```

## Connect sync (once)

1. Create a Supabase project in an EU region.
2. In the SQL editor, run `supabase/schema.sql`.
3. Under Authentication > Users, add one user (your email and a password) and mark it confirmed.
   Then turn off new sign-ups under Authentication > Sign In / Providers, so nobody else can
   create an account.
4. Copy `.env.example` to `.env.local` and fill in the project URL and the anon (publishable) key
   from Project settings > API. The anon key is meant to be public; the database only returns
   rows to the signed-in owner.
5. Build again. In the app, open Settings and sign in on each device.

## Put it on the iPhone

The phone needs the app at an https address. Host the `dist/` folder on any static host
(Netlify, Cloudflare Pages, Vercel). Then:

- iPhone: open the address in Safari, Share, "Add to Home Screen".
- Mac: open it in Safari, File, "Add to Dock".

The hosted files contain no data. Your data is in the device and behind the Supabase sign-in.

## Where things are

- `src/lib/` data model, pyramid logic, device storage, sync engine (no UI code)
- `src/views/` Today, Pyramid, Timeline, Review, Inbox, Settings
- `src/components/` the detail panel and shared pieces
- `supabase/schema.sql` the database tables, access rules and conflict rule
- `scripts/make-icons.py` redraws the app icons

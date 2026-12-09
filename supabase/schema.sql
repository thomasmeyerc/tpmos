-- TPMos: database for syncing one person's pyramid between devices.
-- Run once in the Supabase SQL editor. Safe to run again.

create table if not exists public.items (
  id            uuid primary key,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id     uuid,
  -- 'area' is no longer made; it stays allowed so rows synced by older versions remain valid.
  kind          text not null check (kind in ('goal', 'area', 'objective', 'initiative', 'task')),
  title         text not null,
  notes         text not null default '',
  status        text not null check (status in ('todo', 'active', 'blocked', 'done', 'dropped')),
  start_date    date,
  end_date      date,
  planned_date  date,
  repeat_rule   text check (repeat_rule in ('daily', 'weekdays', 'weekly', 'monthly')),
  pinned        boolean not null default false,  -- no longer used; kept so older rows and devices still work
  ongoing       boolean not null default false,
  rating        smallint check (rating between 1 and 5),
  rated_at      timestamptz,
  sort_order    double precision not null default 0,
  created_at    timestamptz not null,
  updated_at    timestamptz not null,   -- set by the device that made the edit
  completed_at  timestamptz,
  deleted       boolean not null default false,
  server_at     timestamptz not null default now()  -- set by the server; devices ask "what changed since"
);

create table if not exists public.log_entries (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id     uuid not null,
  kind        text not null,
  body        text not null,
  logged_at   timestamptz not null,
  updated_at  timestamptz not null,
  deleted     boolean not null default false,
  server_at   timestamptz not null default now()
);

-- Notebook pages. The lines of a note are stored together, so the newest edit of a note wins as a whole.
create table if not exists public.notes (
  id          uuid primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  blocks      jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null,
  updated_at  timestamptz not null,
  deleted     boolean not null default false,
  server_at   timestamptz not null default now()
);

-- Devices that get reminders. The scheduled sender (.github/workflows/reminders.yml) reads this
-- with the service key; the app only ever touches the rows of the signed-in owner.
create table if not exists public.push_subscriptions (
  endpoint        text primary key,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh          text not null,
  auth            text not null,
  time_zone       text not null,
  morning_at      text,   -- 'HH:MM', or null for no morning reminder
  evening_at      text,   -- 'HH:MM', or null for no evening reminder
  week_starts_on  smallint not null default 1,
  morning_sent    date,   -- the day (in time_zone) the last one went out
  evening_sent    date,
  updated_at      timestamptz not null default now()
);

-- Added after the first version: safe to run on a database created before these existed.
alter table public.items add column if not exists ongoing boolean not null default false;
alter table public.items add column if not exists rating smallint check (rating between 1 and 5);
alter table public.items add column if not exists rated_at timestamptz;
alter table public.items add column if not exists chore boolean not null default false;
-- Key results, measures and KPIs: their definitions. Their values are 'measure' log entries.
alter table public.items add column if not exists measures jsonb not null default '[]'::jsonb;
alter table public.log_entries drop constraint if exists log_entries_kind_check;
alter table public.log_entries add constraint log_entries_kind_check
  check (kind in ('note', 'done', 'review', 'rating', 'measure'));

create index if not exists items_sync_idx on public.items (user_id, server_at);
create index if not exists log_entries_sync_idx on public.log_entries (user_id, server_at);
create index if not exists notes_sync_idx on public.notes (user_id, server_at);

-- The newest edit wins. An older edit arriving late (a device that was offline) is ignored.
create or replace function public.work_os_stamp() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.server_at := clock_timestamp();
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  return new;
end $$;

drop trigger if exists items_stamp on public.items;
create trigger items_stamp before insert or update on public.items
  for each row execute function public.work_os_stamp();

drop trigger if exists log_entries_stamp on public.log_entries;
create trigger log_entries_stamp before insert or update on public.log_entries
  for each row execute function public.work_os_stamp();

drop trigger if exists notes_stamp on public.notes;
create trigger notes_stamp before insert or update on public.notes
  for each row execute function public.work_os_stamp();

-- Let signed-in users reach the tables through the app's API. New Supabase projects no longer
-- always do this by default; the policies below still limit everyone to their own rows.
grant select, insert, update, delete on public.items, public.log_entries, public.notes, public.push_subscriptions to authenticated;
revoke all on public.items, public.log_entries, public.notes, public.push_subscriptions from anon;

-- Only the signed-in owner can read or write their rows.
alter table public.items enable row level security;
alter table public.log_entries enable row level security;
alter table public.notes enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists items_owner on public.items;
create policy items_owner on public.items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists log_entries_owner on public.log_entries;
create policy log_entries_owner on public.log_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists notes_owner on public.notes;
create policy notes_owner on public.notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists push_subscriptions_owner on public.push_subscriptions;
create policy push_subscriptions_owner on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Push changes to the other device as they happen.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'items') then
    alter publication supabase_realtime add table public.items;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'log_entries') then
    alter publication supabase_realtime add table public.log_entries;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notes') then
    alter publication supabase_realtime add table public.notes;
  end if;
end $$;

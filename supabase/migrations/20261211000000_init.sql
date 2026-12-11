-- Synced app data: one row per project or session, owned by the signed-in user.
create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  id         text        not null,
  kind       text        not null check (kind in ('project', 'session')),
  data       jsonb       not null,
  updated_at timestamptz not null,           -- when the record was edited on a device
  changed_at timestamptz not null default clock_timestamp(), -- when the server last stored it
  primary key (user_id, id)
);
create index if not exists records_user_changed on public.records (user_id, changed_at);

alter table public.records enable row level security;
create policy "own records read"   on public.records for select using (user_id = auth.uid());
create policy "own records insert" on public.records for insert with check (user_id = auth.uid());
create policy "own records update" on public.records for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.touch_changed_at() returns trigger language plpgsql as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before insert or update on public.records
  for each row execute function public.touch_changed_at();

-- Upsert a batch; a row is only replaced by an edit that is at least as new.
create or replace function public.push_records(items jsonb) returns void
language sql security invoker as $$
  insert into public.records (user_id, id, kind, data, updated_at)
  select auth.uid(), x->>'id', x->>'kind', x->'data', (x->>'updated_at')::timestamptz
  from jsonb_array_elements(items) as x
  on conflict (user_id, id) do update
    set kind = excluded.kind, data = excluded.data, updated_at = excluded.updated_at
    where excluded.updated_at >= public.records.updated_at;
$$;

-- QuickBooks connection. RLS on with no policies: only the server functions
-- (service role) can read or write tokens; the app never sees them.
create table if not exists public.qbo_connections (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  realm_id           text not null,
  company_name       text,
  access_token       text not null,
  refresh_token      text not null,
  expires_at         timestamptz not null,
  settings           jsonb not null default '{}'::jsonb,
  updated_at         timestamptz not null default now()
);
alter table public.qbo_connections enable row level security;

create table if not exists public.qbo_oauth_states (
  state      text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.qbo_oauth_states enable row level security;

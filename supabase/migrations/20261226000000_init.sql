-- Photobooth schema. Two kinds of signed-in account exist: 'admin' (people) and
-- 'booth' (one per tablet). Guests never sign in; they use the download function.

create schema if not exists private;

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'booth')),
  created_at timestamptz not null default now()
);

create or replace function private.my_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.profiles where user_id = auth.uid() $$;
revoke all on function private.my_role() from public;
grant usage on schema private to authenticated;
grant execute on function private.my_role() to authenticated;

-- Run from the SQL editor: select private.set_role('someone@example.com', 'admin');
create or replace function private.set_role(p_email text, p_role text) returns text
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(p_email);
  if v_id is null then
    raise exception 'No user with email %. Create it first under Authentication > Users.', p_email;
  end if;
  insert into public.profiles (user_id, role) values (v_id, p_role)
  on conflict (user_id) do update set role = excluded.role;
  return p_email || ' is now ' || p_role;
end $$;
revoke all on function private.set_role(text, text) from public, anon, authenticated;

-- A booth's id is its account's id.
create table public.booths (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default 'Booth',
  last_seen timestamptz,
  status jsonb not null default '{}'
);

create table public.templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  width int not null check (width > 0),
  height int not null check (height > 0),
  slots jsonb not null check (jsonb_typeof(slots) = 'array' and jsonb_array_length(slots) between 1 and 6),
  artwork_path text not null,
  enabled boolean not null default false,
  sort int not null default 0,
  updated_at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1);

create table public.sessions (
  id uuid primary key,
  token text not null unique check (length(token) >= 20),
  booth_id uuid references public.booths (id) on delete set null,
  template_name text not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  print_status text not null default 'pending' check (print_status in ('pending', 'printed', 'failed')),
  final_path text,
  photo_paths jsonb not null default '[]',
  deleted_at timestamptz
);
create index sessions_created_idx on public.sessions (created_at desc);
create index sessions_expiry_idx on public.sessions (expires_at) where deleted_at is null;

create table public.events (
  id uuid primary key,
  booth_id uuid not null references public.booths (id) on delete cascade,
  at timestamptz not null,
  level text not null check (level in ('info', 'warn', 'error')),
  code text not null,
  message text not null,
  detail jsonb
);
create index events_at_idx on public.events (at desc);

create table public.commands (
  id uuid primary key default gen_random_uuid(),
  booth_id uuid not null references public.booths (id) on delete cascade,
  kind text not null check (kind in ('test_print', 'test_camera', 'reload', 'retry', 'reprint', 'forget')),
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  result text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index commands_queue_idx on public.commands (booth_id, created_at) where status = 'queued';

alter table public.profiles enable row level security;
alter table public.booths enable row level security;
alter table public.templates enable row level security;
alter table public.settings enable row level security;
alter table public.sessions enable row level security;
alter table public.events enable row level security;
alter table public.commands enable row level security;

revoke all on public.profiles, public.booths, public.templates, public.settings,
  public.sessions, public.events, public.commands from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.booths, public.templates,
  public.sessions, public.events, public.commands to authenticated;
grant select, update on public.settings to authenticated;
grant all on public.profiles, public.booths, public.templates, public.settings,
  public.sessions, public.events, public.commands to service_role;

create policy "read own role" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "admin all" on public.booths for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
create policy "admin all" on public.templates for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
create policy "admin all" on public.settings for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
create policy "admin all" on public.sessions for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
create policy "admin all" on public.events for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');
create policy "admin all" on public.commands for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');

create policy "booth reads" on public.templates for select to authenticated
  using ((select private.my_role()) = 'booth');
create policy "booth reads" on public.settings for select to authenticated
  using ((select private.my_role()) = 'booth');
create policy "booth own row" on public.booths for all to authenticated
  using ((select private.my_role()) = 'booth' and id = (select auth.uid()))
  with check ((select private.my_role()) = 'booth' and id = (select auth.uid()));
create policy "booth adds sessions" on public.sessions for insert to authenticated
  with check ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));
create policy "booth reads own sessions" on public.sessions for select to authenticated
  using ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));
create policy "booth updates own sessions" on public.sessions for update to authenticated
  using ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()))
  with check ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));
create policy "booth adds events" on public.events for insert to authenticated
  with check ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));
create policy "booth reads own commands" on public.commands for select to authenticated
  using ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));
create policy "booth finishes own commands" on public.commands for update to authenticated
  using ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()))
  with check ((select private.my_role()) = 'booth' and booth_id = (select auth.uid()));

-- Storage: both buckets are private. 'assets' holds artwork and backgrounds,
-- 'photos' holds guests' pictures under <booth id>/<session id>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('assets', 'assets', false, 15728640, array['image/png', 'image/jpeg', 'image/webp']),
  ('photos', 'photos', false, 15728640, array['image/jpeg'])
on conflict (id) do nothing;

create policy "assets: signed-in roles read" on storage.objects for select to authenticated
  using (bucket_id = 'assets' and (select private.my_role()) in ('admin', 'booth'));
create policy "assets: admin adds" on storage.objects for insert to authenticated
  with check (bucket_id = 'assets' and (select private.my_role()) = 'admin');
create policy "assets: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'assets' and (select private.my_role()) = 'admin');
create policy "photos: booth adds its own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (select private.my_role()) = 'booth'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos: admin reads" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (select private.my_role()) = 'admin');
create policy "photos: admin deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (select private.my_role()) = 'admin');

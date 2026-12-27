-- One link for all photos of an event. An album is a stretch of time, so photos
-- that arrive late join it, and deleted ones leave it, without any upkeep.
create table public.albums (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (length(token) >= 20),
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  created_at timestamptz not null default now()
);

alter table public.albums enable row level security;
revoke all on public.albums from anon, authenticated;
grant select, insert, update, delete on public.albums to authenticated;
grant all on public.albums to service_role;

create policy "admin all" on public.albums for all to authenticated
  using ((select private.my_role()) = 'admin') with check ((select private.my_role()) = 'admin');

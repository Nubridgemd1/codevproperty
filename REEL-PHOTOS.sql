-- REEL-PHOTOS.sql
-- Admin-curated photos for the landing-page photo reel ("Inside the developments").
-- When this table has rows, the home reel shows these admin-chosen photos instead of
-- the automatic listing photos. Public can read (to render the reel); only admins write.
--
-- Run once in the Supabase SQL editor.

create table if not exists public.codev_reel (
  id         uuid primary key default gen_random_uuid(),
  img        text not null,              -- image data URL (or https URL)
  title      text,
  location   text,
  href       text,                       -- optional link target (e.g. #/opp/<id>)
  sort       integer default 0,
  created_at timestamptz default now()
);

create index if not exists codev_reel_order_idx on public.codev_reel (sort asc, created_at asc);

alter table public.codev_reel enable row level security;

-- Anyone may read the reel photos (the public home page renders them).
drop policy if exists codev_reel_read on public.codev_reel;
create policy codev_reel_read on public.codev_reel
  for select using (true);

-- Only an admin (profiles.role = 'admin') may add / edit / remove reel photos.
drop policy if exists codev_reel_admin_write on public.codev_reel;
create policy codev_reel_admin_write on public.codev_reel
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- SUBSCRIPTIONS.sql
-- Developer listing / subscription / advertising checkout — order records.
-- The frontend (db.orders) writes here; if this table is absent it degrades gracefully to
-- localStorage, so running this is what makes orders visible to admins across devices.
--
-- Run once in the Supabase SQL editor.

create table if not exists public.codev_orders (
  id           uuid primary key default gen_random_uuid(),
  ref          text,
  kind         text,                 -- subscription | advertising | payment
  item_id      text,
  item_name    text,
  billing      text,                 -- monthly | quarterly | annual (subscriptions)
  base_amount  numeric default 0,
  discount     numeric default 0,
  total        numeric default 0,
  currency     text default 'NGN',
  voucher_code text,
  status       text default 'pending', -- pending | active | paid | cancelled
  method       text,                   -- card | bank_transfer | complimentary
  user_email   text,
  user_id      uuid,
  meta         jsonb default '{}'::jsonb,
  created_at   timestamptz default now()
);

create index if not exists codev_orders_user_idx on public.codev_orders (user_id);
create index if not exists codev_orders_created_idx on public.codev_orders (created_at desc);

alter table public.codev_orders enable row level security;

-- A signed-in developer creates their own orders.
drop policy if exists codev_orders_insert_own on public.codev_orders;
create policy codev_orders_insert_own on public.codev_orders
  for insert to authenticated
  with check (user_id = auth.uid());

-- Owners read their own orders.
drop policy if exists codev_orders_select_own on public.codev_orders;
create policy codev_orders_select_own on public.codev_orders
  for select to authenticated
  using (user_id = auth.uid());

-- Admins read everything (profiles.role = 'admin') — for confirming transfers & revenue.
drop policy if exists codev_orders_admin_read on public.codev_orders;
create policy codev_orders_admin_read on public.codev_orders
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- Admins update status (confirm a bank transfer, cancel, etc.).
drop policy if exists codev_orders_admin_update on public.codev_orders;
create policy codev_orders_admin_update on public.codev_orders
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

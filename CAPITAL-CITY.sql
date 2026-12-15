-- ============================================================================
-- CoDev — Capital City Estates (reseller storefront)  (production)
-- CoDev is the reseller of record for Capital City Development Ltd estates:
-- buyers browse and reserve entirely on CoDev; Capital City fulfils (plot
-- allocation + title) on the back end. Two tables:
--   cc_estates       — the estates shown in the "Capital City Estates" tab
--                      (PUBLIC read, admin write). Until this runs, the site
--                      falls back to the bundled SEED in capitalcity.js.
--   cc_reservations  — on-site reservations (anon INSERT, admin read). A new
--                      reservation emails the CoDev team and acknowledges the
--                      buyer. No money moves here — payment is Phase 3.
--
-- Run ONCE in the Supabase SQL editor as the PROJECT-OWNING account
-- (project ref zfjwbdfaxgvdwepmkwce). Safe to re-run (idempotent).
-- Email requires public._resend_key() from ADMIN-NOTIFICATIONS.sql (run first).
-- ============================================================================

-- 1) ESTATES -----------------------------------------------------------------
create table if not exists public.cc_estates (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  name        text not null,
  developer   text not null default 'Capital City Development Ltd',
  state       text,
  location    text,
  plot_sizes  text,
  deposit_pct numeric not null default 30,     -- % of land price to reserve
  title       text,                            -- title docs, '·'-separated
  description text,
  landmarks   text,
  image_url   text,                            -- estate cover (scene path or admin-uploaded data URL)
  plans       jsonb not null default '[]'::jsonb,  -- [{size,term,price}]
  featured    boolean not null default false,
  active      boolean not null default true,
  sort        int not null default 100,
  created_at  timestamptz not null default now()
);

-- Add the cover column on installs created before photos were supported.
alter table public.cc_estates add column if not exists image_url text;
-- Live-sync support: ext_id links an admin override row to a propertytrade.com.ng listing;
-- price allows an optional admin price override. Unique ext_id enables upsert-by-ext_id.
alter table public.cc_estates add column if not exists ext_id text;
alter table public.cc_estates add column if not exists price numeric;
create unique index if not exists cc_estates_ext_id_key on public.cc_estates (ext_id);

alter table public.cc_estates enable row level security;

-- Public read (only active estates); admin full write.
drop policy if exists cc_estates_read on public.cc_estates;
create policy cc_estates_read on public.cc_estates
  for select to anon, authenticated using (active = true);

drop policy if exists cc_estates_admin_all on public.cc_estates;
create policy cc_estates_admin_all on public.cc_estates
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- 2) RESERVATIONS ------------------------------------------------------------
create table if not exists public.cc_reservations (
  id             uuid primary key default gen_random_uuid(),
  ref            text unique,
  estate_slug    text,
  estate_name    text,
  developer      text,
  plot_size      text,
  plan_term      text,
  plan_price     numeric,
  deposit_amount numeric,
  buyer_name     text,
  email          text,
  phone          text,
  note           text,
  status         text not null default 'new'
                 check (status in ('new','contacted','reserved','paid','allocated','cancelled')),
  admin_notes    text,
  created_at     timestamptz not null default now()
);

alter table public.cc_reservations enable row level security;

-- Public submission: anyone may INSERT a brand-new reservation (status 'new',
-- no admin fields). No public SELECT, so reservations are never readable publicly.
drop policy if exists cc_res_insert_public on public.cc_reservations;
create policy cc_res_insert_public on public.cc_reservations
  for insert to anon, authenticated
  with check (status = 'new' and admin_notes is null);

drop policy if exists cc_res_admin_read on public.cc_reservations;
create policy cc_res_admin_read on public.cc_reservations
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists cc_res_admin_update on public.cc_reservations;
create policy cc_res_admin_update on public.cc_reservations
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- 3) Reference number (CC-XXXXXX, unambiguous alphabet) ----------------------
create or replace function public.cc_res_set_ref() returns trigger
  language plpgsql as $$
declare a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; s text := ''; i int;
begin
  if NEW.ref is null or NEW.ref = '' then
    for i in 1..6 loop s := s || substr(a, 1 + floor(random()*length(a))::int, 1); end loop;
    NEW.ref := 'CC-' || s;
  end if;
  return NEW;
end; $$;

drop trigger if exists trg_cc_res_set_ref on public.cc_reservations;
create trigger trg_cc_res_set_ref before insert on public.cc_reservations
  for each row execute function public.cc_res_set_ref();

-- 4) Notify the CoDev team + acknowledge the buyer on a new reservation -------
create or replace function public.notify_new_cc_res() returns trigger
  language plpgsql security definer set search_path = public as $$
declare dep text := coalesce(to_char(NEW.deposit_amount, 'FM999,999,999'), '—');
        prc text := coalesce(to_char(NEW.plan_price,     'FM999,999,999'), '—');
begin
  -- a) structured alert to the team
  perform net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization','Bearer '||public._resend_key(),'Content-Type','application/json'),
    body    := jsonb_build_object(
      'from','CoDev <noreply@codevproperty.com>',
      'to',  jsonb_build_array('admin@codevproperty.com','sales@codevproperty.com'),
      'subject','New Capital City reservation · '||coalesce(NEW.ref,'')||' — '||coalesce(NEW.estate_name,''),
      'html','<p>A new estate reservation was submitted on CoDev.</p>'||
             '<p><b>Reference:</b> '||coalesce(NEW.ref,'—')||'<br>'||
             '<b>Estate:</b> '||coalesce(NEW.estate_name,'—')||' ('||coalesce(NEW.developer,'—')||')<br>'||
             '<b>Plot &amp; plan:</b> '||coalesce(NEW.plot_size,'—')||' · '||coalesce(NEW.plan_term,'—')||'<br>'||
             '<b>Land price:</b> ₦'||prc||'<br>'||
             '<b>Initial deposit (to reserve):</b> ₦'||dep||'<br>'||
             '<b>Buyer:</b> '||coalesce(NEW.buyer_name,'—')||'<br>'||
             '<b>Email:</b> '||coalesce(NEW.email,'—')||'<br>'||
             '<b>Phone:</b> '||coalesce(NEW.phone,'—')||'<br>'||
             '<b>Note:</b> '||coalesce(NEW.note,'—')||'</p>'||
             '<p>Confirm the plot with Capital City, then update the reservation in the '||
             '<a href="https://codevproperty.com/admin.html">admin console</a>.</p>'));
  -- b) acknowledgement to the buyer
  if NEW.email is not null and NEW.email <> '' then
    perform net.http_post(
      url     := 'https://api.resend.com/emails',
      headers := jsonb_build_object('Authorization','Bearer '||public._resend_key(),'Content-Type','application/json'),
      body    := jsonb_build_object(
        'from','CoDev <noreply@codevproperty.com>',
        'to',  jsonb_build_array(NEW.email),
        'subject','We received your reservation — CoDev ('||coalesce(NEW.ref,'')||')',
        'html','<p>Hello '||coalesce(NEW.buyer_name,'')||',</p>'||
               '<p>Thank you for reserving a plot at <b>'||coalesce(NEW.estate_name,'')||'</b> through CoDev '||
               '(reference <b>'||coalesce(NEW.ref,'')||'</b>).</p>'||
               '<p><b>Plot &amp; plan:</b> '||coalesce(NEW.plot_size,'')||' · '||coalesce(NEW.plan_term,'')||'<br>'||
               '<b>Initial deposit to reserve:</b> ₦'||dep||'</p>'||
               '<p>Our team will contact you shortly to confirm availability and arrange your deposit securely. '||
               'No payment has been taken yet.</p>'||
               '<p>— The CoDev team · codevproperty.com</p>'));
  end if;
  return NEW;
exception when others then return NEW;   -- never block a reservation on a mail error
end; $$;

drop trigger if exists trg_notify_new_cc_res on public.cc_reservations;
create trigger trg_notify_new_cc_res after insert on public.cc_reservations
  for each row execute function public.notify_new_cc_res();

-- 5) Seed the 8 Capital City estates (idempotent; skips any slug already there)
insert into public.cc_estates (slug,name,state,location,plot_sizes,deposit_pct,title,description,landmarks,featured,sort,plans) values
('newtown-luxury-estate','Newtown Luxury Estate','Rivers','Igbogo, Elikpokwodu, Port Harcourt, Rivers','465 SQM',30,
 '100% free from government acquisition & encumbrances · Registered Survey (layout available)',
 'A fast-growing residential hub in Port Harcourt, suitable for residential and commercial use. Instant allocation; estate layout available.',
 'Near Jesuit Memorial College, TAF City & New Airport Road',true,1,
 '[{"size":"465 SQM","term":"3 Months","price":20000000},{"size":"465 SQM","term":"6 Months","price":22000000},{"size":"465 SQM","term":"12 Months","price":25000000}]'::jsonb),
('crystal-city-asaba','Crystal City Estate Asaba','Delta','Issele-Azagba, Delta','465 SQM',30,
 'Free Deed of Conveyance · Registered Survey Plan',
 'A well-planned estate in a rapidly developing corridor of Delta State, with excellent road access and strong land-banking value.',
 'Near Coster Highway (2nd Niger Bridge Rd), Benin/Asaba Expressway, Delta State Polytechnic Ogwashi-Uku & Asaba International Airport',true,2,
 '[{"size":"465 SQM","term":"Outright","price":8000000},{"size":"465 SQM","term":"3 Months","price":9000000},{"size":"465 SQM","term":"6 Months","price":9500000},{"size":"465 SQM","term":"12 Months","price":10000000}]'::jsonb),
('mega-gardens-owerri','Mega Gardens Estate Owerri','Imo','Ogbaku, along Ejemekwuru Road, Owerri, Imo','465 SQM',30,
 'Irrevocable Power of Attorney · Registered Survey',
 'A mixed residential & commercial estate in partnership with Capital City Estate — graded access roads, solar street lights, perimeter fence, security post and instant allocation.',
 'Beside Crystal City Estate Ogbaku',true,3,
 '[{"size":"465 SQM","term":"Outright / 1 Month","price":5500000}]'::jsonb),
('capitalcity-farm-resort','CapitalCity Farm Estate & Resort','Imo','Ilile Ohaji/Egbema (Umuagwo), Imo','465 SQM',30,
 'Irrevocable Power of Attorney · Registered Survey Plan · Free from government acquisition',
 'An agricultural, relaxation and land-banking estate on 100% dry land — ideal for investors seeking affordable, appreciating land.',
 'Near Waltersmith Oil Company & Umuokanne General Hospital',true,4,
 '[{"size":"465 SQM","term":"3 Months","price":2500000},{"size":"465 SQM","term":"6 Months","price":2700000},{"size":"465 SQM","term":"12 Months","price":3000000}]'::jsonb),
('ivy-estate-phase-2-asaba','Ivy Estate Phase 2, Asaba','Delta','Abah Uno, Delta','Standard plot',30,
 'By CapitalCity Estates Asaba · documentation confirmed at reservation',
 'A secure, well-roaded estate in a fast-appreciating education corridor. Promo outright price for the first 10 plots.',
 'Near Ogwashi Palm-oil Factory, Ogwashi Nursing School, Olusegun Obasanjo Farm & Admiralty University, Ibusa',false,5,
 '[{"size":"Standard plot","term":"Outright (promo · first 10 plots)","price":3000000},{"size":"Standard plot","term":"3 Months","price":4000000},{"size":"Standard plot","term":"6 Months","price":4500000},{"size":"Standard plot","term":"12 Months","price":5000000}]'::jsonb),
('crystal-city-lite-apo-abuja','Crystal City Lite Estate, Apo-Gude Abuja','FCT - Abuja','Apo-Gude, Abuja','250 SQM · 500 SQM',30,
 'Free Deed of Conveyance · Registered Survey Plan',
 'A gated Abuja estate with tarred roads, drainage, electricity, security surveillance and an eco-friendly layout.',
 'Near Apo Legislative Quarters',false,6,
 '[{"size":"250 SQM","term":"3 Months","price":3800000},{"size":"250 SQM","term":"6 Months","price":4000000},{"size":"250 SQM","term":"12 Months","price":5000000},{"size":"500 SQM","term":"3 Months","price":7500000},{"size":"500 SQM","term":"6 Months","price":8000000},{"size":"500 SQM","term":"12 Months","price":9000000}]'::jsonb),
('crystal-city-land-of-honey-apo-abuja','Crystal City Estate, Apo-Gude Abuja','FCT - Abuja','Apo-Gude, Abuja','250 SQM · 500 SQM',30,
 'FCDA C of O · Free Deed of Conveyance · Registered Survey Plan',
 '"The Land of Honey" — a gated community with tarred access roads, drainage, electricity, security and an eco-friendly layout. Promotional pricing available.',
 'Near Apo Legislative Quarters',false,7,
 '[{"size":"250 SQM","term":"3 Months","price":3800000},{"size":"250 SQM","term":"6 Months","price":4000000},{"size":"250 SQM","term":"12 Months","price":5000000},{"size":"500 SQM","term":"3 Months","price":7500000},{"size":"500 SQM","term":"6 Months","price":8000000},{"size":"500 SQM","term":"12 Months","price":9000000}]'::jsonb),
('citadel-estate-ijaye-ibadan','Citadel Estate, Ijaye-Ibadan','Oyo','Off Moniya-Iseyin Road, Ijaye, Ibadan, Oyo','300 SQM · 500 SQM',30,
 'Documentation confirmed at reservation',
 'A fast-selling Ibadan layout on the Moniya-Iseyin corridor, close to a growing business district and public amenities.',
 'Near Ibadan LG Properties Company, Ilu Tuntun business district & Ijaye Market',false,8,
 '[{"size":"300 SQM","term":"3 Months","price":2300000},{"size":"300 SQM","term":"6 Months","price":2500000},{"size":"300 SQM","term":"12 Months","price":2900000},{"size":"500 SQM","term":"3 Months","price":3800000},{"size":"500 SQM","term":"6 Months","price":4100000},{"size":"500 SQM","term":"12 Months","price":4500000}]'::jsonb)
on conflict (slug) do nothing;

-- Give the 8 seeded estates their default scene cover (only where the admin has
-- not already uploaded a photo). The files live at /estates/<slug>.png in the
-- CoDev repo and render on the storefront and the gallery flyer.
update public.cc_estates set image_url = '/estates/' || slug || '.png'
where (image_url is null or image_url = '')
  and slug in ('newtown-luxury-estate','crystal-city-asaba','mega-gardens-owerri',
    'capitalcity-farm-resort','ivy-estate-phase-2-asaba','crystal-city-lite-apo-abuja',
    'crystal-city-land-of-honey-apo-abuja','citadel-estate-ijaye-ibadan');

-- Done. The "Capital City Estates" tab now serves these estates from the DB
-- (admin-editable), and reservations submitted on an estate page email
-- admin@codevproperty.com + sales@codevproperty.com and acknowledge the buyer.
-- Prices are indicative — verify with Capital City Development before publishing.
-- ============================================================================

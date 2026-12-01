-- LISTING-LIMITS.sql
-- Property Listing Summary & Display Standardisation — server-side (backend) half.
-- The frontend enforces the same limits (maxlength + live counters + validation);
-- this file enforces them in the database so limits hold no matter how a row is written,
-- adds the separate full-description field, and lets you review existing over-limit rows.
--
-- Limits (mirror CFG.LIMITS in data.js):
--   title        <=   60 chars, plain text (no line breaks)
--   summary      <=  250 chars, plain text (line breaks collapsed to spaces)
--   description  <= 3000 chars (full description — line breaks allowed)
--
-- Run this once in the Supabase SQL editor, then deploy the frontend.

-- 1) Separate full-description column (safe to re-run)
alter table public.properties add column if not exists description text;

-- 2) Backend enforcement: clamp title/summary/description on every insert & update.
--    This guarantees the limits regardless of the write path (PostgREST insert/patch,
--    the developer self-edit RPC, admin tools, imports, etc.) and keeps summaries plain text.
create or replace function public.enforce_listing_limits()
returns trigger
language plpgsql
as $$
begin
  if new.title is not null then
    new.title := left(btrim(regexp_replace(new.title, '[\r\n\t]+', ' ', 'g')), 60);
  end if;
  if new.summary is not null then
    -- plain text: collapse any whitespace run (incl. line breaks) to a single space, then cap
    new.summary := left(btrim(regexp_replace(new.summary, '\s+', ' ', 'g')), 250);
  end if;
  if new.description is not null then
    new.description := left(new.description, 3000);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_listing_limits on public.properties;
create trigger trg_enforce_listing_limits
  before insert or update on public.properties
  for each row execute function public.enforce_listing_limits();

-- 3) Extend the owner-gated developer self-edit function with p_description.
--    (Rebuilt from LISTING-VIDEO.sql — the previous canonical 13-arg signature — plus p_description.)
drop function if exists public.dev_update_listing_details(
  uuid, text, text, text, text, integer, text, text, numeric, jsonb, jsonb, jsonb, text);

create or replace function public.dev_update_listing_details(
  p_id            uuid,
  p_title         text    default null,
  p_location      text    default null,
  p_address       text    default null,
  p_summary       text    default null,
  p_units         integer default null,
  p_delivery_date text    default null,
  p_stage         text    default null,
  p_price_from    numeric default null,
  p_items         jsonb   default null,
  p_images        jsonb   default null,
  p_milestones    jsonb   default null,
  p_video         text    default null,
  p_description   text    default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ms jsonb;
begin
  if not exists (
    select 1 from public.properties
    where id = p_id and submitted_by = auth.uid()
  ) then
    raise exception 'Not authorized to edit this listing';
  end if;

  update public.properties set
    title          = coalesce(p_title,         title),
    location       = coalesce(p_location,      location),
    address        = coalesce(p_address,       address),
    summary        = coalesce(p_summary,       summary),
    units          = coalesce(p_units,         units),
    delivery_date  = coalesce(p_delivery_date, delivery_date),
    stage          = coalesce(p_stage,         stage),
    price_from     = coalesce(p_price_from,    price_from),
    property_items = coalesce(p_items,         property_items),
    images         = coalesce(p_images,        images),
    -- empty string clears the video; null leaves it unchanged
    video          = case when p_video is null then video
                          when p_video = ''   then null
                          else p_video end,
    -- empty string clears the description; null leaves it unchanged
    description    = case when p_description is null then description
                          when p_description = ''   then null
                          else p_description end
  where id = p_id and submitted_by = auth.uid();

  -- Milestones: schedule only; strip certification so a developer can't self-certify.
  if p_milestones is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'name',        coalesce(e->>'name', ''),
             'pct',         coalesce((e->>'pct')::numeric, 0),
             'targetDate',  coalesce(e->>'targetDate', ''),
             'status',      'pending',
             'releasedDate', null
           )), '[]'::jsonb)
      into v_ms
      from jsonb_array_elements(p_milestones) e;

    update public.properties set milestones = v_ms
    where id = p_id and submitted_by = auth.uid();
  end if;
end;
$$;

grant execute on function public.dev_update_listing_details(
  uuid, text, text, text, text, integer, text, text, numeric, jsonb, jsonb, jsonb, text, text
) to authenticated;

-- 4) REVIEW existing content that exceeds the limits (requirement 13).
--    The trigger above only clamps rows as they are next written, so nothing existing is
--    silently truncated. Run this SELECT to find rows to review/clean up; editing & saving
--    any flagged listing (or re-saving it) will bring it within the limits automatically.
--
-- select id, ref, title,
--        length(title)   as title_len,
--        length(summary) as summary_len,
--        (summary ~ '[\r\n]') as summary_has_linebreaks
-- from public.properties
-- where length(coalesce(title,''))   > 60
--    or length(coalesce(summary,'')) > 250
--    or summary ~ '[\r\n]'
-- order by greatest(length(coalesce(title,'')), length(coalesce(summary,''))) desc;

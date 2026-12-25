-- Orders: the client's fabric and finish approvals (owner, 25 Dec 2026, design version 2 approved).
--
-- ONE FINISH = ONE ROW = ONE NEXT MOVE. Each product of a Confirmed Order lists the finishes it needs (wood, metal, fabric, marble,
-- rope, wicker), each for the full product or one part. A row's state says whose turn it is and is moved only by the functions below:
--   Sales       draft (nothing chosen) · ready (choose done, not sent) · change (client wants another) · sample (client wants a real
--               sample) · ops_problem (Operations cannot make it, or asks for a detail)
--   Operations  ops_check (a custom or client-supplied finish, checked BEFORE the client sees it) · reopen (a change asked after
--               Operations accepted the final list)
--   Client      with_client
--   nobody      approved
-- A tap on Approve is kept as client_ok and becomes `approved` only when the client signs, so they can stop and come back.
--
-- WHAT IT ADDS
--   1. finish_standards            BOE's standard shades (wood, metal, marble, rope, wicker), managed by whoever manages the Fabric Library;
--                                  public bucket finish-standards (shade photos, unguessable names), like fabric-swatches.
--   2. order_finish_sheets/_items/_events/_signatures   closed tables (RLS on, no policies): reached only through functions.
--   3. Staff functions (authenticated) and three client functions (SERVICE ROLE ONLY: the app's own route calls them with the link's
--      token, so anon gains no database door).
--   4. order_approval_events.from_finish_sheet: when a sheet is in use, the Order's old Fabric / Finish status is written by it, so the
--      Orders list, dashboards and Activity stay right; a hand-made change is then refused.
-- No existing row changes. New tables and one new column: take a backup first.
--
-- ROLLBACK (by hand; the approvals recorded here are lost)
--   drop trigger order_approval_events_sheet_guard on public.order_approval_events; restore the evidence check from 20261227000000 and
--   drop column from_finish_sheet (only while no event has it); drop every function named order_finish_* and finish_standard*;
--   drop table order_finish_signatures, order_finish_events, order_finish_items, order_finish_sheets, finish_standards.

begin;

do $dep$
begin
  if to_regprocedure('public.can_view_order_submission_fabric_finish(uuid)') is null
     or to_regprocedure('public.can_edit_order_submission_fabric_finish(uuid)') is null
     or to_regprocedure('public.fabric_can_manage()') is null
     or to_regprocedure('public.operations_reviewer_can_open_order(uuid,uuid)') is null
     or to_regclass('public.order_operations_reviewers') is null
     or to_regclass('public.order_approval_events') is null
     or to_regclass('public.sample_dispatches') is null then
    raise exception 'DEPENDENCY MISSING: Orders fabric and finish, Fabric Library, Operations reviewer or Sample Tracking';
  end if;
end $dep$;


-- ═══ 1. Standard finishes ═══════════════════════════════════════════════════

create table public.finish_standards (
  id          uuid primary key default gen_random_uuid(),
  material    text not null check (material in ('wood', 'metal', 'marble', 'rope', 'wicker')),
  name        text not null check (btrim(name) <> '' and char_length(name) <= 120),
  code        text not null check (btrim(code) <> '' and char_length(code) <= 40),
  image_path  text not null check (image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  is_active   boolean not null default true,
  created_by  uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index finish_standards_code_key on public.finish_standards (material, lower(btrim(code)));
alter table public.finish_standards enable row level security;
revoke all on public.finish_standards from public, anon, authenticated;
grant select on public.finish_standards to authenticated;
create policy finish_standards_select on public.finish_standards for select to authenticated
  using ((is_active and ((select public.module_entry_open('orders')) or (select public.module_entry_open('inventory'))))
         or (select public.fabric_can_manage()));

create or replace function public.finish_standard_save(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_path text := p_data->>'image_path';
begin
  if auth.uid() is null or not public.fabric_can_manage() then
    raise exception 'FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'finish-standards' and o.name = v_path) then
    raise exception 'FINISH_INVALID: the photo has not finished uploading' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.finish_standards (material, name, code, image_path, created_by)
    values (p_data->>'material', btrim(p_data->>'name'), btrim(p_data->>'code'), v_path, auth.uid()) returning id into v_id;
  else
    update public.finish_standards
       set name = btrim(p_data->>'name'), code = btrim(p_data->>'code'), image_path = v_path,
           is_active = coalesce((p_data->>'is_active')::boolean, is_active), updated_at = now()
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'FINISH_NOT_FOUND' using errcode = 'P0002'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'FINISH_CODE_TAKEN: this code is already used for this material' using errcode = '22023';
  when check_violation or not_null_violation then raise exception 'FINISH_INVALID: a name, a code and a photo are needed' using errcode = '22023';
end $$;

create or replace function public.finish_standard_can_upload(p_name text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select auth.uid() is not null and p_name ~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$') and public.fabric_can_manage() $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('finish-standards', 'finish-standards', true, 3145728, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy finish_standards_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'finish-standards' and public.finish_standard_can_upload(name));


-- ═══ 2. Tables ══════════════════════════════════════════════════════════════

create table public.order_finish_sheets (
  submission_id uuid primary key references public.order_submissions(id) on delete cascade,
  token         text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  link_on       boolean not null default true,
  issue         integer not null default 0,
  reply_by      date,
  sent_by       uuid references public.users(id) on delete set null,
  sent_at       timestamptz,
  opened_at     timestamptz,
  reminded_at   timestamptz,
  -- Products that need no finish at all, by item number.
  no_finish     text[] not null default '{}',
  accepted_by   uuid references public.users(id) on delete set null,
  accepted_at   timestamptz,
  created_by    uuid references public.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table public.order_finish_items (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.order_finish_sheets(submission_id) on delete cascade,
  item_sequence text not null check (btrim(item_sequence) <> '' and char_length(item_sequence) <= 60),
  material      text not null check (material in ('wood', 'metal', 'fabric', 'marble', 'rope', 'wicker')),
  part          text not null check (btrim(part) <> '' and char_length(part) <= 80),
  position      integer not null default 0,
  -- 0 to 3 of {source, name, code, image_path, ref, ops_ok}. The picture is a copy under this PI, so a later change of a standard
  -- shade never changes what the client approved.
  options       jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 3),
  picked        integer check (picked between 0 and 2),
  state         text not null default 'draft'
                check (state in ('draft', 'ready', 'ops_check', 'with_client', 'change', 'sample', 'ops_problem', 'reopen', 'approved')),
  -- Where Operations' yes returns it: an approved finish they were asked about goes back to approved.
  resume        text not null default 'ready' check (resume in ('ready', 'approved')),
  sales_note    text check (char_length(sales_note) <= 400),
  client_ok     boolean not null default false,
  client_note   text check (char_length(client_note) <= 400),
  client_photo  text,
  ops_note      text check (char_length(ops_note) <= 400),
  ops_option    jsonb,
  -- What the client last saw, for "Before" and "New".
  previous      jsonb,
  approved_at   timestamptz,
  approved_name text,
  approved_by   uuid references public.users(id) on delete set null,
  proof_path    text,
  approved_qty  numeric,
  received_at   timestamptz,
  received_metres numeric check (received_metres >= 0),
  updated_at    timestamptz not null default now(),
  constraint order_finish_items_approved check ((state in ('approved', 'reopen')) <= (approved_at is not null and picked is not null))
);
create unique index order_finish_items_part_key on public.order_finish_items (submission_id, item_sequence, material, lower(btrim(part)));

create table public.order_finish_events (
  id            bigint generated always as identity primary key,
  submission_id uuid not null references public.order_finish_sheets(submission_id) on delete cascade,
  item_id       uuid references public.order_finish_items(id) on delete cascade,
  actor_id      uuid references public.users(id) on delete set null,
  who           text not null check (who in ('sales', 'client', 'operations')),
  text          text not null check (char_length(text) <= 600),
  at            timestamptz not null default now()
);
create index order_finish_events_idx on public.order_finish_events (submission_id, id desc);

-- What was signed, frozen. One row per signature, or per approval recorded for the client with its proof.
create table public.order_finish_signatures (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.order_finish_sheets(submission_id) on delete cascade,
  issue         integer not null,
  signed_name   text not null check (btrim(signed_name) <> '' and char_length(signed_name) <= 120),
  recorded_by   uuid references public.users(id) on delete set null,
  proof_path    text,
  items         jsonb not null,
  signed_at     timestamptz not null default now()
);
create index order_finish_signatures_idx on public.order_finish_signatures (submission_id, signed_at desc);

alter table public.order_finish_sheets     enable row level security;
alter table public.order_finish_items      enable row level security;
alter table public.order_finish_events     enable row level security;
alter table public.order_finish_signatures enable row level security;
revoke all on public.order_finish_sheets, public.order_finish_items, public.order_finish_events, public.order_finish_signatures
  from public, anon, authenticated;


-- ═══ 3. Who, and small helpers (internal) ═══════════════════════════════════

-- Operations: the configured reviewer, an admin, or the operations team, who may open this Order.
create or replace function public.order_finish_is_ops(p_submission uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.order_submissions s join public.users u on u.id = auth.uid()
     where s.id = p_submission and s.order_id is not null and u.is_active and not coalesce(u.is_deleted, false)
       and public.operations_reviewer_can_open_order(u.id, s.order_id)
       and (u.role = 'admin' or u.team::text = 'operations'
            or exists (select 1 from public.order_operations_reviewers r where r.user_id = u.id)));
$$;

create or replace function public.order_finish_log(p_submission uuid, p_item uuid, p_who text, p_text text)
returns void language sql security definer set search_path = public, pg_temp
as $$ insert into public.order_finish_events (submission_id, item_id, actor_id, who, text) values (p_submission, p_item, auth.uid(), p_who, left(p_text, 600)) $$;

create or replace function public.order_finish_path_ok(p_submission uuid, p_path text, p_pdf boolean default false)
returns boolean language sql immutable set search_path = public, pg_temp
as $$ select p_path ~ ('^submissions/' || p_submission::text || '/fabric-finish/[A-Za-z0-9._-]{1,60}/[0-9a-f]{64}\.(png|jpg|webp' || case when p_pdf then '|pdf' else '' end || ')$') $$;

-- The lines of the PI in force, by the key the Fabric & Finish sheet uses.
create or replace function public.order_finish_products(p_submission uuid)
returns table (seq text, name text, code text, qty numeric, sort_order integer) language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(nullif(btrim(i.item_sequence), ''), i.id::text), i.product_name, i.source_product_code, i.quantity, i.sort_order::integer
    from public.order_submission_items i where i.submission_id = p_submission;
$$;

-- Options as the table keeps them. Operations' yes is never taken from the browser: it is carried from the option already stored.
create or replace function public.order_finish_check_options(p_submission uuid, p_options jsonb, p_old jsonb)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare o jsonb; v_out jsonb := '[]'; v_new jsonb; v_source text;
begin
  if jsonb_typeof(coalesce(p_options, '[]')) <> 'array' or jsonb_array_length(coalesce(p_options, '[]')) > 3 then
    raise exception 'FINISH_INVALID: at most 3 options' using errcode = '22023';
  end if;
  for o in select * from jsonb_array_elements(coalesce(p_options, '[]')) loop
    v_source := o->>'source';
    if coalesce(v_source, '') not in ('standard', 'library', 'stock', 'custom', 'client')
       or btrim(coalesce(o->>'name', '')) = '' or char_length(o->>'name') > 200 or char_length(coalesce(o->>'code', '')) > 80
       or char_length(coalesce(o->>'ref', '')) > 80 then
      raise exception 'FINISH_INVALID: every option needs a name' using errcode = '22023';
    end if;
    if o->>'image_path' is null and v_source <> 'stock' then
      raise exception 'FINISH_PHOTO_NEEDED: % needs a photo', o->>'name' using errcode = '22023';
    end if;
    if o->>'image_path' is not null and not public.order_finish_path_ok(p_submission, o->>'image_path') then
      raise exception 'FINISH_INVALID: the picture does not belong to this order' using errcode = '22023';
    end if;
    v_new := jsonb_strip_nulls(jsonb_build_object('source', v_source, 'name', btrim(o->>'name'), 'code', nullif(btrim(o->>'code'), ''),
      'image_path', o->>'image_path', 'ref', case when v_source = 'stock' then o->>'ref' end));
    if exists (
      select 1 from jsonb_array_elements(coalesce(p_old, '[]')) x where x->>'ops_ok' = 'true' and (x - 'ops_ok') = v_new) then
      v_new := v_new || '{"ops_ok": true}';
    end if;
    v_out := v_out || jsonb_build_array(v_new);
  end loop;
  return v_out;
end $$;

create or replace function public.order_finish_needs_ops(p_options jsonb)
returns boolean language sql immutable set search_path = public, pg_temp
as $$ select exists (select 1 from jsonb_array_elements(p_options) x where x->>'source' in ('custom', 'client') and coalesce(x->>'ops_ok', '') <> 'true') $$;

-- Every product has at least one finish (or needs none) and every finish is approved.
create or replace function public.order_finish_complete(p_submission uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.order_finish_products(p_submission))
     and not exists (
       select 1 from public.order_finish_products(p_submission) p join public.order_finish_sheets s on s.submission_id = p_submission
        where not (p.seq = any (s.no_finish))
          and (not exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = p.seq)
               or exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = p.seq and i.state <> 'approved')));
$$;


-- ═══ 4. The Order's old Fabric / Finish status follows the sheet ════════════

alter table public.order_approval_events add column from_finish_sheet boolean not null default false;
alter table public.order_approval_events drop constraint order_approval_events_evidence_matches_status;
alter table public.order_approval_events add constraint order_approval_events_evidence_matches_status check (
  case when from_finish_sheet then evidence_path is null
       else (status in ('partially_approved', 'fully_approved')) = (nullif(btrim(coalesce(evidence_path, '')), '') is not null) end);

create or replace function public.order_approval_events_sheet_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.from_finish_sheet then
    if current_setting('boe.finish_sheet', true) is distinct from 'on' then
      raise exception 'ORDER_APPROVAL_FROM_SHEET: written only by the finish approvals' using errcode = 'P0001';
    end if;
  elsif exists (select 1 from public.order_submissions s join public.order_finish_sheets f on f.submission_id = s.id where s.order_id = new.order_id) then
    raise exception 'ORDER_APPROVAL_FROM_SHEET: this Order''s fabric and finish are approved in Products, Approvals' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger order_approval_events_sheet_guard before insert on public.order_approval_events
  for each row execute function public.order_approval_events_sheet_guard();

create or replace function public.order_finish_sync(p_submission uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order uuid; v_actor uuid; v_kind text; v_total int; v_ok int; v_new text; v_now text; v_all boolean := public.order_finish_complete(p_submission);
begin
  select s.order_id, coalesce(auth.uid(), f.sent_by, o.assigned_to, f.created_by) into v_order, v_actor
    from public.order_submissions s join public.order_finish_sheets f on f.submission_id = s.id left join public.orders o on o.id = s.order_id
   where s.id = p_submission;
  -- Operations' final yes stands only while everything is approved.
  if not v_all then
    update public.order_finish_sheets set accepted_at = null, accepted_by = null
     where submission_id = p_submission and accepted_at is not null
       and not exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.state = 'reopen');
  end if;
  if v_order is null or v_actor is null then return; end if;
  foreach v_kind in array array['fabric', 'finish'] loop
    select count(*), count(*) filter (where i.state = 'approved') into v_total, v_ok
      from public.order_finish_items i join public.order_finish_products(p_submission) p on p.seq = i.item_sequence
     where i.submission_id = p_submission and (i.material = 'fabric') = (v_kind = 'fabric');
    v_new := case when v_all or (v_total > 0 and v_ok = v_total) then case when v_all then 'fully_approved' else 'partially_approved' end
                  when v_ok > 0 then 'partially_approved' else 'not_approved' end;
    select e.status into v_now from public.order_approval_events e
     where e.order_id = v_order and e.approval_kind = v_kind order by e.created_at desc, e.id desc limit 1;
    if v_new <> coalesce(v_now, 'not_approved') then
      perform set_config('boe.finish_sheet', 'on', true);
      insert into public.order_approval_events (order_id, approval_kind, status, actor_id, from_finish_sheet, created_at)
      values (v_order, v_kind, v_new, v_actor, true, clock_timestamp());
      perform set_config('boe.finish_sheet', 'off', true);
    end if;
  end loop;
end $$;


-- ═══ 5. Staff ═══════════════════════════════════════════════════════════════

-- Internal: the sheet, locked, for its salesperson (made on first use). Refused on a PI that is not an Order yet.
create or replace function public.order_finish_sales_lock(p_submission uuid)
returns public.order_finish_sheets language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets;
begin
  if auth.uid() is null or not public.can_edit_order_submission_fabric_finish(p_submission) then
    raise exception 'FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.order_submissions x where x.id = p_submission and x.order_id is not null) then
    raise exception 'FINISH_NO_ORDER' using errcode = '22023';
  end if;
  insert into public.order_finish_sheets (submission_id, created_by) values (p_submission, auth.uid()) on conflict do nothing;
  select * into s from public.order_finish_sheets where submission_id = p_submission for update;
  return s;
end $$;

create or replace function public.order_finish_read(p_submission uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets;
begin
  if auth.uid() is null or not public.can_view_order_submission_fabric_finish(p_submission) then
    raise exception 'FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  select * into s from public.order_finish_sheets where submission_id = p_submission;
  return jsonb_build_object(
    'can_sales', public.can_edit_order_submission_fabric_finish(p_submission),
    'can_ops', public.order_finish_is_ops(p_submission),
    'sheet', case when s.submission_id is null then null else jsonb_build_object(
      -- The link opens the client's page, so only the people who send it get it.
      'token', case when public.can_edit_order_submission_fabric_finish(p_submission) then s.token end, 'link_on', s.link_on, 'issue', s.issue,
      'reply_by', s.reply_by, 'sent_at', s.sent_at, 'opened_at', s.opened_at, 'reminded_at', s.reminded_at, 'no_finish', to_jsonb(s.no_finish),
      'accepted_at', s.accepted_at, 'accepted_by', (select u.full_name from public.users u where u.id = s.accepted_by)) end,
    'complete', s.submission_id is not null and public.order_finish_complete(p_submission),
    'order', (select jsonb_build_object('id', o.id, 'number', o.display_number, 'client', x.client_name,
                'salesperson', (select u.full_name from public.users u where u.id = o.assigned_to))
                from public.order_submissions x left join public.orders o on o.id = x.order_id where x.id = p_submission),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.name, 'code', p.code, 'qty', p.qty) order by p.sort_order), '[]') from public.order_finish_products(p_submission) p),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) - 'submission_id' - 'approved_by' order by i.position, i.updated_at), '[]')
                from public.order_finish_items i join public.order_finish_products(p_submission) p on p.seq = i.item_sequence where i.submission_id = p_submission),
    'signatures', (select coalesce(jsonb_agg(jsonb_build_object('name', g.signed_name, 'at', g.signed_at, 'issue', g.issue, 'proof_path', g.proof_path,
                     'recorded_by', (select u.full_name from public.users u where u.id = g.recorded_by)) order by g.signed_at desc), '[]')
                     from public.order_finish_signatures g where g.submission_id = p_submission),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('item_id', e.item_id, 'who', e.who, 'text', e.text, 'at', e.at, 'name', e.full_name) order by e.id desc), '[]')
                 from (select ev.*, u.full_name from public.order_finish_events ev left join public.users u on u.id = ev.actor_id
                        where ev.submission_id = p_submission order by ev.id desc limit 400) e));
end $$;

-- Saves whole products: [{seq, no_finish, items: [{id?, material, part, note?, options}]}]. An unchanged finish keeps its state; a changed
-- one starts again (custom ones at Operations). A finish left out is removed. Nothing changes once Operations accepted, except by asking.
create or replace function public.order_finish_save(p_submission uuid, p_products jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  s public.order_finish_sheets; p jsonb; v jsonb; ord bigint; v_seq text; v_item public.order_finish_items; v_opts jsonb; v_state text; v_keep uuid[]; v_id uuid; v_note text;
begin
  s := public.order_finish_sales_lock(p_submission);
  if jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) > 200 then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  for p in select * from jsonb_array_elements(p_products) loop
    v_seq := p->>'seq';
    if not exists (select 1 from public.order_finish_products(p_submission) x where x.seq = v_seq) then
      raise exception 'FINISH_NOT_ON_ORDER: this product is no longer on the order' using errcode = '22023';
    end if;
    if jsonb_array_length(coalesce(p->'items', '[]')) > 20 then raise exception 'FINISH_INVALID: at most 20 finishes per product' using errcode = '22023'; end if;
    v_keep := '{}';
    for v, ord in select t.v, t.ord from jsonb_array_elements(coalesce(p->'items', '[]')) with ordinality t(v, ord) loop
      v_item := null;
      if v->>'id' is not null then
        select * into v_item from public.order_finish_items where id = (v->>'id')::uuid and submission_id = p_submission and item_sequence = v_seq;
        if v_item.id is null then raise exception 'FINISH_STALE' using errcode = '40001'; end if;
      end if;
      v_opts := public.order_finish_check_options(p_submission, v->'options', v_item.options);
      v_note := nullif(btrim(v->>'note'), '');
      if v_item.id is not null and v_opts = v_item.options and v_item.material = v->>'material' and v_item.part = btrim(v->>'part') then
        update public.order_finish_items set position = ord, sales_note = case when state in ('draft', 'ready', 'ops_check', 'change') then v_note else sales_note end where id = v_item.id;
        v_keep := v_keep || v_item.id; continue;
      end if;
      if s.accepted_at is not null and v_item.state in ('approved', 'reopen') then
        raise exception 'FINISH_LOCKED: Operations has the final list. Ask them for the change first' using errcode = '22023';
      end if;
      v_state := case when jsonb_array_length(v_opts) = 0 then 'draft' when public.order_finish_needs_ops(v_opts) then 'ops_check' else 'ready' end;
      if v_item.id is null then
        insert into public.order_finish_items (submission_id, item_sequence, material, part, position, options, state, sales_note)
        values (p_submission, v_seq, v->>'material', btrim(v->>'part'), ord, v_opts, v_state, v_note) returning id into v_id;
      else
        v_id := v_item.id;
        update public.order_finish_items set material = v->>'material', part = btrim(v->>'part'), position = ord, options = v_opts, state = v_state, sales_note = v_note,
          resume = 'ready', picked = null, client_ok = false, ops_note = null, ops_option = null, approved_at = null, approved_name = null, approved_by = null,
          proof_path = null, approved_qty = null, updated_at = now(),
          previous = case when v_item.state in ('with_client', 'change', 'approved', 'ops_problem', 'sample') and jsonb_array_length(v_item.options) > 0
                          then v_item.options->coalesce(v_item.picked, 0) else v_item.previous end
         where id = v_id;
      end if;
      v_keep := v_keep || v_id;
      if jsonb_array_length(v_opts) > 0 then
        perform public.order_finish_log(p_submission, v_id, 'sales', 'Chose ' || (select string_agg(concat_ws(', ', x->>'name', x->>'code'), ' or ') from jsonb_array_elements(v_opts) x));
      end if;
    end loop;
    if s.accepted_at is not null and exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = v_seq and not (i.id = any (v_keep))) then
      raise exception 'FINISH_LOCKED: Operations has the final list. Ask them for the change first' using errcode = '22023';
    end if;
    delete from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = v_seq and not (i.id = any (v_keep));
    update public.order_finish_sheets set no_finish = case when coalesce((p->>'no_finish')::boolean, false) and cardinality(v_keep) = 0
      then array_append(array_remove(no_finish, v_seq), v_seq) else array_remove(no_finish, v_seq) end where submission_id = p_submission;
  end loop;
  perform public.order_finish_sync(p_submission);
exception
  when unique_violation then raise exception 'FINISH_PART_TWICE: the same part is listed twice for one material' using errcode = '22023';
  when check_violation or not_null_violation or invalid_text_representation then raise exception 'FINISH_INVALID: %', sqlerrm using errcode = '22023';
end $$;

-- Everything that is ready goes to the client, as one issue. Returns how many went.
create or replace function public.order_finish_send(p_submission uuid, p_reply_by date default null)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets; v_name text; n integer;
begin
  s := public.order_finish_sales_lock(p_submission);
  select x->>'name' into v_name from public.order_finish_items i, jsonb_array_elements(i.options) x
   where i.submission_id = p_submission and i.state = 'ready' and x->>'image_path' is null limit 1;
  if v_name is not null then raise exception 'FINISH_PHOTO_NEEDED: % needs a photo', v_name using errcode = '22023'; end if;
  with sent as (
    update public.order_finish_items i set state = 'with_client', client_ok = false, picked = null, client_note = null, client_photo = null, updated_at = now()
     where i.submission_id = p_submission and i.state = 'ready'
       and exists (select 1 from public.order_finish_products(p_submission) p where p.seq = i.item_sequence) returning i.id)
  insert into public.order_finish_events (submission_id, item_id, actor_id, who, text)
  select p_submission, id, auth.uid(), 'sales', 'Sent to the client, issue ' || (s.issue + 1) from sent;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'FINISH_NOTHING_READY' using errcode = '22023'; end if;
  update public.order_finish_sheets set issue = issue + 1, link_on = true, sent_at = now(), sent_by = auth.uid(), opened_at = null, reminded_at = null, reply_by = p_reply_by
   where submission_id = p_submission;
  return n;
end $$;

-- reminded · new_link (the old one stops) · link_off
create or replace function public.order_finish_link(p_submission uuid, p_action text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.order_finish_sales_lock(p_submission);
  if p_action = 'reminded' then
    update public.order_finish_sheets set reminded_at = now() where submission_id = p_submission;
    perform public.order_finish_log(p_submission, null, 'sales', 'Reminded the client');
  elsif p_action = 'new_link' then
    update public.order_finish_sheets set token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), link_on = true where submission_id = p_submission;
    perform public.order_finish_log(p_submission, null, 'sales', 'Made a new client link. The old one stopped working');
  elsif p_action = 'link_off' then
    update public.order_finish_sheets set link_on = false where submission_id = p_submission;
    perform public.order_finish_log(p_submission, null, 'sales', 'Turned off the client link');
  else raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
end $$;

-- One finish, by Sales: use_suggestion · sample_sent · answer (Operations' question) · ask_ops · ask_change (after the final list).
create or replace function public.order_finish_sales(p_item uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare i public.order_finish_items; s public.order_finish_sheets; v_note text := nullif(btrim(p_note), '');
begin
  select * into i from public.order_finish_items where id = p_item;
  if i.id is null then raise exception 'FINISH_NOT_FOUND' using errcode = 'P0002'; end if;
  s := public.order_finish_sales_lock(i.submission_id);
  select * into i from public.order_finish_items where id = p_item for update;
  if p_action = 'use_suggestion' and i.state = 'ops_problem' and i.ops_option is not null then
    update public.order_finish_items set previous = options->coalesce(picked, 0), options = jsonb_build_array(ops_option), state = 'ready', resume = 'ready', sales_note = v_note,
      picked = null, client_ok = false, ops_note = null, ops_option = null, approved_at = null, approved_name = null, approved_by = null, proof_path = null, approved_qty = null, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Took Operations'' suggestion: ' || (i.ops_option->>'name'));
  elsif p_action = 'sample_sent' and i.state = 'sample' then
    update public.order_finish_items set state = 'with_client', sales_note = v_note, client_ok = false, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Sent a real sample');
  elsif p_action = 'answer' and i.state = 'ops_problem' and v_note is not null then
    update public.order_finish_items set state = 'ops_check', ops_note = null, ops_option = null, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Answered: ' || v_note);
  elsif p_action = 'ask_ops' and i.state in ('ready', 'change') and jsonb_array_length(i.options) > 0 and v_note is not null then
    update public.order_finish_items set state = 'ops_check', updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Asked Operations: ' || v_note);
  elsif p_action = 'ask_change' and i.state = 'approved' and s.accepted_at is not null and v_note is not null then
    update public.order_finish_items set state = 'reopen', client_note = v_note, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Asked to change it after the final list: ' || v_note);
  else raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  perform public.order_finish_sync(i.submission_id);
end $$;

-- One finish, by Operations: can_make · problem (with a note, and another shade when there is one) · received · allow_change · refuse_change · stock_ok.
create or replace function public.order_finish_ops(p_item uuid, p_action text, p_note text default null, p_option jsonb default null, p_metres numeric default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare i public.order_finish_items; v_note text := nullif(btrim(p_note), ''); v_opt jsonb; v_qty numeric;
begin
  select * into i from public.order_finish_items where id = p_item;
  if i.id is null or auth.uid() is null or not public.order_finish_is_ops(i.submission_id) then raise exception 'FINISH_FORBIDDEN' using errcode = '42501'; end if;
  perform 1 from public.order_finish_sheets where submission_id = i.submission_id for update;
  select * into i from public.order_finish_items where id = p_item for update;
  if p_action = 'can_make' and i.state = 'ops_check' then
    update public.order_finish_items set state = resume, resume = 'ready', ops_note = v_note, updated_at = now(),
      options = (select jsonb_agg(case when x->>'source' in ('custom', 'client') then x || '{"ops_ok": true}' else x end order by n) from jsonb_array_elements(i.options) with ordinality t(x, n)) where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws(': ', 'We can make it', v_note));
  elsif p_action = 'problem' and i.state in ('ops_check', 'ready', 'with_client', 'approved') and v_note is not null then
    if p_option is not null then
      v_opt := public.order_finish_check_options(i.submission_id, jsonb_build_array(p_option), null)->0 || '{"ops_ok": true}';
    end if;
    update public.order_finish_items set state = 'ops_problem', resume = case when i.state = 'approved' then 'approved' else 'ready' end, client_ok = false, ops_note = v_note, ops_option = v_opt, updated_at = now(),
      previous = case when i.state = 'with_client' then i.options->0 else i.previous end where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws('. Suggests ', v_note, v_opt->>'name'));
  elsif p_action = 'received' and i.options @> '[{"source": "client"}]' and i.received_at is null and p_metres > 0 then
    update public.order_finish_items set received_at = now(), received_metres = p_metres, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Received the client''s material: ' || p_metres || ' m');
  elsif p_action = 'allow_change' and i.state = 'reopen' then
    update public.order_finish_items set state = 'change', updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws(': ', 'Agreed to the change', v_note));
  elsif p_action = 'refuse_change' and i.state = 'reopen' and v_note is not null then
    update public.order_finish_items set state = 'approved', ops_note = v_note, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Cannot change it now: ' || v_note);
  elsif p_action = 'stock_ok' and i.state = 'approved' then
    select p.qty into v_qty from public.order_finish_products(i.submission_id) p where p.seq = i.item_sequence;
    update public.order_finish_items set approved_qty = v_qty, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Enough for the new quantity');
  else raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  perform public.order_finish_sync(i.submission_id);
end $$;

-- Operations takes the final list. From here a change is asked for, not made.
create or replace function public.order_finish_accept(p_submission uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.order_finish_is_ops(p_submission) then raise exception 'FINISH_FORBIDDEN' using errcode = '42501'; end if;
  perform 1 from public.order_finish_sheets where submission_id = p_submission for update;
  if not found or not public.order_finish_complete(p_submission) then raise exception 'FINISH_NOT_COMPLETE' using errcode = '22023'; end if;
  update public.order_finish_sheets set accepted_at = now(), accepted_by = auth.uid() where submission_id = p_submission and accepted_at is null;
  perform public.order_finish_log(p_submission, null, 'operations', 'Accepted the final list');
end $$;

-- Internal: approves the named finishes and freezes what was signed.
create or replace function public.order_finish_approve_items(p_submission uuid, p_ids uuid[], p_name text, p_proof text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.order_finish_items i set state = 'approved', resume = 'ready', client_ok = false, approved_at = now(), approved_name = btrim(p_name), approved_by = auth.uid(), proof_path = p_proof,
    picked = coalesce(i.picked, 0), approved_qty = p.qty, updated_at = now()
    from public.order_finish_products(p_submission) p where i.id = any (p_ids) and i.submission_id = p_submission and p.seq = i.item_sequence;
  insert into public.order_finish_signatures (submission_id, issue, signed_name, recorded_by, proof_path, items)
  select p_submission, s.issue, btrim(p_name), auth.uid(), p_proof,
         (select jsonb_agg(jsonb_build_object('item_id', i.id, 'seq', i.item_sequence, 'product', p.name, 'qty', p.qty, 'material', i.material, 'part', i.part, 'option', (i.options->i.picked) - 'ops_ok' - 'ref') order by p.sort_order, i.position)
            from public.order_finish_items i join public.order_finish_products(p_submission) p on p.seq = i.item_sequence where i.id = any (p_ids) and i.submission_id = p_submission)
    from public.order_finish_sheets s where s.submission_id = p_submission;
  insert into public.order_finish_events (submission_id, item_id, actor_id, who, text)
  select p_submission, i.id, auth.uid(), case when auth.uid() is null then 'client' else 'sales' end,
         case when auth.uid() is null then 'Approved ' || (i.options->i.picked->>'name') || ', signed by ' || btrim(p_name)
              else 'Recorded the approval of ' || btrim(p_name) || ', with proof' end
    from public.order_finish_items i where i.id = any (p_ids) and i.submission_id = p_submission;
  perform public.order_finish_sync(p_submission);
end $$;

-- The client approved by call, WhatsApp or on the signed PDF: the proof is required, and each finish has one shade.
create or replace function public.order_finish_record(p_submission uuid, p_picks jsonb, p_name text, p_proof text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare k text; v text; v_ids uuid[] := '{}'; n integer;
begin
  perform public.order_finish_sales_lock(p_submission);
  if btrim(coalesce(p_name, '')) = '' or char_length(p_name) > 120 then raise exception 'FINISH_NAME_NEEDED' using errcode = '22023'; end if;
  if p_proof is null or not public.order_finish_path_ok(p_submission, p_proof, true) then raise exception 'FINISH_PROOF_NEEDED' using errcode = '22023'; end if;
  if coalesce(jsonb_typeof(p_picks), '') <> 'object' or p_picks = '{}' then raise exception 'FINISH_NOTHING_READY' using errcode = '22023'; end if;
  for k, v in select * from jsonb_each_text(p_picks) loop
    update public.order_finish_items i set picked = v::integer where i.id = k::uuid and i.submission_id = p_submission
       and i.state in ('ready', 'with_client', 'change', 'sample') and not public.order_finish_needs_ops(i.options)
       and v::integer between 0 and jsonb_array_length(i.options) - 1;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'FINISH_STALE' using errcode = '40001'; end if;
    v_ids := v_ids || k::uuid;
  end loop;
  perform public.order_finish_approve_items(p_submission, v_ids, p_name, p_proof);
end $$;

-- What waits on me, across Orders: my turn as the salesperson, and Operations' turn when I am Operations.
create or replace function public.order_finish_my_work()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with it as (
    select i.*, o.id as order_id, o.display_number, x.client_name, p.name as product, p.qty, o.assigned_to, f.accepted_at
      from public.order_finish_items i
      join public.order_finish_sheets f on f.submission_id = i.submission_id
      join public.order_submissions x on x.id = i.submission_id
      join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
      join lateral public.order_finish_products(i.submission_id) p on p.seq = i.item_sequence
     where auth.uid() is not null)
  select jsonb_build_object(
    'sales', (select coalesce(jsonb_agg(t order by t.since), '[]') from (
       select order_id, submission_id, display_number as number, client_name as client, count(*) as n, min(updated_at) as since,
              count(*) filter (where state = 'change') as changes
         from it where assigned_to = auth.uid() and state in ('change', 'sample', 'ops_problem') group by 1, 2, 3, 4) t),
    'ops', (select coalesce(jsonb_agg(to_jsonb(it) - 'approved_by' - 'assigned_to' order by it.updated_at), '[]')
              from it where (state in ('ops_check', 'reopen', 'ops_problem') or (state = 'approved' and qty > approved_qty and options->picked->>'source' in ('stock', 'client'))
                             or (state = 'approved' and options->picked->>'source' = 'client' and received_at is null))
                        and public.order_finish_is_ops(submission_id)),
    'ready', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'submission_id', f.submission_id, 'number', o.display_number, 'client', x.client_name) order by o.display_number), '[]')
              from public.order_finish_sheets f join public.order_submissions x on x.id = f.submission_id
              join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
             where f.accepted_at is null and public.order_finish_is_ops(f.submission_id) and public.order_finish_complete(f.submission_id)));
$$;


-- ═══ 6. The client, through the app's own route (service role) ══════════════

create or replace function public.order_finish_public_sheet(p_token text)
returns public.order_finish_sheets language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets;
begin
  select f.* into s from public.order_finish_sheets f join public.order_submissions x on x.id = f.submission_id join public.orders o on o.id = x.order_id
   where f.token = p_token and f.link_on and f.issue > 0 and o.status <> 'cancelled';
  if s.submission_id is null then raise exception 'FINISH_LINK_OFF' using errcode = 'P0002'; end if;
  return s;
end $$;

-- Only what a client may read: no stock reference, metres, internal note or staff name but the salesperson's.
create or replace function public.order_finish_public(p_token text, p_opened boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets := public.order_finish_public_sheet(p_token);
begin
  if p_opened and s.opened_at is null then update public.order_finish_sheets set opened_at = now() where submission_id = s.submission_id; end if;
  return (
    select jsonb_build_object('submission_id', s.submission_id, 'issue', s.issue, 'reply_by', s.reply_by, 'sent_at', s.sent_at, 'number', o.display_number, 'client', x.client_name,
      'salesperson', u.full_name, 'complete', public.order_finish_complete(s.submission_id),
      'signed', (select jsonb_build_object('name', g.signed_name, 'at', g.signed_at) from public.order_finish_signatures g where g.submission_id = s.submission_id order by g.signed_at desc limit 1),
      'products', (select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.name, 'code', p.code, 'qty', p.qty) order by p.sort_order), '[]') from public.order_finish_products(s.submission_id) p),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'seq', i.item_sequence, 'material', i.material, 'part', i.part, 'picked', i.picked, 'client_ok', i.client_ok,
                   'state', case when i.state in ('with_client', 'approved') then i.state when i.state = 'reopen' then 'approved' else 'with_boe' end,
                   'note', case when i.state = 'with_client' then i.sales_note end, 'client_note', i.client_note, 'approved_at', i.approved_at,
                   'previous', i.previous - 'ref' - 'ops_ok' - 'source',
                   -- a new choice stays hidden until it is sent: until then the client sees what they saw before
                   'options', (select jsonb_agg((q - 'ref' - 'ops_ok') order by n) from jsonb_array_elements(
                      case when i.state in ('with_client', 'approved', 'reopen', 'change', 'sample') or i.resume = 'approved' then i.options else jsonb_build_array(i.previous) end) with ordinality t(q, n))) order by p.sort_order, i.position), '[]')
                  from public.order_finish_items i join public.order_finish_products(s.submission_id) p on p.seq = i.item_sequence
                 -- a finish the client has not been shown yet is not on their page
                 where i.submission_id = s.submission_id and (i.state in ('with_client', 'approved', 'reopen', 'change', 'sample') or i.previous is not null or i.resume = 'approved')))
      from public.order_submissions x join public.orders o on o.id = x.order_id left join public.users u on u.id = o.assigned_to where x.id = s.submission_id);
end $$;

-- approve (with the picked option) · undo · change (with a note and maybe a photo) · sample
create or replace function public.order_finish_public_answer(p_token text, p_items uuid[], p_action text, p_pick integer default null, p_note text default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets := public.order_finish_public_sheet(p_token); n integer; v_note text := nullif(btrim(left(p_note, 400)), '');
begin
  perform 1 from public.order_finish_sheets where submission_id = s.submission_id for update;
  if cardinality(p_items) is null or cardinality(p_items) = 0 then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  if p_photo is not null and not public.order_finish_path_ok(s.submission_id, p_photo) then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  if p_action = 'approve' then
    update public.order_finish_items set client_ok = true, picked = coalesce(p_pick, 0) where id = any (p_items) and submission_id = s.submission_id and state = 'with_client'
      and (case when p_pick is null then jsonb_array_length(options) = 1 else p_pick between 0 and jsonb_array_length(options) - 1 end);
  elsif p_action = 'undo' then
    update public.order_finish_items set client_ok = false, picked = null where id = any (p_items) and submission_id = s.submission_id and state = 'with_client';
  elsif p_action in ('change', 'sample') then
    if p_action = 'change' and v_note is null and p_photo is null then raise exception 'FINISH_NOTE_NEEDED' using errcode = '22023'; end if;
    update public.order_finish_items set state = p_action, client_ok = false, picked = null, client_note = v_note, client_photo = p_photo, updated_at = now()
     where id = any (p_items) and submission_id = s.submission_id and state = 'with_client';
  else raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  get diagnostics n = row_count;
  if n <> cardinality(p_items) then raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  if p_action in ('change', 'sample') then
    insert into public.order_finish_events (submission_id, item_id, who, text)
    select s.submission_id, t, 'client', case when p_action = 'sample' then concat_ws(': ', 'Asked for a real sample', v_note) else 'Asked for a change: ' || coalesce(v_note, 'see the photo') end from unnest(p_items) t;
  end if;
  if p_action = 'sample' then
    -- Sample Tracking's own first step: a request by the Order's salesperson, which an admin approves there.
    insert into public.sample_dispatches (catalog_type, catalog_name, client_name, requested_by, status, notes)
    select case i.material when 'fabric' then 'fabric_catalog' when 'metal' then 'metal_color_catalog' when 'wood' then 'wooden_swatches_catalog' when 'rope' then 'rope_catalog' else 'other' end,
           left((select string_agg(concat_ws(' ', q->>'name', q->>'code'), ' / ') from jsonb_array_elements(i.options) q), 300), coalesce(nullif(btrim(x.client_name), ''), 'Client'), o.assigned_to, 'pending_approval',
           concat_ws('. ', 'Asked by the client on the finish approval page, Order ' || coalesce(o.display_number, ''), v_note)
      from public.order_finish_items i join public.order_submissions x on x.id = i.submission_id join public.orders o on o.id = x.order_id
     where i.id = any (p_items) and o.assigned_to is not null;
  end if;
  perform public.order_finish_sync(s.submission_id);
end $$;

-- Signs exactly the finishes the page listed: one that moved meanwhile refuses the whole signature, so nobody signs what they did not see.
create or replace function public.order_finish_public_sign(p_token text, p_items uuid[], p_name text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets := public.order_finish_public_sheet(p_token); n integer;
begin
  perform 1 from public.order_finish_sheets where submission_id = s.submission_id for update;
  if btrim(coalesce(p_name, '')) = '' or char_length(p_name) > 120 then raise exception 'FINISH_NAME_NEEDED' using errcode = '22023'; end if;
  select count(*) into n from public.order_finish_items where id = any (p_items) and submission_id = s.submission_id and state = 'with_client' and client_ok;
  if n = 0 or n <> cardinality(p_items)
     or n <> (select count(*) from public.order_finish_items i join public.order_finish_products(s.submission_id) p on p.seq = i.item_sequence
               where i.submission_id = s.submission_id and i.state = 'with_client' and i.client_ok) then
    raise exception 'FINISH_STALE' using errcode = '40001';
  end if;
  perform public.order_finish_approve_items(s.submission_id, p_items, p_name, null);
end $$;


-- ═══ 7. Grants, and the self-check ══════════════════════════════════════════

do $grants$
declare f record;
  staff constant text[] := array['finish_standard_save', 'finish_standard_can_upload', 'order_finish_read', 'order_finish_save', 'order_finish_send', 'order_finish_link',
    'order_finish_sales', 'order_finish_ops', 'order_finish_accept', 'order_finish_is_ops', 'order_finish_record', 'order_finish_my_work'];
  client constant text[] := array['order_finish_public', 'order_finish_public_answer', 'order_finish_public_sign'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'order\_finish\_%' or p.proname like 'finish\_standard\_%' or p.proname = 'order_approval_events_sheet_guard') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    if f.proname = any (staff) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (client) then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
end $grants$;

do $check$
begin
  if has_function_privilege('anon', 'public.order_finish_public(text, boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_public_sign(text, uuid[], text)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_approve_items(uuid, uuid[], text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.order_finish_read(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.order_finish_public(text, boolean)', 'execute') then
    raise exception 'SELF-CHECK: a finish approval function has the wrong grants';
  end if;
  if has_table_privilege('authenticated', 'public.order_finish_items', 'select') or has_table_privilege('anon', 'public.order_finish_sheets', 'select') then
    raise exception 'SELF-CHECK: the finish approval tables must be closed';
  end if;
end $check$;

commit;

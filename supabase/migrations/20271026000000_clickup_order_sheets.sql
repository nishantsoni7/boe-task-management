-- 20271026000000_clickup_order_sheets.sql
--
-- Draft Orders (ClickUp): the products SAVED, not read from the Excel on every open (owner, 16 Dec 2026). Until now
-- the order page parsed the stored PI workbook each time. A scheduled job now reads each order's Excel once and saves
-- it here; the list and the order page read these rows. The section stays apart from Confirmed Orders: nothing here
-- creates an Order, a payment or a notification.
--
-- WHAT IT ADDS
--   * public.clickup_order_sheets: one row per draft order: which Excel it was read from, the header and printed totals
--     (jsonb, as the page shows them), the subtotal and grand total as numbers, and how far the reading got.
--   * public.clickup_order_items: one row per product line; its picture is a file in the bucket clickup-draft-files.
--   * claim_clickup_order_sheet(reader version): hands the job ONE order that still has to be read. An order needs
--     reading when it has no saved sheet, when its files changed (a new import), or when the reader got better (a higher
--     version). A failed try is repeated after 10 minutes, five times at most, so one bad file cannot stop the rest.
--   * save_clickup_order_sheet(...): replaces an order's sheet and lines in one transaction and returns the picture
--     paths nobody uses any more. An Excel an Administrator picked by hand is never replaced by the job.
--
-- WHO MAY USE IT: nobody through the database, like clickup_draft_orders (20270713000000): row-level security on, no
-- policy, nothing granted to anon or authenticated. The routes under /api/orders/clickup-drafts ask for the Admin role
-- (the job: for CRON_SECRET) and then use the service role.
--
-- WRITE: two new tables and two new functions. No existing table, column, function or row is touched.
--
-- ROLLBACK:
--   drop function public.save_clickup_order_sheet(uuid, text, jsonb, jsonb, uuid);
--   drop function public.claim_clickup_order_sheet(integer);
--   drop table public.clickup_order_items; drop table public.clickup_order_sheets;
--   (the pictures are under <clickup task id>/pi/ in the bucket clickup-draft-files)

do $dep$
begin
  if to_regclass('public.clickup_draft_orders') is null then
    raise exception 'DEPENDENCY MISSING: 20270713000000 must be applied first';
  end if;
end $dep$;

create table public.clickup_order_sheets (
  draft_id       uuid primary key references public.clickup_draft_orders(id) on delete cascade,
  state          text not null default 'waiting' check (state in ('waiting', 'saved', 'not_read', 'no_excel')),
  -- Why there is no product list, in words.
  reason         text,
  -- The Excel the lines were read from (an id inside clickup_draft_orders.files).
  file_id        text,
  -- Set when an Administrator chose the Excel by hand.
  picked_file_id text,
  picked_by      uuid references public.users(id) on delete set null,
  header         jsonb not null default '{}'::jsonb check (jsonb_typeof(header) = 'object'),
  subtotal       numeric,
  grand_total    numeric,
  line_count     integer not null default 0,
  -- "<reader version>:<md5 of the order's files>" this sheet was read at.
  source_key     text,
  -- The job's own bookkeeping.
  claim_key      text,
  claimed_at     timestamptz,
  attempts       integer not null default 0,
  last_error     text,
  read_at        timestamptz
);
comment on table public.clickup_order_sheets is
  'The saved PI / quotation of a ClickUp draft order, read once from its Excel. Closed table: /api/orders/clickup-drafts only.';

create table public.clickup_order_items (
  id            uuid primary key default gen_random_uuid(),
  draft_id      uuid not null references public.clickup_order_sheets(draft_id) on delete cascade,
  sheet_row     integer not null check (sheet_row > 0),
  code          text,
  name          text,
  quantity      numeric,
  size          text,
  material      text,
  customization text,
  rate          numeric,
  total         numeric,
  image_path    text,
  constraint clickup_order_items_row_unique unique (draft_id, sheet_row)
);
comment on table public.clickup_order_items is
  'Product lines of clickup_order_sheets, one per Excel row. Closed table: /api/orders/clickup-drafts only.';

alter table public.clickup_order_sheets enable row level security;
alter table public.clickup_order_items enable row level security;
revoke all on public.clickup_order_sheets, public.clickup_order_items from public, anon, authenticated;
grant select, insert, update, delete on public.clickup_order_sheets, public.clickup_order_items to service_role;

create function public.claim_clickup_order_sheet(p_version integer)
returns table (draft_id uuid, clickup_id text, files jsonb, picked_file_id text, read_key text)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_key text;
begin
  -- One claim at a time, so two runs that overlap never take the same order.
  perform pg_advisory_xact_lock(hashtext('claim_clickup_order_sheet'));

  select d.id, p_version || ':' || md5(d.files::text) into v_id, v_key
    from public.clickup_draft_orders d
    left join public.clickup_order_sheets s on s.draft_id = d.id
   where s.source_key is distinct from p_version || ':' || md5(d.files::text)
     and (s.claim_key is distinct from p_version || ':' || md5(d.files::text)
          or (s.attempts < 5 and s.claimed_at < now() - interval '10 minutes'))
   order by (s.claim_key is not distinct from p_version || ':' || md5(d.files::text)), nullif(d.order_no, '')::integer desc nulls last, d.id
   limit 1;
  if v_id is null then return; end if;

  insert into public.clickup_order_sheets as s (draft_id, claim_key, claimed_at, attempts)
  values (v_id, v_key, now(), 1)
  on conflict (draft_id) do update
    set attempts = case when s.claim_key = v_key then s.attempts + 1 else 1 end,
        claim_key = v_key, claimed_at = now(), last_error = null;

  return query
    select d.id, d.clickup_id, d.files, s.picked_file_id, v_key
      from public.clickup_draft_orders d join public.clickup_order_sheets s on s.draft_id = d.id
     where d.id = v_id;
end;
$$;

create function public.save_clickup_order_sheet(
  p_draft_id uuid, p_read_key text, p_sheet jsonb, p_items jsonb, p_picked_by uuid default null)
returns text[]
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_picked text;
  v_old text[];
  v_new text[];
begin
  if p_sheet ->> 'state' not in ('saved', 'not_read', 'no_excel') or p_sheet ->> 'state' is null
     or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'CLICKUP_SHEET_INVALID' using errcode = '22023';
  end if;
  insert into public.clickup_order_sheets (draft_id) values (p_draft_id) on conflict (draft_id) do nothing;
  select s.picked_file_id into v_picked from public.clickup_order_sheets s where s.draft_id = p_draft_id for update;

  select coalesce(array_agg(e ->> 'image_path'), '{}') into v_new
    from jsonb_array_elements(p_items) e where e ->> 'image_path' is not null;

  -- Somebody picked another Excel while the job was reading this one: theirs stays. Compared with the order's files,
  -- because a picked Excel a later import removed no longer counts.
  if p_picked_by is null and v_picked is not null and v_picked is distinct from p_sheet ->> 'file_id'
     and exists (select 1 from public.clickup_draft_orders d, jsonb_array_elements(d.files) f
                  where d.id = p_draft_id and f ->> 'id' = v_picked) then
    select coalesce(array_agg(p), '{}') into v_new from unnest(v_new) p
     where not exists (select 1 from public.clickup_order_items i where i.draft_id = p_draft_id and i.image_path = p);
    return v_new;
  end if;

  select coalesce(array_agg(i.image_path), '{}') into v_old
    from public.clickup_order_items i where i.draft_id = p_draft_id and i.image_path is not null;

  delete from public.clickup_order_items where draft_id = p_draft_id;
  update public.clickup_order_sheets set
    state = p_sheet ->> 'state',
    reason = p_sheet ->> 'reason',
    file_id = p_sheet ->> 'file_id',
    picked_file_id = case when p_picked_by is not null then p_sheet ->> 'file_id'
                          when v_picked is not distinct from p_sheet ->> 'file_id' then v_picked end,
    picked_by = case when p_picked_by is not null then p_picked_by
                     when v_picked is not null and v_picked = p_sheet ->> 'file_id' then picked_by end,
    header = coalesce(p_sheet -> 'header', '{}'::jsonb),
    subtotal = (p_sheet ->> 'subtotal')::numeric,
    grand_total = (p_sheet ->> 'grand_total')::numeric,
    line_count = jsonb_array_length(p_items),
    source_key = p_read_key,
    attempts = 0, last_error = null, read_at = now()
   where draft_id = p_draft_id;
  insert into public.clickup_order_items (draft_id, sheet_row, code, name, quantity, size, material, customization, rate, total, image_path)
  select p_draft_id, r.sheet_row, r.code, r.name, r.quantity, r.size, r.material, r.customization, r.rate, r.total, r.image_path
    from jsonb_to_recordset(p_items) as r(sheet_row integer, code text, name text, quantity numeric, size text, material text,
                                          customization text, rate numeric, total numeric, image_path text);

  return array(select p from unnest(v_old) p where p <> all (v_new));
end;
$$;

revoke all on function public.claim_clickup_order_sheet(integer) from public, anon, authenticated;
revoke all on function public.save_clickup_order_sheet(uuid, text, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.claim_clickup_order_sheet(integer) to service_role;
grant execute on function public.save_clickup_order_sheet(uuid, text, jsonb, jsonb, uuid) to service_role;

-- Self-check: executed on apply, so a wrong state aborts instead of shipping.
do $chk$
declare
  t text;
begin
  foreach t in array array['clickup_order_sheets', 'clickup_order_items'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
       or exists (select 1 from pg_policies where schemaname = 'public' and tablename = t)
       or has_table_privilege('authenticated', 'public.' || t, 'SELECT')
       or has_table_privilege('anon', 'public.' || t, 'SELECT') then
      raise exception 'ASSERT: % must be a closed table', t;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.claim_clickup_order_sheet(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.save_clickup_order_sheet(uuid, text, jsonb, jsonb, uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the sheet functions are for the server only';
  end if;
end $chk$;

notify pgrst, 'reload schema';

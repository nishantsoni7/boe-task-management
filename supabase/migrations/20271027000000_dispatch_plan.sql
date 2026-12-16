-- Orders: Dispatch plan, piece 1 (owner, 16 Dec 2026; mockup version 4 approved).
--
-- WHY
--   The owner plans each month's dispatch priority with Sales, and promised
--   products were forgotten from the next month's plan. Operations shares a
--   "Pending projects" Excel (value not packed, wood and metal) every week. The
--   plan is made on that sheet: a ₹ target per month, whole or part orders,
--   a buffer at the foot of each month that also belongs to the next month,
--   shared with Operations, who print it for the factory.
--
-- THE SHEET IS THE SOURCE
--   Its product codes (457-BE0001) are BOE One's own Order Product Codes, and
--   it lists old ClickUp orders that are not Confirmed Orders here, so the plan
--   reads the sheet and never the Orders tables.
--
-- WHAT THIS DOES
--   1. Registers orders.plan_dispatch (make and share the plan) and
--      orders.view_dispatch_plan (see the shared months, upload a sheet).
--      Both deny-by-default; admins hold them through the admin branch.
--   2. Notification type dispatch_plan_shared.
--   3. dispatch_plan_book    ONE row: the whole plan as a jsonb document, with
--                            a version that refuses a save made on an older
--                            copy (two tabs never overwrite each other).
--      dispatch_plan_sheets  every uploaded sheet, read by the server.
--      dispatch_plan_seen    which shared change each viewer has opened.
--   4. Functions: dispatch_plan_read, dispatch_plan_save,
--      dispatch_plan_sheet_add, dispatch_plan_for_you.
--
-- ACCESS MODEL
--   RLS on, NO policies, nothing granted to anon/authenticated on the tables:
--   they are reached only through the functions above, and every function asks
--   for the Orders entry gate and the action itself.
--
-- ROLLBACK
--   drop function public.dispatch_plan_for_you();
--   drop function public.dispatch_plan_sheet_add(text, timestamptz, jsonb);
--   drop function public.dispatch_plan_save(integer, jsonb, boolean, text);
--   drop function public.dispatch_plan_read();
--   drop function public.dispatch_plan_access();
--   drop table public.dispatch_plan_seen;
--   drop table public.dispatch_plan_sheets;
--   drop table public.dispatch_plan_book;
--   The permission rows and the enum value may stay (an enum value cannot be
--   dropped; no row uses it once the functions are gone).

do $dep$
begin
  if to_regprocedure('public.actor_has_module_permission(text, text)') is null
     or to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.user_holds_permission(uuid, text, text)') is null then
    raise exception 'DEPENDENCY MISSING: permission functions';
  end if;
  if not exists (select 1 from public.permission_modules where module_key = 'orders') then
    raise exception 'DEPENDENCY MISSING: permission module orders';
  end if;
end $dep$;


-- ═══ §1. Permissions ════════════════════════════════════════════════════════

insert into public.permission_actions (action_key, display_name, is_system)
values ('plan_dispatch', 'Plan dispatch', false),
       ('view_dispatch_plan', 'View dispatch plan', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('plan_dispatch', 'view_dispatch_plan')
where pm.module_key = 'orders'
on conflict (module_id, action_id) do nothing;


-- ═══ §2. Notification type ══════════════════════════════════════════════════

alter type notification_type add value if not exists 'dispatch_plan_shared';


-- ═══ §3. Tables ═════════════════════════════════════════════════════════════

create table public.dispatch_plan_book (
  id             boolean primary key default true check (id),
  version        integer not null default 0 check (version >= 0),
  -- The version of the last save that shared a month or changed a shared one:
  -- what a viewer has to open again.
  shared_version integer not null default 0 check (shared_version >= 0),
  state          jsonb not null default '{}'::jsonb
                   check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 2000000),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.users(id) on delete set null
);
insert into public.dispatch_plan_book (id) values (true);

create table public.dispatch_plan_sheets (
  id           uuid primary key default gen_random_uuid(),
  uploaded_at  timestamptz not null default now(),
  uploaded_by  uuid references public.users(id) on delete set null,
  file_name    text not null check (char_length(file_name) between 1 and 300),
  -- The time printed on the sheet ("generated 4/12/2026, 3:21:51 am"), when it has one.
  generated_at timestamptz,
  order_count  integer not null check (order_count >= 0),
  line_count   integer not null check (line_count >= 0),
  value_rupees bigint  not null check (value_rupees >= 0),
  -- { orders: [{no, client, agent, urgent, packing}], lines: [{code, no, item, ordered, packed, toPack, rate, wood, metal}] }
  data         jsonb not null
                 check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 3000000)
);
create index dispatch_plan_sheets_uploaded_at on public.dispatch_plan_sheets (uploaded_at desc);

create table public.dispatch_plan_seen (
  user_id      uuid primary key references public.users(id) on delete cascade,
  seen_version integer not null check (seen_version >= 0),
  seen_at      timestamptz not null default now()
);

alter table public.dispatch_plan_book   enable row level security;
alter table public.dispatch_plan_sheets enable row level security;
alter table public.dispatch_plan_seen   enable row level security;
revoke all on public.dispatch_plan_book, public.dispatch_plan_sheets, public.dispatch_plan_seen from public, anon, authenticated;


-- ═══ §4. Functions ══════════════════════════════════════════════════════════

-- Who may do what. Planning implies seeing.
create or replace function public.dispatch_plan_access()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  with g as (
    select auth.uid() is not null and coalesce(public.module_entry_open('orders'), false) as entry
  ), p as (
    select g.entry and public.actor_has_module_permission('orders', 'plan_dispatch') as plan,
           g.entry and public.actor_has_module_permission('orders', 'view_dispatch_plan') as view
    from g
  )
  select jsonb_build_object('canPlan', p.plan, 'canView', p.plan or p.view) from p;
$fn$;
revoke all on function public.dispatch_plan_access() from public, anon;
grant execute on function public.dispatch_plan_access() to authenticated, service_role;


-- Everything the page needs in one read. A viewer sees only shared months,
-- and opening the page is what clears their For you item.
create or replace function public.dispatch_plan_read()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := auth.uid();
  v_access jsonb := public.dispatch_plan_access();
  v_plan   boolean := (v_access->>'canPlan')::boolean;
  v_book   public.dispatch_plan_book%rowtype;
  v_state  jsonb;
  v_opened timestamptz;
  v_latest public.dispatch_plan_sheets%rowtype;
  v_start  jsonb;
  v_gone   jsonb;
  v_sheets jsonb;
begin
  if not (v_access->>'canView')::boolean then
    raise exception 'DISPATCH_PLAN_FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_book from public.dispatch_plan_book where id;
  v_state := v_book.state;
  if not v_plan then
    -- A viewer gets each shared month as it was when last shared (its
    -- "shared" copy), never the planner's changes since.
    v_state := jsonb_set(v_state, '{months}', coalesce((
      select jsonb_object_agg(k,
        ((v - 'pr' - 'bu' - 'alloc' - 'from' - 'log' - 'shared') || coalesce(v->'shared', '{}'::jsonb))
        || jsonb_build_object('log', '[]'::jsonb, 'shared', null))
      from jsonb_each(coalesce(v_state->'months', '{}'::jsonb)) e(k, v)
      where nullif(v->>'sharedAt', '') is not null and jsonb_typeof(v->'shared') = 'object'), '{}'::jsonb));
    insert into public.dispatch_plan_seen (user_id, seen_version) values (v_actor, v_book.shared_version)
    on conflict (user_id) do update set seen_version = excluded.seen_version, seen_at = now();
  end if;

  select * into v_latest from public.dispatch_plan_sheets order by uploaded_at desc limit 1;
  v_opened := coalesce(nullif(v_state->>'openedAt', '')::timestamptz, '-infinity'::timestamptz);

  -- Packed at the start of the open month: the last sheet up to its start, or
  -- for a product first seen later, the first sheet that has it.
  with lines as (
    select s.uploaded_at, l->>'code' as code, (l->>'packed')::integer as packed
    from public.dispatch_plan_sheets s, jsonb_array_elements(s.data->'lines') l
    where s.uploaded_at >= v_opened - interval '120 days'
  ), before as (
    select distinct on (code) code, packed from lines where uploaded_at <= v_opened order by code, uploaded_at desc
  ), after as (
    select distinct on (code) code, packed from lines where uploaded_at > v_opened order by code, uploaded_at asc
  )
  select coalesce(jsonb_object_agg(coalesce(b.code, a.code), coalesce(b.packed, a.packed)), '{}'::jsonb)
  into v_start
  from before b full join after a on a.code = b.code;

  -- Products and orders the newest sheet no longer lists (nothing left to
  -- pack), as last seen, so a plan that holds them can still name and value them.
  with recent as (
    select s.uploaded_at, s.data from public.dispatch_plan_sheets s
    where s.uploaded_at >= least(v_opened, now()) - interval '62 days' and s.id is distinct from v_latest.id
  ), lines as (
    select distinct on (l->>'code') l from recent r, jsonb_array_elements(r.data->'lines') l
    where not exists (select 1 from jsonb_array_elements(coalesce(v_latest.data->'lines', '[]'::jsonb)) x where x->>'code' = l->>'code')
    order by l->>'code', r.uploaded_at desc
  ), orders as (
    select distinct on (o->>'no') o from recent r, jsonb_array_elements(r.data->'orders') o
    where not exists (select 1 from jsonb_array_elements(coalesce(v_latest.data->'orders', '[]'::jsonb)) x where x->>'no' = o->>'no')
    order by o->>'no', r.uploaded_at desc
  )
  select jsonb_build_object(
    'lines',  coalesce((select jsonb_agg(l) from lines), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(o) from orders), '[]'::jsonb))
  into v_gone;

  select coalesce(jsonb_agg(x order by x.uploaded_at desc), '[]'::jsonb) into v_sheets from (
    select s.id, s.uploaded_at, s.file_name, s.generated_at, s.order_count, s.line_count, s.value_rupees,
           nullif(btrim(u.full_name), '') as uploaded_by
    from public.dispatch_plan_sheets s left join public.users u on u.id = s.uploaded_by
    order by s.uploaded_at desc limit 12) x;

  return jsonb_build_object(
    'version', v_book.version,
    'sharedVersion', v_book.shared_version,
    'updatedAt', v_book.updated_at,
    'canPlan', v_plan,
    'canView', true,
    'state', v_state,
    'sheet', case when v_latest.id is null then null else jsonb_build_object(
      'id', v_latest.id, 'uploadedAt', v_latest.uploaded_at, 'fileName', v_latest.file_name,
      'generatedAt', v_latest.generated_at, 'data', v_latest.data) end,
    'sheets', v_sheets,
    'startPacked', v_start,
    'gone', v_gone);
end;
$fn$;
revoke all on function public.dispatch_plan_read() from public, anon;
grant execute on function public.dispatch_plan_read() to authenticated, service_role;


-- Save the whole plan. Refused when someone saved since this copy was read.
-- p_shared_changed: this save shared a month or changed a shared one; the
-- viewers are told once (p_notice), and see it in For you until they open it.
create or replace function public.dispatch_plan_save(
  p_version        integer,
  p_state          jsonb,
  p_shared_changed boolean,
  p_notice         text
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor   uuid := auth.uid();
  v_version integer;
  v_notice  text := left(nullif(btrim(coalesce(p_notice, '')), ''), 300);
begin
  if not coalesce((public.dispatch_plan_access()->>'canPlan')::boolean, false) then
    raise exception 'DISPATCH_PLAN_FORBIDDEN' using errcode = '42501';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or jsonb_typeof(p_state->'months') <> 'object' then
    raise exception 'DISPATCH_PLAN_BAD_STATE' using errcode = '22023';
  end if;

  update public.dispatch_plan_book
     set version = version + 1,
         shared_version = case when p_shared_changed then version + 1 else shared_version end,
         state = p_state,
         updated_at = now(),
         updated_by = v_actor
   where id and version = p_version
  returning version into v_version;
  if v_version is null then
    raise exception 'DISPATCH_PLAN_STALE' using errcode = '40001';
  end if;

  if p_shared_changed and v_notice is not null then
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, null, 'dispatch_plan_shared'::notification_type, v_notice, null, false
    from public.users u
    where u.is_active and coalesce(u.is_deleted, false) = false and u.id <> v_actor
      and public.user_holds_permission(u.id, 'orders', 'view_dispatch_plan');
  end if;
  return v_version;
end;
$fn$;
revoke all on function public.dispatch_plan_save(integer, jsonb, boolean, text) from public, anon;
grant execute on function public.dispatch_plan_save(integer, jsonb, boolean, text) to authenticated, service_role;


-- A sheet read by the server. Its shape is checked here too, because the
-- function can be called without the route.
create or replace function public.dispatch_plan_sheet_add(
  p_file_name    text,
  p_generated_at timestamptz,
  p_data         jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id    uuid;
  v_value bigint;
begin
  if not coalesce((public.dispatch_plan_access()->>'canView')::boolean, false) then
    raise exception 'DISPATCH_PLAN_FORBIDDEN' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data->'orders') <> 'array' or jsonb_typeof(p_data->'lines') <> 'array'
     or jsonb_array_length(p_data->'lines') = 0
     or jsonb_array_length(p_data->'orders') > 2000 or jsonb_array_length(p_data->'lines') > 20000
     or exists (
       select 1 from jsonb_array_elements(p_data->'lines') l
       where jsonb_typeof(l->'code') <> 'string' or char_length(l->>'code') not between 1 and 40
          or jsonb_typeof(l->'no') <> 'string'
          or jsonb_typeof(l->'ordered') <> 'number' or jsonb_typeof(l->'packed') <> 'number'
          or jsonb_typeof(l->'toPack') <> 'number' or jsonb_typeof(l->'rate') <> 'number'
          or (l->>'packed')::numeric < 0 or (l->>'toPack')::numeric < 0 or (l->>'rate')::numeric < 0
          or (l->>'packed')::numeric <> trunc((l->>'packed')::numeric))
     or exists (
       select 1 from jsonb_array_elements(p_data->'orders') o
       where jsonb_typeof(o->'no') <> 'string' or char_length(o->>'no') not between 1 and 20) then
    raise exception 'DISPATCH_PLAN_BAD_SHEET' using errcode = '22023';
  end if;

  select coalesce(round(sum((l->>'toPack')::numeric * (l->>'rate')::numeric)), 0)::bigint into v_value
  from jsonb_array_elements(p_data->'lines') l;

  insert into public.dispatch_plan_sheets (uploaded_by, file_name, generated_at, order_count, line_count, value_rupees, data)
  values (auth.uid(), coalesce(nullif(left(btrim(coalesce(p_file_name, '')), 300), ''), 'Pending projects.xlsx'), p_generated_at,
          jsonb_array_length(p_data->'orders'), jsonb_array_length(p_data->'lines'), v_value, p_data)
  returning id into v_id;
  return v_id;
end;
$fn$;
revoke all on function public.dispatch_plan_sheet_add(text, timestamptz, jsonb) from public, anon;
grant execute on function public.dispatch_plan_sheet_add(text, timestamptz, jsonb) to authenticated, service_role;


-- For you: a shared plan changed and this viewer has not opened it since.
-- The same people the save notifies (grant holders, not admins through the
-- admin branch: the planner does not wait on their own change).
create or replace function public.dispatch_plan_for_you()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select case
    when auth.uid() is null
      or not coalesce(public.module_entry_open('orders'), false)
      or not public.user_holds_permission(auth.uid(), 'orders', 'view_dispatch_plan')
      or b.shared_version = 0
      or coalesce(s.seen_version, 0) >= b.shared_version
    then jsonb_build_object('due', false)
    else jsonb_build_object('due', true, 'version', b.shared_version, 'changedAt', b.updated_at)
  end
  from public.dispatch_plan_book b
  left join public.dispatch_plan_seen s on s.user_id = auth.uid()
  where b.id;
$fn$;
revoke all on function public.dispatch_plan_for_you() from public, anon;
grant execute on function public.dispatch_plan_for_you() to authenticated, service_role;


-- ═══ §5. Self-assertions (executed) ═════════════════════════════════════════

do $assert$
begin
  if (select count(*) from public.module_permission_actions mpa
        join public.permission_actions pa on pa.id = mpa.action_id
        join public.permission_modules pm on pm.id = mpa.module_id
       where pm.module_key = 'orders' and pa.action_key in ('plan_dispatch', 'view_dispatch_plan')
         and mpa.default_allowed = false) <> 2 then
    raise exception 'ASSERT: plan_dispatch and view_dispatch_plan must exist, denied by default';
  end if;
  if (select count(*) from public.dispatch_plan_book) <> 1 then
    raise exception 'ASSERT: dispatch_plan_book must hold exactly one row';
  end if;
  if has_table_privilege('authenticated', 'public.dispatch_plan_book', 'select')
     or has_table_privilege('authenticated', 'public.dispatch_plan_sheets', 'select')
     or has_table_privilege('authenticated', 'public.dispatch_plan_seen', 'select')
     or has_table_privilege('anon', 'public.dispatch_plan_sheets', 'select') then
    raise exception 'ASSERT: dispatch plan tables must not be readable by client roles';
  end if;
  if exists (select 1 from pg_policies where tablename in ('dispatch_plan_book', 'dispatch_plan_sheets', 'dispatch_plan_seen')) then
    raise exception 'ASSERT: dispatch plan tables must have no policy';
  end if;
  if has_function_privilege('anon', 'public.dispatch_plan_read()', 'execute')
     or has_function_privilege('anon', 'public.dispatch_plan_save(integer, jsonb, boolean, text)', 'execute')
     or has_function_privilege('anon', 'public.dispatch_plan_sheet_add(text, timestamptz, jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.dispatch_plan_read()', 'execute') then
    raise exception 'ASSERT: dispatch_plan_* must be callable by authenticated only';
  end if;
end $assert$;

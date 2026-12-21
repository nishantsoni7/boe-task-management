-- Incentives: owner-only tools (private pages, one structure page per person, and the senior-structure calculator).
--
-- WHAT THIS IS (owner request 2026-12-21)
--   Things inside the Incentives module that ONLY the owner may ever see: one page per person explaining that
--   person's incentive structure, and a calculator for a senior's structure. The repository is public and the
--   scheme is pay information, so this migration holds STRUCTURE ONLY: no rate, target, cap, band, bonus, salary,
--   offer figure, client-type name or person's name. The content (a page's data, the calculator's rule values)
--   lives in the table below and is loaded by a private SQL file that is never committed, exactly as the
--   Incentives rule table is. A new person's page is one more row; no migration is needed to add one.
--
-- WHO
--   incentives.owner_tools, protected, deny by default, EXPLICIT GRANT ONLY (actor_has_permission has no admin
--   branch), seeded for the owner's account (employee_code TEST-001, the convention of Founders' payouts,
--   20270501000000) because the Control Center renders an administrator's row read-only. SECOND LOCK: both
--   doors ALSO require the caller to be that account, so a grant made by mistake to anybody else, by any
--   administrator, opens nothing.
--
-- SHAPE
--   incentive_owner_docs   one row per private document: a page (HTML text), a structure page (jsonb: one person's
--                          structure) or a rule set (jsonb). Created EMPTY.
--                          RLS on, NO policy, no privilege for anon or authenticated. There is NO write door:
--                          the content is loaded by the private SQL file only.
--   incentive_assert_owner()      internal: entry + owner_tools grant + the owner's account. No client grant.
--   incentive_owner_docs_list()   the doors, signed-in users may call them; each one re-checks the caller.
--   incentive_owner_doc_read(key)
--
-- ROLLBACK
--   drop function public.incentive_owner_doc_read(text), public.incentive_owner_docs_list(),
--     public.incentive_assert_owner();
--   drop table public.incentive_owner_docs;
--   then DELETE (never allowed = false) the employee_permission_overrides, module_permission_actions and
--   permission_actions rows for owner_tools.

do $dep$
begin
  if to_regprocedure('public.incentive_assert_action(text)') is null
     or to_regprocedure('public.actor_has_permission(text, text)') is null then
    raise exception 'DEPENDENCY MISSING: incentive_assert_action and actor_has_permission must exist';
  end if;
  if not exists (select 1 from public.permission_modules where module_key = 'incentives') then
    raise exception 'DEPENDENCY MISSING: the incentives module must be registered';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'users' and column_name = 'employee_code') then
    raise exception 'DEPENDENCY MISSING: public.users.employee_code';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'employee_permission_overrides' and column_name = 'revoked_at') then
    raise exception 'DEPENDENCY MISSING: public.employee_permission_overrides.revoked_at';
  end if;
end $dep$;


-- ═══ 1. incentives.owner_tools (mirrors src/lib/permissions/modules.ts) ═════════════════════════════════

insert into public.permission_actions (action_key, display_name, is_system)
values ('owner_tools', 'Owner Tools', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'owner_tools'
where pm.module_key = 'incentives'
on conflict (module_id, action_id) do nothing;

-- The owner's grant, shaped like Founders' payouts. DO UPDATE, not DO NOTHING, so a row left behind as a deny
-- or a soft revocation is corrected. Nobody else is granted anything.
insert into public.employee_permission_overrides
  (user_id, module_id, action_id, allowed, granted_by, granted_at)
select u.id, pm.id, pa.id, true, u.id, now()
from public.users u
cross join (select id from public.permission_modules where module_key = 'incentives') pm
cross join (select id from public.permission_actions where action_key = 'owner_tools') pa
where u.employee_code = 'TEST-001'
on conflict (user_id, module_id, action_id) do update
  set allowed    = true,
      revoked_by = null,
      revoked_at = null;


-- ═══ 2. The private store (closed to every client role, created empty) ══════════════════════════════════

create table public.incentive_owner_docs (
  doc_key    text        primary key check (doc_key ~ '^[a-z0-9][a-z0-9-]{0,39}$' and doc_key <> 'calculator'),
  title      text        not null check (length(btrim(title)) between 1 and 120),
  kind       text        not null check (kind in ('page', 'rules', 'structure')),
  body       text,
  payload    jsonb,
  sort_order integer     not null default 0,
  updated_at timestamptz not null default now(),
  -- a page is text and nothing else; a rule set or a structure page is json and nothing else
  constraint incentive_owner_docs_shape check (
    (kind = 'page' and body is not null and payload is null)
    or (kind in ('rules', 'structure') and payload is not null and body is null))
);

alter table public.incentive_owner_docs enable row level security;
revoke all on public.incentive_owner_docs from anon, authenticated;


-- ═══ 3. The lock and the two doors ══════════════════════════════════════════════════════════════════════

-- Internal. Entry to the module, the explicit owner_tools grant, AND the owner's own account.
create or replace function public.incentive_assert_owner()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_action('owner_tools');
begin
  if not exists (select 1 from public.users u where u.id = v_actor and u.employee_code = 'TEST-001') then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.owner_tools is not available to this account' using errcode = '42501';
  end if;
  return v_actor;
end;
$fn$;

-- The list of private documents WITHOUT their content (the hub draws its cards from it).
create or replace function public.incentive_owner_docs_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'doc_key', d.doc_key, 'title', d.title, 'kind', d.kind, 'updated_at', d.updated_at)
           order by d.sort_order, d.title)
      from public.incentive_owner_docs d), '[]'::jsonb);
end;
$fn$;

-- One document with its content. A missing key and a refused caller are told apart only to the owner.
create or replace function public.incentive_owner_doc_read(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_owner();
  v_doc   public.incentive_owner_docs%rowtype;
begin
  select * into v_doc from public.incentive_owner_docs d where d.doc_key = p_key;
  if not found then
    raise exception 'INCENTIVE_OWNER_DOC_NOT_FOUND: that page is not there' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'doc_key', v_doc.doc_key, 'title', v_doc.title, 'kind', v_doc.kind,
    'body', v_doc.body, 'payload', v_doc.payload, 'updated_at', v_doc.updated_at);
end;
$fn$;

revoke all on function public.incentive_assert_owner()          from public, anon, authenticated;
revoke all on function public.incentive_owner_docs_list()       from public, anon;
revoke all on function public.incentive_owner_doc_read(text)    from public, anon;
grant execute on function public.incentive_owner_docs_list()    to authenticated;
grant execute on function public.incentive_owner_doc_read(text) to authenticated;


-- ═══ 4. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
declare
  v_fn text;
begin
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname = 'incentive_owner_docs' and c.relrowsecurity) then
    raise exception 'SELF-CHECK: incentive_owner_docs has no row level security';
  end if;
  if has_table_privilege('anon', 'public.incentive_owner_docs', 'select, insert, update, delete')
     or has_table_privilege('authenticated', 'public.incentive_owner_docs', 'select, insert, update, delete') then
    raise exception 'SELF-CHECK: a client role can touch incentive_owner_docs directly';
  end if;
  if exists (select 1 from pg_policy p where p.polrelid = 'public.incentive_owner_docs'::regclass) then
    raise exception 'SELF-CHECK: incentive_owner_docs must have no policy: the functions are the only door';
  end if;
  if exists (select 1 from public.incentive_owner_docs) then
    raise exception 'SELF-CHECK: the private store must start empty; content is never loaded from a migration';
  end if;

  foreach v_fn in array array[
    'public.incentive_assert_owner()', 'public.incentive_owner_docs_list()', 'public.incentive_owner_doc_read(text)'
  ] loop
    if not (select prosecdef from pg_proc where oid = v_fn::regprocedure) then
      raise exception 'SELF-CHECK: % must be SECURITY DEFINER', v_fn;
    end if;
    if not exists (select 1 from pg_proc p, unnest(coalesce(p.proconfig, '{}')) cfg
                    where p.oid = v_fn::regprocedure and cfg like 'search_path=%') then
      raise exception 'SELF-CHECK: % must pin its search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'execute') then
      raise exception 'SELF-CHECK: anon must not execute %', v_fn;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.incentive_assert_owner()', 'execute') then
    raise exception 'SELF-CHECK: the lock is internal; no client may call it';
  end if;
  if not has_function_privilege('authenticated', 'public.incentive_owner_docs_list()', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_owner_doc_read(text)', 'execute') then
    raise exception 'SELF-CHECK: signed-in users must be able to call the two doors (each re-checks the caller)';
  end if;
  if pg_get_functiondef('public.incentive_owner_docs_list()'::regprocedure) not like '%incentive_assert_owner()%'
     or pg_get_functiondef('public.incentive_owner_doc_read(text)'::regprocedure) not like '%incentive_assert_owner()%' then
    raise exception 'SELF-CHECK: both doors must ask the lock first';
  end if;

  if not exists (
    select 1
      from public.module_permission_actions mpa
      join public.permission_actions pa on pa.id = mpa.action_id
      join public.permission_modules pm on pm.id = mpa.module_id
     where pm.module_key = 'incentives' and pa.action_key = 'owner_tools' and mpa.default_allowed = false) then
    raise exception 'SELF-CHECK: incentives.owner_tools must be registered and deny-by-default';
  end if;
  -- Nobody holds it by role, and nobody but the owner's account holds it by grant.
  if exists (select 1 from public.role_permissions rp
               join public.permission_actions pa on pa.id = rp.action_id
              where pa.action_key = 'owner_tools') then
    raise exception 'SELF-CHECK: no role may hold owner_tools';
  end if;
  if exists (select 1 from public.employee_permission_overrides o
               join public.permission_actions pa on pa.id = o.action_id and pa.action_key = 'owner_tools'
               join public.users u on u.id = o.user_id
              where u.employee_code is distinct from 'TEST-001') then
    raise exception 'SELF-CHECK: only the owner account may hold owner_tools';
  end if;
  if exists (select 1 from public.users where employee_code = 'TEST-001')
     and not exists (
       select 1
         from public.employee_permission_overrides o
         join public.users u on u.id = o.user_id and u.employee_code = 'TEST-001'
         join public.permission_actions pa on pa.id = o.action_id and pa.action_key = 'owner_tools'
         join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'incentives'
        where o.allowed and o.revoked_at is null) then
    raise exception 'SELF-CHECK: the owner account must hold incentives.owner_tools';
  end if;
end $check$;

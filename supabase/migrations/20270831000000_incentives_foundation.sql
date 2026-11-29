-- 20270831000000_incentives_foundation.sql
--
-- Sales Incentives, piece 2 of 6 (part 1 of 2): the module's own records and the doors to them.
-- Piece 1 is the calculation engine (src/lib/incentive); this piece gives it somewhere to read from.
-- Part 2 (20270831000100) adds the per-order notes, the approval step and the reader of BOE One's Orders.
--
-- WHAT THIS IS NOT. It carries NO figure of the owner's scheme (no rate, cap, band edge, target, multiplier,
-- credit share or cut-off date). The repository is public and the scheme is pay information, so the real rule
-- version is loaded from a private file the owner applies, never from a committed migration. incentive_rule_versions
-- is created EMPTY.
--
-- WHO MAY DO WHAT (Control Center > Access > Incentives). NOBODY holds anything by default, and the Admin role is
-- NOT let in by role: every door asks for an explicit grant (actor_has_permission has no admin branch, the same
-- rule as Founders' payouts). Opening the module (module_entry_open) is the only thing an administrator keeps.
--   view               open the module; see your own numbers (and, for a senior, the juniors of your pod).
--   edit               enter the incentive details of your own orders (part 2).
--   view_all           see every salesperson's numbers. PROTECTED. Includes middleman commission amounts.
--   manage             people, targets, pods and rule versions. PROTECTED.
--   approve_incentives verify and approve what a salesperson entered. PROTECTED, new action key.
--
-- SHAPE
--   incentive_profiles        who earns incentive: senior or junior, an optional structure override (with a reason).
--   incentive_custom_targets  an individual monthly target that replaces the default for the months it covers.
--   incentive_pods            a senior with juniors, for a window of months; incentive_pod_members lists the juniors.
--   incentive_rule_versions   the whole rule set (the engine's IncentiveRules as json) from an effective month.
--                             APPEND ONLY: a correction is a newer version. Created empty.
--   incentive_audit           append-only history of every change made through a door.
-- Money is integer paise (bigint). Months are 'YYYY-MM' text. A joining date is read from users, never copied.
--
-- ACCESS. All five tables are closed to every client role: RLS on, no policy, no grant. The SECURITY DEFINER
-- functions below are the only door; each re-checks the caller (module entry, then the action).
--
-- ROLLBACK (nothing else in the database depends on any of this):
--   drop function public.incentive_config_read(text), public.incentive_rule_version_add(text, jsonb, text),
--     public.incentive_pod_save(uuid, text, uuid, uuid[], text, text),
--     public.incentive_custom_target_save(uuid, uuid, bigint, text, text, text),
--     public.incentive_profile_save(uuid, text, text, text, boolean),
--     public.incentive_people_in_scope(uuid, text), public.incentive_log(text, text, text, jsonb, jsonb, text),
--     public.incentive_assert_action(text), public.incentive_assert_entry(), public.incentive_month_ok(text),
--     public.incentive_forbid_change();
--   drop table public.incentive_audit, public.incentive_pod_members, public.incentive_pods,
--     public.incentive_custom_targets, public.incentive_rule_versions, public.incentive_profiles;
--   delete from public.module_permission_actions where module_id = (select id from public.permission_modules where module_key = 'incentives');
--   delete from public.permission_modules where module_key = 'incentives';
--   delete from public.permission_actions where action_key = 'approve_incentives';
--   delete from public.app_modules where module_key = 'incentives';

do $dep$
begin
  if to_regclass('public.users') is null
     or to_regclass('public.app_modules') is null
     or to_regclass('public.permission_modules') is null
     or to_regclass('public.permission_actions') is null
     or to_regclass('public.module_permission_actions') is null then
    raise exception 'DEPENDENCY MISSING: users and the permission tables must exist';
  end if;
  if to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.actor_has_permission(text, text)') is null
     or to_regprocedure('public.set_updated_at()') is null then
    raise exception 'DEPENDENCY MISSING: module_entry_open, actor_has_permission and set_updated_at must exist';
  end if;
  if exists (select 1 from public.permission_modules where module_key = 'incentives')
     or exists (select 1 from public.app_modules where module_key = 'incentives') then
    raise exception 'ALREADY PRESENT: an incentives module row exists; this migration creates it';
  end if;
end $dep$;


-- ═══ 1. Control Center registration (mirrors src/lib/permissions/modules.ts) ═══════════════════════════

-- Hidden: the module has no screen yet, and the owner opens it when it has one.
insert into public.app_modules
  (module_key, module_name, description, route_path, visibility_type, allowed_department, sort_order)
values
  ('incentives', 'Incentives', 'Monthly sales incentive: targets, bands, per-order caps and payouts.', '/incentives', 'hidden', null, 160);

insert into public.permission_modules (module_key, display_name, description) values
  ('incentives', 'Incentives', 'Monthly sales incentive: targets, bands, per-order caps and payouts.');

-- One new action key (global, like founder_payouts). The other four already exist for other modules.
insert into public.permission_actions (action_key, display_name, is_system)
values ('approve_incentives', 'Approve Incentive Details', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view', 'edit', 'view_all', 'manage', 'approve_incentives')
where pm.module_key = 'incentives';

-- Deliberately NO role_permissions rows and NO employee_permission_overrides rows: nobody, administrators
-- included, holds any incentive action until someone is granted it in Control Center.


-- ═══ 2. Small helpers (no client grant) ═════════════════════════════════════════════════════════════════

create or replace function public.incentive_month_ok(p text)
returns boolean
language sql
immutable
parallel safe
set search_path = public, pg_temp
as $$
  select coalesce(p ~ '^[0-9]{4}-(0[1-9]|1[0-2])$', false)
$$;

create or replace function public.incentive_forbid_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'INCENTIVE_APPEND_ONLY: rows of % are never changed or deleted; add a new one', tg_table_name
    using errcode = '42501';
end;
$$;


-- ═══ 3. Tables ═══════════════════════════════════════════════════════════════════════════════════════

create table public.incentive_profiles (
  user_id            uuid primary key references public.users(id),
  role               text not null check (role in ('senior', 'junior')),
  -- An admin's override of the structure the joining date would give. Always with a reason.
  structure_override text check (structure_override is null or structure_override ~ '^[A-Za-z0-9_]{1,40}$'),
  override_reason    text check (override_reason is null or char_length(override_reason) between 3 and 300),
  is_active          boolean not null default true,
  created_by         uuid references public.users(id),
  created_at         timestamptz not null default now(),
  updated_by         uuid references public.users(id),
  updated_at         timestamptz not null default now(),
  constraint incentive_profiles_override_has_reason
    check ((structure_override is null) = (override_reason is null))
);
create trigger incentive_profiles_set_updated_at before update on public.incentive_profiles
  for each row execute function public.set_updated_at();

create table public.incentive_custom_targets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.incentive_profiles(user_id),
  amount_paise bigint not null check (amount_paise >= 0),
  from_month   text not null check (from_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  to_month     text check (to_month is null or to_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  reason       text not null check (char_length(reason) between 3 and 300),
  created_by   uuid references public.users(id),
  created_at   timestamptz not null default now(),
  constraint incentive_custom_targets_window check (to_month is null or to_month >= from_month)
);
create index incentive_custom_targets_user_idx on public.incentive_custom_targets (user_id, from_month);

create table public.incentive_pods (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  senior_id      uuid not null references public.incentive_profiles(user_id),
  effective_from text not null check (effective_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  effective_to   text check (effective_to is null or effective_to ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  created_by     uuid references public.users(id),
  created_at     timestamptz not null default now(),
  constraint incentive_pods_window check (effective_to is null or effective_to >= effective_from)
);
create index incentive_pods_senior_idx on public.incentive_pods (senior_id, effective_from);

create table public.incentive_pod_members (
  pod_id    uuid not null references public.incentive_pods(id) on delete cascade,
  junior_id uuid not null references public.incentive_profiles(user_id),
  primary key (pod_id, junior_id)
);
create index incentive_pod_members_junior_idx on public.incentive_pod_members (junior_id);

-- The rule set the engine is handed for a sales month: the version with the latest effective_from that is not
-- after the month (a later created_at wins a tie). The payload is the engine's IncentiveRules as json; the
-- check below only proves the ten top-level keys are there, the engine itself refuses anything it cannot answer.
create table public.incentive_rule_versions (
  id             uuid primary key default gen_random_uuid(),
  effective_from text not null check (effective_from ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  payload        jsonb not null,
  note           text check (note is null or char_length(note) <= 300),
  created_by     uuid references public.users(id),
  created_at     timestamptz not null default now(),
  constraint incentive_rule_versions_payload_shape check (
    jsonb_typeof(payload) = 'object'
    and jsonb_exists_all(payload, array['structures', 'clientTypePctBp', 'maxTenureYear', 'defaultTargets',
                                        'tenureAsOf', 'bands', 'caps', 'stages', 'pod', 'roundToPaise'])
  )
);
create index incentive_rule_versions_effective_idx on public.incentive_rule_versions (effective_from desc, created_at desc);
create trigger incentive_rule_versions_append_only before update or delete on public.incentive_rule_versions
  for each row execute function public.incentive_forbid_change();

create table public.incentive_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid references public.users(id),
  action      text not null check (char_length(action) between 1 and 60),
  entity      text not null check (char_length(entity) between 1 and 60),
  entity_id   text not null check (char_length(entity_id) between 1 and 80),
  before_json jsonb,
  after_json  jsonb,
  reason      text check (reason is null or char_length(reason) <= 500)
);
create index incentive_audit_entity_idx on public.incentive_audit (entity, entity_id, at desc);
create trigger incentive_audit_append_only before update or delete on public.incentive_audit
  for each row execute function public.incentive_forbid_change();

alter table public.incentive_profiles       enable row level security;
alter table public.incentive_custom_targets enable row level security;
alter table public.incentive_pods           enable row level security;
alter table public.incentive_pod_members    enable row level security;
alter table public.incentive_rule_versions  enable row level security;
alter table public.incentive_audit          enable row level security;

revoke all on public.incentive_profiles       from anon, authenticated;
revoke all on public.incentive_custom_targets from anon, authenticated;
revoke all on public.incentive_pods           from anon, authenticated;
revoke all on public.incentive_pod_members    from anon, authenticated;
revoke all on public.incentive_rule_versions  from anon, authenticated;
revoke all on public.incentive_audit          from anon, authenticated;

comment on table public.incentive_profiles is
  'Sales Incentives: who earns incentive (senior/junior) and an optional structure override. Closed table; reached only through incentive_* functions (20270831000000).';
comment on table public.incentive_rule_versions is
  'Sales Incentives: the engine rule set from an effective month, as json. Append only; created EMPTY, the real scheme is loaded privately and never committed (20270831000000).';
comment on table public.incentive_audit is
  'Sales Incentives: append-only history of every change made through an incentive_* door (20270831000000).';


-- ═══ 4. Door helpers (internal: no client grant) ═════════════════════════════════════════════════════

-- Signed in, and the module is open to them. Returns the caller.
create or replace function public.incentive_assert_entry()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'INCENTIVE_UNAUTHENTICATED: sign in first' using errcode = '28000';
  end if;
  if not public.module_entry_open('incentives') then
    raise exception 'INCENTIVE_FORBIDDEN: the Incentives module is not open to you' using errcode = '42501';
  end if;
  return v_actor;
end;
$fn$;

-- Entry, then ONE named action. EXPLICIT GRANT ONLY: actor_has_permission has no admin branch, on purpose.
create or replace function public.incentive_assert_action(p_action text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_entry();
begin
  if not public.actor_has_permission('incentives', p_action) then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.% is required', p_action using errcode = '42501';
  end if;
  return v_actor;
end;
$fn$;

create or replace function public.incentive_log(
  p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb, p_reason text
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.incentive_audit (actor, action, entity, entity_id, before_json, after_json, reason)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after, p_reason)
$$;

-- Whose numbers a person may see WITHOUT view_all: their own, and the juniors of any pod they lead in that month.
create or replace function public.incentive_people_in_scope(p_actor uuid, p_month text)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_actor
  union
  select m.junior_id
    from public.incentive_pods p
    join public.incentive_pod_members m on m.pod_id = p.id
   where p.senior_id = p_actor
     and p.effective_from <= p_month
     and (p.effective_to is null or p.effective_to >= p_month)
$$;


-- ═══ 5. Management doors (manage) ═══════════════════════════════════════════════════════════════════

create or replace function public.incentive_profile_save(
  p_user uuid, p_role text, p_structure_override text, p_override_reason text, p_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor    uuid := public.incentive_assert_action('manage');
  v_override text := nullif(btrim(p_structure_override), '');
  v_reason   text := nullif(btrim(p_override_reason), '');
  v_before   jsonb;
begin
  if p_role is null or p_role not in ('senior', 'junior') then
    raise exception 'INCENTIVE_PROFILE_ROLE: the role must be senior or junior' using errcode = '22023';
  end if;
  if not exists (select 1 from public.users u where u.id = p_user and coalesce(u.is_deleted, false) = false) then
    raise exception 'INCENTIVE_USER_NOT_FOUND: no such employee' using errcode = 'P0002';
  end if;
  if (v_override is null) <> (v_reason is null) then
    raise exception 'INCENTIVE_OVERRIDE_REASON: a structure override needs a reason, and a reason needs an override'
      using errcode = '22023';
  end if;
  if v_override is not null and v_override !~ '^[A-Za-z0-9_]{1,40}$' then
    raise exception 'INCENTIVE_OVERRIDE_NAME: a structure name is letters, digits and underscores, up to 40' using errcode = '22023';
  end if;
  if v_reason is not null and char_length(v_reason) < 3 then
    raise exception 'INCENTIVE_OVERRIDE_REASON: say why in a few words' using errcode = '22023';
  end if;

  select to_jsonb(p) into v_before from public.incentive_profiles p where p.user_id = p_user;

  insert into public.incentive_profiles (user_id, role, structure_override, override_reason, is_active, created_by, updated_by)
  values (p_user, p_role, v_override, v_reason, coalesce(p_active, true), v_actor, v_actor)
  on conflict (user_id) do update
    set role               = excluded.role,
        structure_override = excluded.structure_override,
        override_reason    = excluded.override_reason,
        is_active          = excluded.is_active,
        updated_by         = v_actor;

  perform public.incentive_log('profile_saved', 'incentive_profile', p_user::text, v_before,
    (select to_jsonb(p) from public.incentive_profiles p where p.user_id = p_user), v_reason);
end;
$fn$;

create or replace function public.incentive_custom_target_save(
  p_id uuid, p_user uuid, p_amount_paise bigint, p_from text, p_to text, p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := public.incentive_assert_action('manage');
  v_to     text := nullif(btrim(p_to), '');
  v_reason text := nullif(btrim(p_reason), '');
  v_id     uuid;
  v_before jsonb;
begin
  if not public.incentive_month_ok(p_from) or (v_to is not null and not public.incentive_month_ok(v_to)) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if v_to is not null and v_to < p_from then
    raise exception 'INCENTIVE_MONTH_ORDER: the end month is before the start month' using errcode = '22023';
  end if;
  if p_amount_paise is null or p_amount_paise < 0 then
    raise exception 'INCENTIVE_AMOUNT: the target must be a whole number of paise, 0 or more' using errcode = '22023';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'INCENTIVE_REASON: say why in a few words' using errcode = '22023';
  end if;
  if not exists (select 1 from public.incentive_profiles p where p.user_id = p_user and p.is_active) then
    raise exception 'INCENTIVE_NO_PROFILE: set up this person''s incentive profile first' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.incentive_custom_targets (user_id, amount_paise, from_month, to_month, reason, created_by)
    values (p_user, p_amount_paise, p_from, v_to, v_reason, v_actor)
    returning id into v_id;
    perform public.incentive_log('target_added', 'incentive_custom_target', v_id::text, null,
      (select to_jsonb(t) from public.incentive_custom_targets t where t.id = v_id), v_reason);
  else
    select to_jsonb(t) into v_before from public.incentive_custom_targets t where t.id = p_id and t.user_id = p_user;
    if v_before is null then
      raise exception 'INCENTIVE_TARGET_NOT_FOUND: no such target for this person' using errcode = 'P0002';
    end if;
    update public.incentive_custom_targets
       set amount_paise = p_amount_paise, from_month = p_from, to_month = v_to, reason = v_reason
     where id = p_id and user_id = p_user;
    v_id := p_id;
    perform public.incentive_log('target_changed', 'incentive_custom_target', v_id::text, v_before,
      (select to_jsonb(t) from public.incentive_custom_targets t where t.id = v_id), v_reason);
  end if;
  return v_id;
end;
$fn$;

create or replace function public.incentive_pod_save(
  p_id uuid, p_name text, p_senior uuid, p_juniors uuid[], p_from text, p_to text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor   uuid := public.incentive_assert_action('manage');
  v_name    text := btrim(p_name);
  v_to      text := nullif(btrim(p_to), '');
  v_juniors uuid[];
  v_id      uuid;
  v_before  jsonb;
begin
  if v_name is null or char_length(v_name) not between 1 and 80 then
    raise exception 'INCENTIVE_POD_NAME: give the pod a name of up to 80 characters' using errcode = '22023';
  end if;
  if not public.incentive_month_ok(p_from) or (v_to is not null and not public.incentive_month_ok(v_to)) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if v_to is not null and v_to < p_from then
    raise exception 'INCENTIVE_MONTH_ORDER: the end month is before the start month' using errcode = '22023';
  end if;
  if not exists (select 1 from public.incentive_profiles p where p.user_id = p_senior and p.is_active and p.role = 'senior') then
    raise exception 'INCENTIVE_POD_SENIOR: the senior needs an active senior profile' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct j), '{}') into v_juniors from unnest(coalesce(p_juniors, '{}')) as j;
  if cardinality(v_juniors) = 0 then
    raise exception 'INCENTIVE_POD_JUNIORS: a pod needs at least one junior' using errcode = '22023';
  end if;
  if p_senior = any (v_juniors) then
    raise exception 'INCENTIVE_POD_JUNIORS: the senior cannot be in their own pod' using errcode = '22023';
  end if;
  if (select count(*) from public.incentive_profiles p
       where p.user_id = any (v_juniors) and p.is_active and p.role = 'junior') <> cardinality(v_juniors) then
    raise exception 'INCENTIVE_POD_JUNIORS: every junior needs an active junior profile' using errcode = '22023';
  end if;
  -- A junior belongs to one pod at a time.
  if exists (
    select 1
      from public.incentive_pod_members m
      join public.incentive_pods q on q.id = m.pod_id
     where m.junior_id = any (v_juniors)
       and (p_id is null or q.id <> p_id)
       and q.effective_from <= coalesce(v_to, '9999-12')
       and p_from <= coalesce(q.effective_to, '9999-12')
  ) then
    raise exception 'INCENTIVE_POD_OVERLAP: a junior can be in only one pod at a time' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.incentive_pods (name, senior_id, effective_from, effective_to, created_by)
    values (v_name, p_senior, p_from, v_to, v_actor)
    returning id into v_id;
  else
    select to_jsonb(q) || jsonb_build_object('juniors', (select coalesce(jsonb_agg(m.junior_id), '[]'::jsonb)
                                                           from public.incentive_pod_members m where m.pod_id = q.id))
      into v_before from public.incentive_pods q where q.id = p_id;
    if v_before is null then
      raise exception 'INCENTIVE_POD_NOT_FOUND: no such pod' using errcode = 'P0002';
    end if;
    update public.incentive_pods
       set name = v_name, senior_id = p_senior, effective_from = p_from, effective_to = v_to
     where id = p_id;
    delete from public.incentive_pod_members where pod_id = p_id;
    v_id := p_id;
  end if;

  insert into public.incentive_pod_members (pod_id, junior_id)
  select v_id, j from unnest(v_juniors) as j;

  perform public.incentive_log(case when p_id is null then 'pod_added' else 'pod_changed' end, 'incentive_pod', v_id::text, v_before,
    (select to_jsonb(q) || jsonb_build_object('juniors', to_jsonb(v_juniors)) from public.incentive_pods q where q.id = v_id), null);
  return v_id;
end;
$fn$;

create or replace function public.incentive_rule_version_add(p_effective_from text, p_payload jsonb, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_action('manage');
  v_id    uuid;
begin
  if not public.incentive_month_ok(p_effective_from) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  -- The table's own check proves the shape; its message is clearer than none.
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'INCENTIVE_RULES_SHAPE: the rules must be a json object' using errcode = '22023';
  end if;
  insert into public.incentive_rule_versions (effective_from, payload, note, created_by)
  values (p_effective_from, p_payload, nullif(btrim(p_note), ''), v_actor)
  returning id into v_id;
  -- The audit row names the version, never copies the figures into a second place.
  perform public.incentive_log('rules_added', 'incentive_rule_version', v_id::text, null,
    jsonb_build_object('effective_from', p_effective_from), nullif(btrim(p_note), ''));
  return v_id;
end;
$fn$;


-- ═══ 6. Read door ═══════════════════════════════════════════════════════════════════════════════════════

-- Everything the engine needs for one sales month besides the orders: the rule version in force, the people,
-- their custom targets and the pods. view_all or manage: everyone, and the whole rule payload.
-- Plain view: yourself and your pod's juniors, and ONLY THE SLICE OF THE RULES THEY NEED: the caps of the
-- structures those people are in, and the default targets and caps for tenure years up to theirs (plus one, a
-- margin that covers either way of counting tenure). A colleague's target is never derivable from it (spec 7).
create or replace function public.incentive_config_read(p_month text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor    uuid := public.incentive_assert_entry();
  v_all      boolean := public.actor_has_permission('incentives', 'view_all') or public.actor_has_permission('incentives', 'manage');
  v_rule_id  uuid;
  v_from     text;
  v_payload  jsonb;
  v_asof     date;
  v_structs  text[];
  v_years    int;
begin
  if not public.incentive_month_ok(p_month) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if not v_all and not public.actor_has_permission('incentives', 'view') then
    raise exception 'INCENTIVE_FORBIDDEN: incentives.view is required' using errcode = '42501';
  end if;

  select r.id, r.effective_from, r.payload into v_rule_id, v_from, v_payload
    from public.incentive_rule_versions r
   where r.effective_from <= p_month
   order by r.effective_from desc, r.created_at desc
   limit 1;

  if not v_all and v_payload is not null then
    v_asof := (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month - 1 day')::date;
    -- The structure each person in scope is in (the engine's own rule: an admin override, else the entry with the
    -- latest joinedOnOrAfter that is not after the joining date, null meaning from the beginning of time) and
    -- the highest tenure year among them.
    select coalesce(array_agg(distinct x.structure_id) filter (where x.structure_id is not null), '{}'),
           coalesce(max(x.years), 1)
      into v_structs, v_years
      from (
        select coalesce(p.structure_override,
                 (select e ->> 'structureId'
                    from jsonb_array_elements(coalesce(v_payload -> 'structures', '[]'::jsonb)) e
                   where e ->> 'joinedOnOrAfter' is null or (e ->> 'joinedOnOrAfter')::date <= u.joining_date
                   order by (e ->> 'joinedOnOrAfter')::date desc nulls last
                   limit 1)) as structure_id,
               date_part('year', age(v_asof, u.joining_date))::int + 1 as years
          from public.incentive_profiles p
          join public.users u on u.id = p.user_id
         where p.user_id in (select s.user_id from public.incentive_people_in_scope(v_actor, p_month) s)
           and u.joining_date is not null) x;
    v_years := least(coalesce((v_payload ->> 'maxTenureYear')::int, 1), v_years + 1);
    v_payload := v_payload || jsonb_build_object(
      'caps', coalesce((
        select jsonb_object_agg(s.key,
                 (select coalesce(jsonb_object_agg(y.key, y.value), '{}'::jsonb)
                    from jsonb_each(s.value) y
                   where case when y.key ~ '^[0-9]+$' then y.key::int end <= v_years))
          from jsonb_each(coalesce(v_payload -> 'caps', '{}'::jsonb)) s
         where s.key = any(v_structs)), '{}'::jsonb),
      'defaultTargets', coalesce((
        select jsonb_object_agg(t.key, t.value)
          from jsonb_each(coalesce(v_payload -> 'defaultTargets', '{}'::jsonb)) t
         where case when t.key ~ '^[0-9]+$' then t.key::int end <= v_years), '{}'::jsonb));
  end if;

  return jsonb_build_object(
    'month', p_month,
    'all_people', v_all,
    'rules_complete', v_all,
    'rules', case when v_rule_id is null then null
                  else jsonb_build_object('id', v_rule_id, 'effective_from', v_from, 'payload', v_payload) end,
    'profiles', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'user_id', p.user_id, 'full_name', u.full_name, 'employee_code', u.employee_code,
               'role', p.role, 'joining_date', u.joining_date, 'exit_date', u.exit_date,
               'structure_override', p.structure_override, 'is_active', p.is_active) order by u.full_name), '[]'::jsonb)
        from public.incentive_profiles p
        join public.users u on u.id = p.user_id
       where v_all or p.user_id in (select s.user_id from public.incentive_people_in_scope(v_actor, p_month) s)),
    'custom_targets', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', t.id, 'user_id', t.user_id, 'amount_paise', t.amount_paise,
               'from_month', t.from_month, 'to_month', t.to_month) order by t.user_id, t.from_month), '[]'::jsonb)
        from public.incentive_custom_targets t
       where v_all or t.user_id in (select s.user_id from public.incentive_people_in_scope(v_actor, p_month) s)),
    'pods', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', q.id, 'name', q.name, 'senior_id', q.senior_id,
               'effective_from', q.effective_from, 'effective_to', q.effective_to,
               'juniors', (select coalesce(jsonb_agg(m.junior_id order by m.junior_id), '[]'::jsonb)
                             from public.incentive_pod_members m where m.pod_id = q.id)) order by q.name), '[]'::jsonb)
        from public.incentive_pods q
       where q.effective_from <= p_month
         and (q.effective_to is null or q.effective_to >= p_month)
         and (v_all or q.senior_id = v_actor
              or exists (select 1 from public.incentive_pod_members m where m.pod_id = q.id and m.junior_id = v_actor)))
  );
end;
$fn$;


-- ═══ 7. Grants: doors to signed-in users, helpers to nobody ═════════════════════════════════════════════

revoke all on function public.incentive_month_ok(text)                                     from public, anon, authenticated;
revoke all on function public.incentive_forbid_change()                                    from public, anon, authenticated;
revoke all on function public.incentive_assert_entry()                                     from public, anon, authenticated;
revoke all on function public.incentive_assert_action(text)                                from public, anon, authenticated;
revoke all on function public.incentive_log(text, text, text, jsonb, jsonb, text)          from public, anon, authenticated;
revoke all on function public.incentive_people_in_scope(uuid, text)                        from public, anon, authenticated;

revoke all on function public.incentive_profile_save(uuid, text, text, text, boolean)                  from public, anon;
revoke all on function public.incentive_custom_target_save(uuid, uuid, bigint, text, text, text)        from public, anon;
revoke all on function public.incentive_pod_save(uuid, text, uuid, uuid[], text, text)                  from public, anon;
revoke all on function public.incentive_rule_version_add(text, jsonb, text)                             from public, anon;
revoke all on function public.incentive_config_read(text)                                               from public, anon;
grant execute on function public.incentive_profile_save(uuid, text, text, text, boolean)                to authenticated;
grant execute on function public.incentive_custom_target_save(uuid, uuid, bigint, text, text, text)    to authenticated;
grant execute on function public.incentive_pod_save(uuid, text, uuid, uuid[], text, text)               to authenticated;
grant execute on function public.incentive_rule_version_add(text, jsonb, text)                          to authenticated;
grant execute on function public.incentive_config_read(text)                                            to authenticated;


-- ═══ 8. Self-check (runs with the migration; a failure aborts it) ═══════════════════════════════════════

do $check$
declare
  t text;
begin
  foreach t in array array['incentive_profiles', 'incentive_custom_targets', 'incentive_pods',
                           'incentive_pod_members', 'incentive_rule_versions', 'incentive_audit'] loop
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                    where n.nspname = 'public' and c.relname = t and c.relrowsecurity) then
      raise exception 'SELF-CHECK: % is missing or has no row level security', t;
    end if;
    if has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete')
       or has_table_privilege('authenticated', 'public.' || t, 'select, insert, update, delete') then
      raise exception 'SELF-CHECK: a client role can touch % directly', t;
    end if;
  end loop;

  if (select count(*) from public.module_permission_actions mpa
        join public.permission_modules pm on pm.id = mpa.module_id
       where pm.module_key = 'incentives' and mpa.default_allowed = false) <> 5 then
    raise exception 'SELF-CHECK: the incentives module should register exactly five actions, none allowed by default';
  end if;
  if exists (select 1 from public.role_permissions rp join public.permission_modules pm on pm.id = rp.module_id
              where pm.module_key = 'incentives')
     or exists (select 1 from public.employee_permission_overrides o join public.permission_modules pm on pm.id = o.module_id
                 where pm.module_key = 'incentives') then
    raise exception 'SELF-CHECK: nobody may hold an incentive permission straight after this migration';
  end if;
  if exists (select 1 from public.incentive_rule_versions) then
    raise exception 'SELF-CHECK: the rule table must start empty; the real scheme is never loaded from a migration';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
end $check$;

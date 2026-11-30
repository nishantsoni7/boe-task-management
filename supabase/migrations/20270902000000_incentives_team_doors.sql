-- Sales Incentives, piece 3d: the doors the Team and pods screen needs (30 Nov 2026).
--
-- WHAT THIS ADDS (functions only: NO table, column, row or permission is created, changed or removed)
--   incentive_team_people()       manage only. Every active employee (and anyone who already has a profile) with their
--                                 joining date and whether they are on the scheme, so "Add a person" has something to pick
--                                 from. The users table is closed to the browser and the screen never uses the service role.
--   incentive_pod_change_from()   manage only. Creates a pod, or changes who is in it, FROM A MONTH, in ONE step: a pod that
--                                 has already run is closed the month before and a new one starts, so past months keep the
--                                 pod they had. A pod that has not begun yet is changed where it stands. The month cannot
--                                 be in the past. Atomic: if the new pod is refused, the old one is untouched.
--   incentive_pod_end()           manage only. A pod stops from a month (never in the past); a pod that never ran before
--                                 that month is removed.
--   incentive_this_month(), incentive_month_add()   internal helpers, no client grant.
--   incentive_profile_save()      RECREATED from 20270831000000 with ONE named edit (see the marker): a person who sits in
--                                 a pod now or later keeps their role and stays active until they leave the pod. Everything
--                                 else in the function is the applied text.
--
-- WHY. Nothing could put a person on the scheme or into a pod: the doors existed but no screen or loader used them. The two
-- new pod doors are how the screen keeps "past months stay as they were" (there is no month lock until piece 4); the profile
-- guard stops a role or active change from silently breaking a pod.
--
-- ROLLBACK (nothing else depends on these): drop function public.incentive_team_people();
--   drop function public.incentive_pod_change_from(uuid, text, uuid, uuid[], text); drop function public.incentive_pod_end(uuid, text);
--   drop function public.incentive_this_month(); drop function public.incentive_month_add(text, int);
--   then re-run the incentive_profile_save definition of 20270831000000. Pods the screen made stay as ordinary pods.

do $$
begin
  if to_regprocedure('public.incentive_pod_save(uuid,text,uuid,uuid[],text,text)') is null
     or to_regprocedure('public.incentive_profile_save(uuid,text,text,text,boolean)') is null
     or to_regprocedure('public.incentive_assert_action(text)') is null
     or to_regprocedure('public.incentive_month_ok(text)') is null
     or to_regprocedure('public.incentive_log(text,text,text,jsonb,jsonb,text)') is null then
    raise exception 'DEPENDENCY MISSING: 20270831000000 must be applied first';
  end if;
end $$;


-- ═══ 1. Internal helpers ═════════════════════════════════════════════════════════════════════════════

-- The current month in India (the app counts months in IST), as 'YYYY-MM'.
create or replace function public.incentive_this_month()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select to_char((now() at time zone 'Asia/Kolkata'), 'YYYY-MM')
$$;

-- A month moved by whole months: incentive_month_add('2026-12', -1) = '2026-11'.
create or replace function public.incentive_month_add(p_month text, p_by int)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select to_char(to_date(p_month || '-01', 'YYYY-MM-DD') + make_interval(months => p_by), 'YYYY-MM')
$$;

revoke all on function public.incentive_this_month()          from public, anon, authenticated;
revoke all on function public.incentive_month_add(text, int)  from public, anon, authenticated;


-- ═══ 2. The people the screen can add ════════════════════════════════════════════════════════════════

create or replace function public.incentive_team_people()
returns table (
  user_id        uuid,
  full_name      text,
  employee_code  text,
  joining_date   date,
  exit_date      date,
  is_active      boolean,
  on_scheme      boolean,
  scheme_role    text,
  scheme_active  boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
#variable_conflict use_column
declare
  v_actor uuid := public.incentive_assert_action('manage');
begin
  return query
  select u.id, u.full_name, u.employee_code, u.joining_date, u.exit_date,
         coalesce(u.is_active, false), (p.user_id is not null), p.role, p.is_active
    from public.users u
    left join public.incentive_profiles p on p.user_id = u.id
   where coalesce(u.is_deleted, false) = false
     and (coalesce(u.is_active, false) or p.user_id is not null)
   order by u.full_name, u.id;
end;
$fn$;


-- ═══ 3. A person's role and "active" cannot change under a pod ═══════════════════════════════════════

-- The applied text of 20270831000000 with ONE named edit: the block marked "piece 3d".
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

  -- piece 3d: a person who leads a pod, or sits in one, now or later, keeps their role and stays active until they leave it.
  if v_before is not null
     and ((v_before ->> 'role') is distinct from p_role
          or (coalesce((v_before ->> 'is_active')::boolean, true) and not coalesce(p_active, true)))
     and exists (
       select 1
         from public.incentive_pods q
        where (q.effective_to is null or q.effective_to >= public.incentive_this_month())
          and (q.senior_id = p_user
               or exists (select 1 from public.incentive_pod_members m where m.pod_id = q.id and m.junior_id = p_user))) then
    raise exception 'INCENTIVE_PROFILE_IN_POD: take this person out of their pod first, from this month or later, then change their role or switch them off'
      using errcode = '22023';
  end if;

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


-- ═══ 4. Pods change from a month, never the past ═════════════════════════════════════════════════════

-- p_id null: a new pod from p_from. Otherwise the pod p_id is changed from p_from: name, senior and juniors.
--   - a pod that began BEFORE p_from is closed the month before and a new pod starts at p_from (history keeps the old one),
--     taking over the old pod's end month;
--   - a pod that has not begun before p_from is changed where it stands, its own window kept.
-- All the checks of incentive_pod_save apply (active senior profile, active junior profiles, one pod at a time). One function,
-- one transaction: if the new pod is refused, nothing was closed.
create or replace function public.incentive_pod_change_from(
  p_id uuid, p_name text, p_senior uuid, p_juniors uuid[], p_from text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor       uuid := public.incentive_assert_action('manage');
  v_old         public.incentive_pods%rowtype;
  v_old_juniors uuid[];
  v_new         uuid;
begin
  if not public.incentive_month_ok(p_from) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if p_from < public.incentive_this_month() then
    raise exception 'INCENTIVE_PAST_MONTH: a change can start this month or later; past months stay as they were' using errcode = '22023';
  end if;

  if p_id is null then
    return public.incentive_pod_save(null, p_name, p_senior, p_juniors, p_from, null);
  end if;

  select * into v_old from public.incentive_pods where id = p_id for update;
  if not found then
    raise exception 'INCENTIVE_POD_NOT_FOUND: no such pod' using errcode = 'P0002';
  end if;
  if v_old.effective_to is not null and v_old.effective_to < p_from then
    raise exception 'INCENTIVE_POD_ENDED: this pod ended before %', p_from using errcode = '22023';
  end if;

  if v_old.effective_from >= p_from then
    return public.incentive_pod_save(p_id, p_name, p_senior, p_juniors, v_old.effective_from, v_old.effective_to);
  end if;

  select coalesce(array_agg(m.junior_id order by m.junior_id), '{}') into v_old_juniors
    from public.incentive_pod_members m where m.pod_id = p_id;

  perform public.incentive_pod_save(p_id, v_old.name, v_old.senior_id, v_old_juniors, v_old.effective_from,
                                    public.incentive_month_add(p_from, -1));
  v_new := public.incentive_pod_save(null, p_name, p_senior, p_juniors, p_from, v_old.effective_to);

  perform public.incentive_log('pod_changed_from', 'incentive_pod', v_new::text,
    to_jsonb(v_old) || jsonb_build_object('juniors', to_jsonb(v_old_juniors)),
    (select to_jsonb(q) from public.incentive_pods q where q.id = v_new), 'from ' || p_from);
  return v_new;
end;
$fn$;

-- A pod stops from p_from. It keeps its past months. A pod that never ran before p_from is removed.
create or replace function public.incentive_pod_end(p_id uuid, p_from text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := public.incentive_assert_action('manage');
  v_old    public.incentive_pods%rowtype;
  v_before jsonb;
begin
  if not public.incentive_month_ok(p_from) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if p_from < public.incentive_this_month() then
    raise exception 'INCENTIVE_PAST_MONTH: a pod can stop from this month or later; past months stay as they were' using errcode = '22023';
  end if;

  select * into v_old from public.incentive_pods where id = p_id for update;
  if not found then
    raise exception 'INCENTIVE_POD_NOT_FOUND: no such pod' using errcode = 'P0002';
  end if;
  if v_old.effective_to is not null and v_old.effective_to < p_from then
    raise exception 'INCENTIVE_POD_ENDED: this pod has already ended' using errcode = '22023';
  end if;

  v_before := to_jsonb(v_old) || jsonb_build_object('juniors',
    (select coalesce(jsonb_agg(m.junior_id order by m.junior_id), '[]'::jsonb) from public.incentive_pod_members m where m.pod_id = p_id));

  if v_old.effective_from >= p_from then
    delete from public.incentive_pods where id = p_id;
    perform public.incentive_log('pod_removed', 'incentive_pod', p_id::text, v_before, null, 'never ran before ' || p_from);
  else
    update public.incentive_pods set effective_to = public.incentive_month_add(p_from, -1) where id = p_id;
    perform public.incentive_log('pod_ended', 'incentive_pod', p_id::text, v_before,
      (select to_jsonb(q) from public.incentive_pods q where q.id = p_id), 'from ' || p_from);
  end if;
end;
$fn$;


-- ═══ 5. Grants: doors to signed-in users, each re-checks the caller ══════════════════════════════════

revoke all on function public.incentive_profile_save(uuid, text, text, text, boolean)         from public, anon;
revoke all on function public.incentive_team_people()                                          from public, anon;
revoke all on function public.incentive_pod_change_from(uuid, text, uuid, uuid[], text)        from public, anon;
revoke all on function public.incentive_pod_end(uuid, text)                                    from public, anon;
grant execute on function public.incentive_profile_save(uuid, text, text, text, boolean)       to authenticated;
grant execute on function public.incentive_team_people()                                        to authenticated;
grant execute on function public.incentive_pod_change_from(uuid, text, uuid, uuid[], text)      to authenticated;
grant execute on function public.incentive_pod_end(uuid, text)                                  to authenticated;


-- ═══ 6. Self-check (runs with the migration; a failure aborts it) ════════════════════════════════════

do $check$
begin
  if has_function_privilege('anon', 'public.incentive_team_people()', 'execute')
     or has_function_privilege('anon', 'public.incentive_pod_change_from(uuid, text, uuid, uuid[], text)', 'execute')
     or has_function_privilege('anon', 'public.incentive_pod_end(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.incentive_profile_save(uuid, text, text, text, boolean)', 'execute') then
    raise exception 'SELF-CHECK: a door is open to the signed-out role';
  end if;
  if has_function_privilege('authenticated', 'public.incentive_this_month()', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_month_add(text, int)', 'execute') then
    raise exception 'SELF-CHECK: an internal helper is open to clients';
  end if;
  if not has_function_privilege('authenticated', 'public.incentive_team_people()', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_pod_change_from(uuid, text, uuid, uuid[], text)', 'execute')
     or not has_function_privilege('authenticated', 'public.incentive_pod_end(uuid, text)', 'execute') then
    raise exception 'SELF-CHECK: a door is closed to signed-in users';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
  if public.incentive_month_add('2026-12', -1) <> '2026-11' or public.incentive_month_add('2026-12', 1) <> '2027-01'
     or public.incentive_month_add('2027-01', -1) <> '2026-12' then
    raise exception 'SELF-CHECK: month arithmetic is wrong';
  end if;
end $check$;

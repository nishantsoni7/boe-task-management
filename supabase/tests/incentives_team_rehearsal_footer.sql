-- Rehearsal checks for Sales Incentives piece 3d (20270902000000: the Team and pods doors).
--
-- HOW TO USE (everything is rolled back; nothing remains):
--   1. node scripts/dev/rehearse-migration.mjs supabase/migrations/20270902000000_incentives_team_doors.sql \
--        supabase/tests/incentives_team_rehearsal_footer.sql <out.sql>
--   2. supabase db query --linked --file <out.sql>      (Windows path, MSYS_NO_PATHCONV=1)
-- The last row printed must be REHEARSAL OK. Run it AFTER the three earlier migrations are applied (it needs their tables).
--
-- It runs against the real schema and picks its own fixture: six ordinary active people with no incentive profile yet (a
-- manager, a senior, three juniors, a person who may only look) and a spare administrator. It grants permissions INSIDE the
-- transaction, drives every door as each of them, and checks both what is allowed and what must be refused.

create function public.zz_expect(p_sql text, p_prefix text)
returns void
language plpgsql
as $$
begin
  execute p_sql;
  raise exception 'REHEARSAL: expected a refusal starting "%" but it succeeded: %', p_prefix, p_sql;
exception when others then
  if sqlerrm like 'REHEARSAL:%' then raise; end if;
  if sqlerrm not like p_prefix || '%' then
    raise exception 'REHEARSAL: wanted a refusal starting "%", got "%" for %', p_prefix, sqlerrm, p_sql;
  end if;
end;
$$;
grant execute on function public.zz_expect(text, text) to anon, authenticated;

-- Act as a person (or as the signed-out role when null), and go back to the database owner.
create function public.zz_as(p_user uuid)
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    case when p_user is null then json_build_object('role', 'anon')::text
         else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
  if p_user is null then execute 'set local role anon'; else execute 'set local role authenticated'; end if;
end;
$$;
grant execute on function public.zz_as(uuid) to anon, authenticated;

create function public.zz_owner()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
end;
$$;
grant execute on function public.zz_owner() to anon, authenticated;

-- Pods in the past, made through the OLDER door (it allows past months), as the manager. Return the new pod's id.
create function public.zz_make_old_pod(p_senior uuid, p_junior uuid, p_from text)
returns uuid
language plpgsql
as $$
declare v_m uuid;
begin
  select m into v_m from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  return public.incentive_pod_save(null, 'Rehearsal old pod', p_senior, array[p_junior], p_from, null);
end;
$$;
create function public.zz_make_gone_pod(p_senior uuid, p_junior uuid, p_from text, p_to text)
returns uuid
language plpgsql
as $$
declare v_m uuid;
begin
  select m into v_m from zz_ctx;
  perform set_config('request.jwt.claims', json_build_object('sub', v_m, 'role', 'authenticated')::text, true);
  return public.incentive_pod_save(null, 'Rehearsal gone pod', p_senior, array[p_junior], p_from, p_to);
end;
$$;

create temp table zz_ctx (
  m uuid, s uuid, a uuid, b uuid, c uuid, p uuid, adm uuid,
  this_m text, next_m text, prev_m text, older_m text, far_m text, far2_m text
);
grant select on zz_ctx to anon, authenticated;
create temp table zz_ids (k text primary key, v uuid);
grant select, insert on zz_ids to anon, authenticated;
create temp table zz_notes (note text);
grant select, insert on zz_notes to anon, authenticated;

-- ── Block 0: fixture and grants (as the database owner) ──────────────────────────────────────────────
do $t$
declare
  v_people uuid[]; v_adm uuid; v_now date := (timezone('Asia/Kolkata', now()))::date;
  v_first date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
begin
  v_people := array(select u.id from public.users u
                     where u.is_active and coalesce(u.is_deleted, false) = false and u.role is distinct from 'admin'
                       and not exists (select 1 from public.incentive_profiles ip where ip.user_id = u.id)
                       and not exists (select 1 from public.employee_permission_overrides epo
                                         join public.permission_modules pm on pm.id = epo.module_id
                                        where epo.user_id = u.id and pm.module_key = 'incentives')
                     order by u.created_at desc limit 6);
  if cardinality(v_people) < 6 then raise exception 'REHEARSAL: need six ordinary active people with no incentive profile or grant'; end if;
  select u.id into v_adm from public.users u
   where u.role = 'admin' and u.is_active and coalesce(u.is_deleted, false) = false and u.id <> all (v_people)
   order by u.created_at limit 1;

  -- the months, written out independently of the helpers under test
  insert into zz_ctx values (v_people[1], v_people[2], v_people[3], v_people[4], v_people[5], v_people[6], v_adm,
    to_char(v_first, 'YYYY-MM'),
    to_char(v_first + interval '1 month', 'YYYY-MM'),
    to_char(v_first - interval '1 month', 'YYYY-MM'),
    to_char(v_first - interval '2 months', 'YYYY-MM'),
    to_char(v_first - interval '6 months', 'YYYY-MM'),
    to_char(v_first - interval '5 months', 'YYYY-MM'));

  -- grants, inside the transaction only: m manages and sees everything, p may only look
  insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
  select g.u, pm.id, pa.id, true, g.u, now()
    from (values (v_people[1], 'view'), (v_people[1], 'view_all'), (v_people[1], 'manage'),
                 (v_people[2], 'view'),
                 (v_people[6], 'view')) as g(u, act)
    join public.permission_actions pa on pa.action_key = g.act
   cross join (select id from public.permission_modules where module_key = 'incentives') pm;

  if v_adm is null then insert into zz_notes values ('no spare administrator: the "administrator without a grant is refused" check was skipped'); end if;
end $t$;

-- ── Block 1: who may use the doors ───────────────────────────────────────────────────────────────────
do $t$
declare c zz_ctx%rowtype; n int;
begin
  select * into c from zz_ctx;

  -- helpers are internal: nobody calls them
  perform public.zz_as(c.m);
  perform public.zz_expect('select public.incentive_this_month()', 'permission denied');
  perform public.zz_expect('select public.incentive_month_add(''2026-12'', 1)', 'permission denied');

  -- the manager sees the people, none on the scheme yet
  select count(*) into n from public.incentive_team_people() t where t.user_id in (c.m, c.s, c.a, c.b, c.c, c.p);
  if n <> 6 then raise exception 'REHEARSAL: the manager should see all six fixture people, saw %', n; end if;
  if exists (select 1 from public.incentive_team_people() t where t.user_id in (c.m, c.s, c.a, c.b, c.c, c.p) and t.on_scheme) then
    raise exception 'REHEARSAL: nobody should be on the scheme yet';
  end if;

  -- a person who may only look, and an administrator without a grant, are refused every door
  foreach n in array array[1, 2] loop
    perform public.zz_as(case n when 1 then c.p else c.adm end);
    if n = 2 and c.adm is null then continue; end if;
    perform public.zz_expect('select * from public.incentive_team_people()', 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect(format('select public.incentive_pod_change_from(null, ''x'', %L, array[%L]::uuid[], %L)', c.s, c.a, c.next_m), 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect(format('select public.incentive_pod_end(%L, %L)', gen_random_uuid(), c.next_m), 'INCENTIVE_FORBIDDEN');
    perform public.zz_expect(format('select public.incentive_profile_save(%L, ''junior'', null, null, true)', c.a), 'INCENTIVE_FORBIDDEN');
  end loop;

  -- signed out: closed
  perform public.zz_as(null);
  perform public.zz_expect('select * from public.incentive_team_people()', 'permission denied');
  perform public.zz_expect(format('select public.incentive_pod_end(%L, %L)', gen_random_uuid(), c.next_m), 'permission denied');
  perform public.zz_owner();
end $t$;

-- ── Block 2: put people on the scheme, then the profile guard and the pod doors ──────────────────────
do $t$
declare
  c zz_ctx%rowtype; n int; v_id uuid; v_old uuid; v_new uuid; v_gone uuid; r record; v_jun uuid[];
begin
  select * into c from zz_ctx;

  -- profiles, through the existing door, as the manager
  perform public.zz_as(c.m);
  perform public.incentive_profile_save(c.s, 'senior', null, null, true);
  perform public.incentive_profile_save(c.a, 'junior', null, null, true);
  perform public.incentive_profile_save(c.b, 'junior', null, null, true);
  perform public.incentive_profile_save(c.c, 'junior', null, null, true);
  select count(*) into n from public.incentive_team_people() t where t.on_scheme and t.user_id in (c.s, c.a, c.b, c.c);
  if n <> 4 then raise exception 'REHEARSAL: four people should now be on the scheme, saw %', n; end if;
  if (select t.scheme_role from public.incentive_team_people() t where t.user_id = c.s) <> 'senior' then
    raise exception 'REHEARSAL: the senior should read as senior';
  end if;

  -- the past is refused, for a new pod and for ending one
  perform public.zz_expect(format('select public.incentive_pod_change_from(null, ''Pod A'', %L, array[%L]::uuid[], %L)', c.s, c.a, c.prev_m), 'INCENTIVE_PAST_MONTH');
  perform public.zz_expect(format('select public.incentive_pod_end(%L, %L)', gen_random_uuid(), c.prev_m), 'INCENTIVE_PAST_MONTH');
  perform public.zz_expect(format('select public.incentive_pod_change_from(null, ''Pod A'', %L, array[%L]::uuid[], ''2026-13'')', c.s, c.a), 'INCENTIVE_MONTH');
  perform public.zz_expect(format('select public.incentive_pod_change_from(%L, ''x'', %L, array[%L]::uuid[], %L)', gen_random_uuid(), c.s, c.a, c.next_m), 'INCENTIVE_POD_NOT_FOUND');
  perform public.zz_expect(format('select public.incentive_pod_end(%L, %L)', gen_random_uuid(), c.next_m), 'INCENTIVE_POD_NOT_FOUND');

  -- a new pod from next month
  v_id := public.incentive_pod_change_from(null, 'Pod A', c.s, array[c.a], c.next_m);
  insert into zz_ids values ('pod_a', v_id);
  perform public.zz_owner();
  select * into r from public.incentive_pods where id = v_id;
  if r.effective_from <> c.next_m or r.effective_to is not null or r.senior_id <> c.s or r.name <> 'Pod A' then
    raise exception 'REHEARSAL: the new pod is wrong: %', to_jsonb(r);
  end if;

  -- a pod that has not begun yet is changed where it stands: same id, same window, new members and name
  perform public.zz_as(c.m);
  v_new := public.incentive_pod_change_from(v_id, 'Pod A2', c.s, array[c.a, c.b], c.next_m);
  perform public.zz_owner();
  if v_new <> v_id then raise exception 'REHEARSAL: a pod that has not begun should be changed in place'; end if;
  select * into r from public.incentive_pods where id = v_id;
  if r.name <> 'Pod A2' or r.effective_from <> c.next_m then raise exception 'REHEARSAL: in-place change wrong: %', to_jsonb(r); end if;
  select array_agg(m2.junior_id order by m2.junior_id) into v_jun from public.incentive_pod_members m2 where m2.pod_id = v_id;
  if v_jun is distinct from (select array_agg(x order by x) from unnest(array[c.a, c.b]) x) then raise exception 'REHEARSAL: in-place members wrong'; end if;
  if (select count(*) from public.incentive_pods where senior_id = c.s) <> 1 then raise exception 'REHEARSAL: an in-place change must not add a pod'; end if;

  -- a pod that has ALREADY RUN (made through the older door, which allows the past) is closed the month before and a new one starts
  v_old := public.zz_make_old_pod(c.s, c.c, c.older_m);
  perform public.zz_as(c.m);
  v_new := public.incentive_pod_change_from(v_old, 'Old pod 2', c.s, array[c.c], c.this_m);
  perform public.zz_owner();
  insert into zz_ids values ('old2', v_new);
  if v_new = v_old then raise exception 'REHEARSAL: a pod that has run must become a NEW pod'; end if;
  select * into r from public.incentive_pods where id = v_old;
  if r.effective_to is distinct from c.prev_m or r.effective_from <> c.older_m then raise exception 'REHEARSAL: the old pod should end last month and keep its start: %', to_jsonb(r); end if;
  if not exists (select 1 from public.incentive_pod_members where pod_id = v_old and junior_id = c.c) then
    raise exception 'REHEARSAL: the old pod must keep its members for the past months';
  end if;
  select * into r from public.incentive_pods where id = v_new;
  if r.effective_from <> c.this_m or r.effective_to is not null or r.name <> 'Old pod 2' then raise exception 'REHEARSAL: the new pod is wrong: %', to_jsonb(r); end if;
  if not exists (select 1 from public.incentive_audit where action = 'pod_changed_from' and actor = c.m and entity_id = v_new::text) then
    raise exception 'REHEARSAL: the change should be in the audit trail';
  end if;
  -- the reader still answers: the senior sees the pod this month
  perform public.zz_as(c.s);
  if (select jsonb_array_length(public.incentive_config_read(c.this_m) -> 'pods')) <> 1 then raise exception 'REHEARSAL: the senior should see the one running pod this month'; end if;
  perform public.zz_owner();

  -- atomic: a refused new pod must leave the old one UNTOUCHED (a is in Pod A2 from next month, so [c, a] overlaps)
  perform public.zz_as(c.m);
  perform public.zz_expect(format('select public.incentive_pod_change_from(%L, ''Clash'', %L, array[%L, %L]::uuid[], %L)', v_new, c.s, c.c, c.a, c.next_m), 'INCENTIVE_POD_OVERLAP');
  perform public.zz_owner();
  select * into r from public.incentive_pods where id = v_new;
  if r.effective_to is not null or r.name <> 'Old pod 2' then raise exception 'REHEARSAL: a refused change must not close the old pod: %', to_jsonb(r); end if;
  if (select count(*) from public.incentive_pods where senior_id = c.s) <> 3 then raise exception 'REHEARSAL: a refused change must not add a pod'; end if;

  -- a pod that has already ended cannot be changed or ended again
  v_gone := public.zz_make_gone_pod(c.s, c.c, c.far_m, c.far2_m);
  perform public.zz_as(c.m);
  perform public.zz_expect(format('select public.incentive_pod_change_from(%L, ''x'', %L, array[%L]::uuid[], %L)', v_gone, c.s, c.c, c.this_m), 'INCENTIVE_POD_ENDED');
  perform public.zz_expect(format('select public.incentive_pod_end(%L, %L)', v_gone, c.this_m), 'INCENTIVE_POD_ENDED');
  perform public.zz_owner();

  insert into zz_ids values ('old1', v_old), ('gone', v_gone);
end $t$;

-- ── Block 3: ending pods, and the profile guard ──────────────────────────────────────────────────────
do $t$
declare c zz_ctx%rowtype; r record; v_a uuid; v_old2 uuid; v_old1 uuid; v_gone uuid; v_ran uuid;
begin
  select * into c from zz_ctx;
  select v into v_a from zz_ids where k = 'pod_a';
  select v into v_old2 from zz_ids where k = 'old2';
  select v into v_old1 from zz_ids where k = 'old1';
  select v into v_gone from zz_ids where k = 'gone';

  -- the profile guard: people in or leading a pod now or later cannot change role or be switched off
  perform public.zz_as(c.m);
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, true)', c.a), 'INCENTIVE_PROFILE_IN_POD');
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''junior'', null, null, false)', c.a), 'INCENTIVE_PROFILE_IN_POD');
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''junior'', null, null, true)', c.s), 'INCENTIVE_PROFILE_IN_POD');
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, false)', c.s), 'INCENTIVE_PROFILE_IN_POD');
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, true)', c.c), 'INCENTIVE_PROFILE_IN_POD');  -- c is in Old pod 2, running now
  -- ...but anything that is not the role or "active" is still allowed (an override with its reason)
  perform public.incentive_profile_save(c.a, 'junior', 'zz_override', 'rehearsal override', true);
  perform public.zz_owner();
  if (select structure_override from public.incentive_profiles where user_id = c.a) <> 'zz_override' then raise exception 'REHEARSAL: an override change under a pod should be allowed'; end if;

  -- ending a pod that has run: it keeps its past, stops from the month; c is still in it THIS month, so still guarded
  perform public.zz_as(c.m);
  perform public.incentive_pod_end(v_old2, c.next_m);
  perform public.zz_owner();
  select * into r from public.incentive_pods where id = v_old2;
  if r.effective_to is distinct from c.this_m then raise exception 'REHEARSAL: ending from next month should leave this month in: %', to_jsonb(r); end if;
  perform public.zz_as(c.m);
  perform public.zz_expect(format('select public.incentive_profile_save(%L, ''senior'', null, null, true)', c.c), 'INCENTIVE_PROFILE_IN_POD');
  -- ending it from THIS month: it never ran before this month, so it is removed with its members; c is now free (the older pod ended last month)
  perform public.incentive_pod_end(v_old2, c.this_m);
  perform public.zz_owner();
  if exists (select 1 from public.incentive_pods where id = v_old2) or exists (select 1 from public.incentive_pod_members where pod_id = v_old2) then
    raise exception 'REHEARSAL: a pod that never ran before the month should be removed with its members';
  end if;
  if not exists (select 1 from public.incentive_audit where action = 'pod_removed' and actor = c.m and entity_id = v_old2::text) then raise exception 'REHEARSAL: the removal should be in the audit trail'; end if;
  perform public.zz_as(c.m);
  perform public.incentive_profile_save(c.c, 'senior', null, null, true);
  perform public.incentive_profile_save(c.c, 'junior', null, null, true);
  perform public.zz_owner();

  -- the old pod that ended last month, and the long-gone one, are untouched by all of this
  select * into r from public.incentive_pods where id = v_old1;
  if r.effective_to is distinct from c.prev_m then raise exception 'REHEARSAL: the pod that ended last month changed'; end if;

  -- ending Pod A (next month onwards, never began): removed
  perform public.zz_as(c.m);
  perform public.incentive_pod_end(v_a, c.next_m);
  perform public.zz_owner();
  if exists (select 1 from public.incentive_pods where id = v_a) then raise exception 'REHEARSAL: Pod A should be removed'; end if;
  if not exists (select 1 from public.incentive_audit where action = 'pod_removed' and actor = c.m and entity_id = v_a::text) then raise exception 'REHEARSAL: the removal should be in the audit trail'; end if;
  -- a pod that RAN is ended with its end month set (made fresh: Old pod 3, from the older month)
  v_ran := public.zz_make_old_pod(c.s, c.b, c.older_m);
  perform public.zz_as(c.m);
  perform public.incentive_pod_end(v_ran, c.this_m);
  perform public.zz_owner();
  select * into r from public.incentive_pods where id = v_ran;
  if r.effective_to is distinct from c.prev_m then raise exception 'REHEARSAL: a pod that ran should stop at last month: %', to_jsonb(r); end if;
  if not exists (select 1 from public.incentive_audit where action = 'pod_ended' and actor = c.m and entity_id = r.id::text) then raise exception 'REHEARSAL: the ending should be in the audit trail'; end if;
end $t$;

-- ── Block 4: grants and the function inventory ───────────────────────────────────────────────────────
do $t$
declare n int;
begin
  perform public.zz_owner();
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'incentive\_%';
  if n <> 27 then raise exception 'REHEARSAL: expected 27 incentive functions (22 + 5), found %', n; end if;
  if has_function_privilege('anon', 'public.incentive_team_people()', 'execute') or has_function_privilege('authenticated', 'public.incentive_this_month()', 'execute') then
    raise exception 'REHEARSAL: a grant is wrong';
  end if;
  if exists (select 1 from public.incentive_pods q where q.effective_to is not null and q.effective_to < q.effective_from) then raise exception 'REHEARSAL: a pod window is upside down'; end if;
end $t$;

drop function public.zz_expect(text, text);
drop function public.zz_as(uuid);
drop function public.zz_owner();
drop function public.zz_make_old_pod(uuid, uuid, text);
drop function public.zz_make_gone_pod(uuid, uuid, text, text);
select 'REHEARSAL OK' as result, coalesce((select string_agg(note, ' | ') from zz_notes), 'every check ran') as notes;

-- Sales pods board: one read and one save for the drag-and-drop screen in My Role & Pay > Team and pods.
--
-- Functions only: no table, column, policy, permission or row changes. The save is ONE transaction built on the applied
-- doors (incentive_pod_end, incentive_profile_save, incentive_pod_save), so moving a person between two pods can never
-- half-save, and every rule those doors hold still holds. Both need incentives.manage.
--
-- ROLLBACK (nothing else depends on these): drop function public.incentive_pod_board_save(text, jsonb, jsonb, uuid[], uuid[]);
--   drop function public.incentive_pod_board(text); drop function public.incentive_pod_board_pods(text);

-- The pods in force in a month, in one fixed order: what the board shows, and what a save is compared with.
create function public.incentive_pod_board_pods(p_month text)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'senior', q.senior_id, 'juniors',
           (select coalesce(jsonb_agg(m.junior_id order by m.junior_id), '[]'::jsonb)
              from public.incentive_pod_members m where m.pod_id = q.id)) order by q.name, q.id), '[]'::jsonb)
    from public.incentive_pods q
   where p_month between q.effective_from and coalesce(q.effective_to, '9999-12')
$$;

-- The board for a month: its pods, and the people who can stand on it (the active sales team, plus anybody already in one
-- of its pods, so a person who left is seen and can be taken out).
create function public.incentive_pod_board(p_month text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor uuid := public.incentive_assert_action('manage');
  v_this  text := public.incentive_this_month();
  v_pods  jsonb;
begin
  if not public.incentive_month_ok(p_month) or p_month < v_this then
    raise exception 'INCENTIVE_MONTH: the board opens for this month or later' using errcode = '22023';
  end if;
  v_pods := public.incentive_pod_board_pods(p_month);
  return jsonb_build_object(
    'month', p_month,
    'thisMonth', v_this,
    'pods', v_pods,
    -- A pod that starts after this month, or stops: saving this month's board replaces that plan.
    'plannedLater', exists (select 1 from public.incentive_pods q
                             where q.effective_from > p_month or (q.effective_from <= p_month and q.effective_to >= p_month)),
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'name', x.full_name, 'eligible', x.eligible, 'off', x.off, 'podRole', x.pod_role,
               'openOrders', (select count(*) from public.orders o
                               where coalesce(o.assigned_to, o.requested_by) = x.id
                                 and o.status not in ('dispatched', 'cancelled')
                                 and coalesce(o.is_test_data, false) = false)) order by x.full_name, x.id), '[]'::jsonb)
        from (
          select u.id, u.full_name,
                 (coalesce(u.is_active, false) and not coalesce(u.is_deleted, false) and u.team::text = 'sales') as eligible,
                 (p.user_id is not null and not p.is_active) as off,
                 -- The role a person holds in a pod THIS month: it cannot change under that pod.
                 case when exists (select 1 from public.incentive_pods q
                                    where v_this between q.effective_from and coalesce(q.effective_to, '9999-12')
                                      and (q.senior_id = u.id or exists (select 1 from public.incentive_pod_members m
                                                                          where m.pod_id = q.id and m.junior_id = u.id)))
                      then p.role end as pod_role,
                 exists (select 1 from jsonb_array_elements(v_pods) e
                          where e ->> 'senior' = u.id::text or e -> 'juniors' ? u.id::text) as in_pod
            from public.users u
            left join public.incentive_profiles p on p.user_id = u.id) x
       where x.eligible or x.in_pod));
end;
$fn$;

-- Make the pods from p_from onwards exactly p_pods ([{id, name, senior, juniors}]; id null for a new one).
-- p_seen: the pods the screen was drawn from; if they are not the pods now, nothing is saved.
-- p_off: people to mark inactive for pods. p_on: people to make available again. Months before p_from are untouched.
create function public.incentive_pod_board_save(p_from text, p_seen jsonb, p_pods jsonb, p_off uuid[], p_on uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor  uuid := public.incentive_assert_action('manage');
  v_placed uuid[];
  v_name   text;
  r        record;
begin
  if not public.incentive_month_ok(p_from) then
    raise exception 'INCENTIVE_MONTH: months are written like 2026-12' using errcode = '22023';
  end if;
  if p_from < public.incentive_this_month() then
    raise exception 'INCENTIVE_PAST_MONTH: a change can start this month or later; past months stay as they were' using errcode = '22023';
  end if;
  if p_pods is null or jsonb_typeof(p_pods) <> 'array' then
    raise exception 'INCENTIVE_POD_BOARD: send the pods' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('incentive_pod_board', 0));
  if public.incentive_pod_board_pods(p_from) is distinct from p_seen then
    raise exception 'INCENTIVE_POD_STALE: the pods were changed somewhere else; discard and start again from the latest' using errcode = '22023';
  end if;

  select coalesce(array_agg(x.id), '{}') into v_placed
    from (select (e ->> 'senior')::uuid as id from jsonb_array_elements(p_pods) e
          union all
          select j::uuid from jsonb_array_elements(p_pods) e, jsonb_array_elements_text(e -> 'juniors') j) x;
  if array_position(v_placed, null) is not null then
    raise exception 'INCENTIVE_POD_SENIOR: every pod needs a senior' using errcode = '22023';
  end if;
  if cardinality(v_placed || coalesce(p_off, '{}') || coalesce(p_on, '{}'))
     <> (select count(distinct x) from unnest(v_placed || coalesce(p_off, '{}') || coalesce(p_on, '{}')) x) then
    raise exception 'INCENTIVE_POD_TWICE: a person can be in only one place' using errcode = '22023';
  end if;
  select coalesce(u.full_name, 'Somebody') into v_name
    from unnest(v_placed || coalesce(p_off, '{}') || coalesce(p_on, '{}')) x
    left join public.users u on u.id = x
   where u.id is null or not coalesce(u.is_active, false) or coalesce(u.is_deleted, false) or u.team::text is distinct from 'sales'
   limit 1;
  if found then
    raise exception 'INCENTIVE_POD_NOT_SALES: % is not an active member of the sales team', v_name using errcode = '22023';
  end if;

  -- 1. Pods that stay exactly as they are run on; every other pod still running at p_from, or planned after it, stops there.
  for r in
    select q.id, q.effective_to,
           (q.effective_from <= p_from and exists (
              select 1 from jsonb_array_elements(p_pods) e
               where e ->> 'id' = q.id::text and btrim(e ->> 'name') = q.name and e ->> 'senior' = q.senior_id::text
                 and (select coalesce(array_agg(j::uuid order by j::uuid), '{}') from jsonb_array_elements_text(e -> 'juniors') j)
                   = (select coalesce(array_agg(m.junior_id order by m.junior_id), '{}') from public.incentive_pod_members m where m.pod_id = q.id)
           )) as same
      from public.incentive_pods q
     where coalesce(q.effective_to, '9999-12') >= p_from
     order by q.id
  loop
    if not r.same then
      perform public.incentive_pod_end(r.id, p_from);
    elsif r.effective_to is not null then
      update public.incentive_pods set effective_to = null where id = r.id;
    end if;
  end loop;

  -- 2. Where a person stands decides their role. A structure set by hand is kept.
  for r in
    select x.id, x.role, x.active, p.structure_override, p.override_reason
      from (select (e ->> 'senior')::uuid as id, 'senior' as role, true as active from jsonb_array_elements(p_pods) e
            union all
            select j::uuid, 'junior', true from jsonb_array_elements(p_pods) e, jsonb_array_elements_text(e -> 'juniors') j
            union all
            select o, null, false from unnest(coalesce(p_off, '{}')) o
            union all
            select o, null, true from unnest(coalesce(p_on, '{}')) o) x
      left join public.incentive_profiles p on p.user_id = x.id
     where p.user_id is null or p.is_active <> x.active or p.role <> coalesce(x.role, p.role)
  loop
    perform public.incentive_profile_save(r.id,
      coalesce(r.role, (select p.role from public.incentive_profiles p where p.user_id = r.id), 'junior'),
      r.structure_override, r.override_reason, r.active);
  end loop;

  -- 3. The new and changed pods begin. (One kept in step 1 is still open and is skipped.)
  for r in select e from jsonb_array_elements(p_pods) e loop
    if not exists (select 1 from public.incentive_pods q where q.id::text = r.e ->> 'id' and q.effective_to is null) then
      perform public.incentive_pod_save(null, r.e ->> 'name', (r.e ->> 'senior')::uuid,
        (select array_agg(j::uuid) from jsonb_array_elements_text(r.e -> 'juniors') j), p_from, null);
    end if;
  end loop;

  perform public.incentive_log('pod_board_saved', 'incentive_pod', 'board', p_seen, public.incentive_pod_board_pods(p_from), 'from ' || p_from);
end;
$fn$;

revoke all on function public.incentive_pod_board_pods(text) from public, anon, authenticated;
revoke all on function public.incentive_pod_board(text), public.incentive_pod_board_save(text, jsonb, jsonb, uuid[], uuid[]) from public, anon;
grant execute on function public.incentive_pod_board(text), public.incentive_pod_board_save(text, jsonb, jsonb, uuid[], uuid[]) to authenticated;

notify pgrst, 'reload schema';

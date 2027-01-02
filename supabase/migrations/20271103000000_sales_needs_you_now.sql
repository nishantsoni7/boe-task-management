-- Sales: "Needs you now" (owner, 2 Jan 2027). One rule decides which open leads need somebody now, and My day, the Team page and
-- the morning alert all read it. Before this the Team page's "At risk now" caught about 790 of 1,070 open leads, and a
-- salesperson's day could hold 300, so nobody could act on either.
--
-- CHANGES: functions only. No table, column, policy or stored row is touched.
--   new       sales_lead_is_old, sales_lead_urgent, sales_urgent_summary (internal), sales_urgent_give, sales_urgent_remind
--   replaced  sales_lead_row (+ urgent, old), sales_my_day, sales_team_overview, sales_lead_send_alerts
-- The replaced ones answer everything they answered before, so a page that is still open keeps working.
-- ROLLBACK: run the four replaced functions again from 20270815000000, 20270527000000 (two) and 20270602000000, then drop the five new ones.

-- Brought over from ClickUp and nobody has written anything on it since. Pushing its date or its stage does not count as work.
-- A client who enquires again makes it a live lead.
create function public.sales_lead_is_old(l public.sales_leads)
returns boolean
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  return l.stage not in ('converted', 'dead')
    and l.imported_at is not null
    and coalesce(l.last_activity_at, l.imported_at) <= l.imported_at
    and not coalesce(l.enquired_again_at > l.imported_at, false);
end;
$$;

-- Why this lead needs somebody NOW, or null. The first reason that fits wins; src/lib/salesLeads/board.ts (URGENT) has the same
-- six keys in the same order.
-- plpgsql, not sql: it runs once per lead on every one of these pages, and plpgsql keeps its plan (a third of the time).
create function public.sales_lead_urgent(l public.sales_leads)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_last timestamptz := coalesce(l.last_activity_at, '-infinity');
  v_late boolean;
begin
  if l.assigned_to is null or l.is_history or l.stage in ('converted', 'dead') or public.sales_lead_is_old(l) then return null; end if;
  if l.enquired_again_at > v_last then return 'again'; end if;
  -- Four hours with this person, or a day since it came in: handing a lead on must not hide that nobody has called.
  if l.first_attempt_at is null and l.imported_at is null and l.stage <> 'follow_up_later'
    and (l.assigned_at < now() - interval '4 hours' or l.created_at < now() - interval '1 day') then return 'new'; end if;
  -- An opening by somebody signed in is our own person looking at the link, not the client.
  if exists (
    select 1 from public.quotations q join public.quotation_events e on e.quotation_id = q.id
    where q.lead_id = l.id and q.status in ('sent', 'negotiating')
      and e.kind = 'opened' and e.actor_id is null and e.at > v_last
  ) then return 'opened'; end if;
  if l.stage = 'negotiation' and coalesce(greatest(l.last_activity_at, l.stage_changed_at), l.assigned_at) < now() - interval '3 days' then
    return 'negotiation';
  end if;
  v_late := coalesce(l.next_due_on < (now() at time zone 'Asia/Kolkata')::date, false);
  if v_late and l.temperature = 'hot' then return 'hot'; end if;
  if v_late and l.no_answer_streak >= 3 then return 'no_answer'; end if;
  return null;
end;
$$;

-- How many leads need this person now, and what they are in words ("4 hot and late, 2 new and not tried").
create function public.sales_urgent_summary(p_holder uuid)
returns table (n integer, words text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(x.c), 0)::integer, string_agg(x.c || ' ' || x.label, ', ' order by x.pos)
  from (
    select count(*)::integer as c, k.pos, k.label
    from (select public.sales_lead_urgent(l) as why from public.sales_leads l where l.assigned_to = p_holder and l.stage not in ('converted', 'dead')) u
    join (values ('again', 1, 'enquired again'), ('new', 2, 'new and not tried'), ('opened', 3, 'opened the quotation'),
      ('negotiation', 4, 'silent in Negotiation'), ('hot', 5, 'hot and late'), ('no_answer', 6, 'not answering')) k (why, pos, label) on k.why = u.why
    group by k.pos, k.label
  ) x;
$$;

create or replace function public.sales_lead_row(l public.sales_leads)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', l.id,
    'lead_no', l.lead_no,
    'received_on', l.received_on,
    'phone', l.phone_e164,
    'source', l.source,
    'name', l.name,
    'email', l.email,
    'location', l.location,
    'requirement', l.requirement,
    'assigned_to', l.assigned_to,
    'holder_name', (select u.full_name from public.users u where u.id = l.assigned_to),
    'assigned_at', l.assigned_at,
    'updated_at', l.updated_at,
    'stage', l.stage,
    'temperature', l.temperature,
    'segment', l.segment,
    'client_type', l.client_type,
    'contact_role', l.contact_role,
    'market', l.market,
    'quantity', l.quantity,
    'timeline', l.timeline,
    'expected_value_paise', l.expected_value_paise,
    'next_step', l.next_step,
    'next_due_on', l.next_due_on,
    'first_attempt_at', l.first_attempt_at,
    'first_contact_at', l.first_contact_at,
    'last_activity_at', l.last_activity_at,
    'last_kind', l.last_kind,
    'no_answer_streak', l.no_answer_streak,
    'enquired_again_at', l.enquired_again_at,
    'dead_reason', l.dead_reason,
    'dead_note', l.dead_note,
    'closed_at', l.closed_at,
    'is_history', l.is_history,
    'stuck', public.sales_lead_stuck(l),
    'premium', public.sales_lead_premium(l),
    'wa_tag', l.wa_tag,
    'wa_reason', l.wa_reason,
    'urgent', public.sales_lead_urgent(l),
    'old', public.sales_lead_is_old(l)
  );
$$;

create or replace function public.sales_my_day()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return jsonb_build_object(
    'rows', (
      select coalesce(jsonb_agg(public.sales_lead_row(l)), '[]'::jsonb)
      from public.sales_leads l
      where l.assigned_to = v_uid and l.stage not in ('converted', 'dead')
        -- A lead nobody has tried comes at once, unless it came from ClickUp: the import gave it a day, and it waits for it.
        and (l.next_due_on <= v_today or (l.stage <> 'follow_up_later' and l.first_attempt_at is null and l.imported_at is null)
          -- Silent in Negotiation, or the client opened the quotation: it needs somebody whatever day it was given.
          or public.sales_lead_urgent(l) is not null)
    ),
    'done_today', (
      select count(distinct a.lead_id)
      from public.sales_lead_activities a
      where a.actor = v_uid and a.undone_at is null and (a.at at time zone 'Asia/Kolkata')::date = v_today
    ),
    'coming_up', (
      select count(*)
      from public.sales_leads l
      where l.assigned_to = v_uid and l.stage not in ('converted', 'dead')
        and l.next_due_on > v_today and l.next_due_on <= v_today + 7
        and (l.stage = 'follow_up_later' or l.first_attempt_at is not null or l.imported_at is not null)
        and public.sales_lead_urgent(l) is null
    )
  );
end;
$$;

create or replace function public.sales_team_overview(p_from date, p_market text default null, p_holder uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_now timestamp := now() at time zone 'Asia/Kolkata';
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_result jsonb;
begin
  if not public.sales_lead_sees_all(v_uid) then raise exception 'SALES_FORBIDDEN' using errcode = '42501'; end if;

  with scope as (
    select l.*, public.sales_lead_stuck(l) as is_stuck, public.sales_lead_urgent(l) as urgent,
      public.sales_lead_is_old(l) as is_old, l.stage not in ('converted', 'dead') as is_open
    from public.sales_leads l
    where l.assigned_to is not null
      and (coalesce(p_market, '') = '' or l.market = p_market)
      and (p_holder is null or l.assigned_to = p_holder)
  ),
  received as (
    select * from scope where received_on >= p_from
  ),
  -- A first call counts once the day it was due has ended, or as soon as it has been made.
  first_calls as (
    select assigned_to,
      (first_attempt_at at time zone 'Asia/Kolkata')::date <= (assigned_at at time zone 'Asia/Kolkata')::date as same_day
    from scope
    where imported_at is null and (assigned_at at time zone 'Asia/Kolkata')::date >= p_from
      and (first_attempt_at is not null or (assigned_at at time zone 'Asia/Kolkata')::date < v_today)
  ),
  -- Done follow-ups, and the ones that are late right now: a follow-up nobody does must not flatter the number.
  followups as (
    select l.assigned_to, (a.at at time zone 'Asia/Kolkata')::date <= (a.prior ->> 'next_due_on')::date as on_time
    from public.sales_lead_activities a
    join scope l on l.id = a.lead_id
    where a.kind <> 'imported' and a.undone_at is null and a.prior ->> 'next_due_on' is not null
      and (a.at at time zone 'Asia/Kolkata')::date >= p_from
    union all
    select assigned_to, false from scope where is_open and stage <> 'follow_up_later' and next_due_on < v_today
  ),
  -- How many updates each person made: one per lead per day, so ten notes on one lead in an hour count once.
  updates as (
    select a.actor, count(distinct (a.lead_id, (a.at at time zone 'Asia/Kolkata')::date))::integer as n
    from public.sales_lead_activities a
    where a.at > now() - interval '14 days' and a.undone_at is null and a.kind <> 'imported'
    group by a.actor
  ),
  -- Punches reach BOE One through the day. Before 11:00, or on a day nobody at all has punched, a missing punch proves
  -- nothing, so nobody is called absent.
  away as (
    select h.assigned_to, u.full_name, count(*) filter (where h.next_due_on <= v_today)::integer as due
    from scope h
    join public.users u on u.id = h.assigned_to
    where h.is_open and u.is_active and u.payroll_active
      and v_now::time >= time '11:00'
      and exists (select 1 from public.attendance_records r where r.attendance_date = v_today and r.check_in_at is not null)
      and not exists (select 1 from public.attendance_records r where r.user_id = h.assigned_to and r.attendance_date = v_today and r.check_in_at is not null)
    group by h.assigned_to, u.full_name
  )
  select jsonb_build_object(
    'tiles', jsonb_build_object(
      'leads', (select count(*) from received),
      'converted', (select count(*) from received where stage = 'converted'),
      'first_call_on_time', (select count(*) from first_calls where same_day),
      'first_call_total', (select count(*) from first_calls),
      'followups_on_time', (select count(*) from followups where on_time),
      'followups_total', (select count(*) from followups)
    ),
    'funnel', (
      select jsonb_agg(jsonb_build_object('rank', g, 'n', (select count(*) from received r where r.furthest_rank >= g)) order by g)
      from generate_series(1, 5) g
    ),
    'reasons', (
      select coalesce(jsonb_agg(jsonb_build_object('reason', x.dead_reason, 'n', x.n) order by x.n desc), '[]'::jsonb)
      from (select dead_reason, count(*)::integer as n from received where stage = 'dead' group by dead_reason) x
    ),
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', h.id, 'name', u.full_name, 'active', u.is_active,
        'updates', coalesce((select x.n from updates x where x.actor = h.id), 0),
        'old', (select count(*) from scope s where s.assigned_to = h.id and s.is_old),
        'leads', (select count(*) from received r where r.assigned_to = h.id),
        'open', (select count(*) from scope s where s.assigned_to = h.id and s.is_open),
        'first_call_on_time', (select count(*) from first_calls f where f.assigned_to = h.id and f.same_day),
        'first_call_total', (select count(*) from first_calls f where f.assigned_to = h.id),
        'followups_on_time', (select count(*) from followups f where f.assigned_to = h.id and f.on_time),
        'followups_total', (select count(*) from followups f where f.assigned_to = h.id),
        'stuck', (select count(*) from scope s where s.assigned_to = h.id and s.is_open and s.is_stuck),
        'converted', (select count(*) from received r where r.assigned_to = h.id and r.stage = 'converted')
      ) order by u.full_name), '[]'::jsonb)
      from (select distinct assigned_to as id from scope) h
      join public.users u on u.id = h.id
    ),
    'at_risk_total', (select count(*) from scope where urgent is not null),
    'at_risk', (
      -- Every one of them, so the count beside a name always opens as many leads. The 300 is only a ceiling.
      select coalesce(jsonb_agg(public.sales_lead_row((select x from public.sales_leads x where x.id = t.id)) || jsonb_build_object('problem', t.urgent)
        order by t.pos), '[]'::jsonb)
      from (
        select s.id, s.urgent, row_number() over (
          order by case s.temperature when 'hot' then 0 when 'warm' then 1 else 2 end, s.expected_value_paise desc nulls last, s.next_due_on, s.lead_no
        ) as pos
        from scope s where s.urgent is not null
      ) t where t.pos <= 300
    ),
    'absent', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.assigned_to, 'name', a.full_name, 'due', a.due) order by a.full_name), '[]'::jsonb)
      from away a where a.due > 0
    )
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.sales_lead_send_alerts(p_slot text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v_sent integer := 0;
  v_n integer;
  v_missed integer;
  x record;
begin
  if p_slot not in ('morning', 'evening') then raise exception 'SALES_INVALID: Unknown slot.'; end if;
  if extract(dow from v_today) = 0 then return 0; end if;

  -- Leads that came in after hours, or that nobody could take, are given before the day's alerts count them.
  if p_slot = 'morning' and public.sales_auto_allot_open(true) then
    perform public.sales_lead_allot_waiting();
  end if;

  if p_slot = 'morning' then
    for x in
      -- The few that need somebody now come first in words too; the rest are only counted. Old leads are in neither.
      select h.id, h.n, h.late, s.n as urgent, s.words
      from (
        select l.assigned_to as id,
          count(*) filter (where l.next_due_on <= v_today and public.sales_lead_urgent(l) is null)::integer as n,
          count(*) filter (where l.next_due_on < v_today and public.sales_lead_urgent(l) is null)::integer as late
        from public.sales_leads l
        where l.assigned_to is not null and l.stage not in ('converted', 'dead') and not public.sales_lead_is_old(l)
        group by l.assigned_to
      ) h
      cross join lateral public.sales_urgent_summary(h.id) s
      where (h.n > 0 or s.n > 0)
        and not exists (
          select 1 from public.notifications n
          where n.user_id = h.id and n.type::text = 'sales_followups_due' and n.created_at >= v_from
        )
    loop
      if x.urgent > 0 then
        perform public.sales_lead_notify(x.id, null, 'sales_followups_due',
          x.urgent || case when x.urgent = 1 then ' lead needs you now' else ' leads need you now' end,
          x.words || '.' || case when x.n = 0 then '' when x.n = 1 then ' 1 other follow-up can wait until this is done.'
            else ' ' || x.n || ' other follow-ups can wait until these are done.' end);
      else
        perform public.sales_lead_notify(x.id, null, 'sales_followups_due',
          x.n || case when x.n = 1 then ' follow-up today' else ' follow-ups today' end,
          case when x.late > 0 then x.late || ' overdue. Open My day.' else 'Open My day.' end);
      end if;
      v_sent := v_sent + 1;
    end loop;

    select count(*) into v_missed from public.sales_leads l
    where l.assigned_to is not null and l.stage not in ('converted', 'dead') and l.imported_at is null
      and l.first_attempt_at is null and (l.assigned_at at time zone 'Asia/Kolkata')::date < v_today;
    if v_missed > 0 then
      for x in
        select u.id from public.users u
        where u.is_active
          and (u.role = 'admin' or public.resolve_permission(u.id, 'sales', 'view_all') or public.resolve_permission(u.id, 'sales', 'assign'))
          and not exists (
            select 1 from public.notifications n
            where n.user_id = u.id and n.type::text = 'sales_first_call_missed' and n.created_at >= v_from
          )
      loop
        perform public.sales_lead_notify(x.id, null, 'sales_first_call_missed',
          v_missed || case when v_missed = 1 then ' lead has not had its first call' else ' leads have not had their first call' end,
          'Open the Team page to see who holds them.');
        v_sent := v_sent + 1;
      end loop;
    end if;
  else
    for x in
      select l.assigned_to as id, count(*)::integer as n
      from public.sales_leads l
      where l.assigned_to is not null and l.stage not in ('converted', 'dead') and l.first_attempt_at is null
        and (l.imported_at is null or l.next_due_on <= v_today)
        and not exists (
          select 1 from public.notifications n
          where n.user_id = l.assigned_to and n.type::text = 'sales_first_call_missed' and n.created_at >= v_from + interval '12 hours'
        )
      group by l.assigned_to
    loop
      v_n := x.n;
      perform public.sales_lead_notify(x.id, null, 'sales_first_call_missed',
        v_n || case when v_n = 1 then ' new lead not called yet' else ' new leads not called yet' end,
        'Call today. Open My day.');
      v_sent := v_sent + 1;
    end loop;
  end if;
  return v_sent;
end;
$$;

-- "Give to someone else": the leads the manager was looking at go to another person together. Only what is still with that
-- person and still needs somebody moves. p_undo puts them back: no second look at the rule, and nobody is told.
create function public.sales_urgent_give(p_ids uuid[], p_from uuid, p_to uuid, p_undo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require('assign');
  v_ids uuid[];
  v_n integer;
begin
  -- Undo may return leads to somebody who can no longer be given new ones: that is where they were.
  if p_to is null or p_from is null or p_to = p_from or not (p_undo or public.sales_lead_can_hold(p_to)) then
    raise exception 'SALES_INVALID: Choose somebody with a Sales job.';
  end if;
  if p_undo and exists (
    select 1 from unnest(p_ids) i
    where not exists (
      select 1 from public.sales_lead_events e
      where e.lead_id = i and e.kind = 'reassigned' and e.from_user = p_to and e.to_user = p_from and e.actor = v_uid and e.at > now() - interval '10 minutes'
    )
  ) then
    raise exception 'SALES_INVALID: It is too late to undo this. Use Change holder instead.';
  end if;
  with moved as (
    update public.sales_leads l
    set assigned_to = p_to, assigned_at = now(), assigned_by = v_uid, updated_at = now()
    where l.id = any (p_ids) and l.assigned_to = p_from and l.stage not in ('converted', 'dead')
      and (p_undo or public.sales_lead_urgent(l) is not null)
    returning l.id
  ), logged as (
    insert into public.sales_lead_events (lead_id, kind, from_user, to_user, actor)
    select id, 'reassigned', p_from, p_to, v_uid from moved
    returning lead_id
  )
  select coalesce(array_agg(lead_id), '{}') into v_ids from logged;
  v_n := cardinality(v_ids);
  if v_n > 0 and p_to <> v_uid and not p_undo then
    perform public.sales_lead_notify(p_to, null, 'sales_lead_allotted', 'Leads moved to you',
      v_n || case when v_n = 1 then ' lead needs' else ' leads need' end || ' you now. Open My day.');
  end if;
  return jsonb_build_object('status', 'saved', 'moved', v_n, 'ids', to_jsonb(v_ids));
end;
$$;

-- "Remind" beside a name: one alert about all of that person's urgent leads, once a day.
create function public.sales_urgent_remind(p_holder uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_from timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  s record;
begin
  if not public.sales_lead_sees_all(v_uid) then raise exception 'SALES_FORBIDDEN' using errcode = '42501'; end if;
  if not exists (select 1 from public.users u where u.id = p_holder and u.is_active) then
    raise exception 'SALES_INVALID: This account is inactive, so a reminder would reach nobody.';
  end if;
  select * into s from public.sales_urgent_summary(p_holder);
  if s.n = 0 then return jsonb_build_object('status', 'nothing'); end if;
  if exists (
    select 1 from public.notifications n
    where n.user_id = p_holder and n.entity_id is null and n.type::text = 'sales_lead_reminder' and n.created_at >= v_from
  ) then
    return jsonb_build_object('status', 'already');
  end if;
  perform public.sales_lead_notify(p_holder, null, 'sales_lead_reminder',
    s.n || case when s.n = 1 then ' lead needs you now' else ' leads need you now' end, s.words || '. Open My day.');
  return jsonb_build_object('status', 'sent');
end;
$$;

revoke all on function public.sales_lead_is_old(public.sales_leads), public.sales_lead_urgent(public.sales_leads),
  public.sales_urgent_summary(uuid) from public, anon, authenticated;
revoke all on function public.sales_urgent_give(uuid[], uuid, uuid, boolean), public.sales_urgent_remind(uuid) from public, anon;
grant execute on function public.sales_urgent_give(uuid[], uuid, uuid, boolean), public.sales_urgent_remind(uuid) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.sales_urgent_give(uuid[], uuid, uuid, boolean)', 'execute')
    or has_function_privilege('anon', 'public.sales_urgent_remind(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.sales_urgent_summary(uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.sales_lead_send_alerts(text)', 'execute')
    or has_function_privilege('anon', 'public.sales_team_overview(date, text, uuid)', 'execute') then
    raise exception 'NEEDS_YOU_NOW: a function is open to the wrong role';
  end if;
end $$;

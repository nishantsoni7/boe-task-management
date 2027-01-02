-- 20271110000000_sales_board_size_filter.sql
--
-- Sales, Lead Board: a Size filter (owner, 2027-01-02: "Add a big and medium filter to the Lead Board").
--
-- public.sales_lead_size(lead) answers 'big', 'medium' or null: 200 or more seats or pieces, or 25 or more rooms, is big; 50 to 199, or
-- 10 to 24 rooms, is medium. These are the 4 and 3 point sizes of scoreLead in src/lib/salesLeads/score.ts, and a quantity a person
-- wrote wins over what AI read, as readOf does there. CHANGE THE TWO TOGETHER. A lead AI has not read, and one who is not a buyer, has
-- no size.
--
-- sales_board_page and sales_board_summary are re-issued from 20270710000000 and 20270716000000 with one more parameter at the end,
-- p_size (null, 'big', 'medium' or 'big_medium'), and nothing else changed. A call without it answers exactly as before, so the app
-- that is live keeps working between this migration and the deploy. They are dropped first: two versions of one name would make the
-- call without p_size ambiguous.
--
-- WRITE: none. No table, column or row changes.
--
-- ROLLBACK (after reverting the app): drop function public.sales_board_page(text, integer, integer, text, text, text, text, text, text, text);
--   drop function public.sales_board_summary(text, text, text, text, text, text, text); drop function public.sales_lead_size(public.sales_leads);
--   then run the two functions and their grants again from 20270710000000 (grants: 20270601000000) and 20270716000000.

begin;

create function public.sales_lead_size(p_lead public.sales_leads)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when s.n >= 200 or s.rooms >= 25 then 'big'
    when s.n >= 50 or s.rooms >= 10 then 'medium'
  end
  from (
    select
      case when q.m is null then coalesce(nullif((r.read ->> 'seats')::numeric, 0), (r.read ->> 'pieces')::numeric, 0)
           when q.m[2] ~* '^(room|key|suite)' then 0
           else replace(q.m[1], ',', '')::numeric end as n,
      case when q.m is null then coalesce((r.read ->> 'rooms')::numeric, 0)
           when q.m[2] ~* '^(room|key|suite)' then replace(q.m[1], ',', '')::numeric
           else 0 end as rooms
    from public.sales_lead_reads r
    cross join lateral (
      select regexp_match(p_lead.quantity, '^\D*(\d[\d,]*)\s*\+?\s*(?:(?:-|to)\s*\d[\d,]*\s*)?([a-z]*)[\s.]*$', 'i') as m
    ) q
    where r.lead_id = p_lead.id and r.read is not null and r.read ->> 'buyer' is distinct from 'no'
  ) s;
$$;

revoke all on function public.sales_lead_size(public.sales_leads) from public, anon, authenticated;

drop function public.sales_board_page(text, integer, integer, text, text, text, text, text, text);
drop function public.sales_board_summary(text, text, text, text, text, text);

create function public.sales_board_page(
  p_stage text,
  p_offset integer default 0,
  p_limit integer default 40,
  p_holder text default 'all',
  p_market text default null,
  p_segment text default null,
  p_temperature text default null,
  p_source text default null,
  p_q text default null,
  p_size text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_all boolean := public.sales_lead_sees_all(v_uid);
  v_juniors uuid[];
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_q text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(btrim(coalesce(p_q, '')), '[^0-9]', '', 'g');
  v_like text := '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_holder uuid := case when p_holder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_holder::uuid end;
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_sizes text[] := case when coalesce(p_size, '') = 'big_medium' then array['big', 'medium'] else array[p_size] end;
  v_result jsonb;
begin
  if p_stage is null or p_stage not in ('new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead') then
    raise exception 'SALES_INVALID: Choose a stage of the board.';
  end if;

  select coalesce(array_agg(a.subject_id), '{}') into v_juniors from public.sales_lead_access a where a.viewer_id = v_uid;

  with ranked as (
    select l.id, l.stage, l.next_due_on, row_number() over (
      order by
        case when l.stage in ('converted', 'dead') then 0 else 1 end,
        l.closed_at desc nulls last,
        case when l.stage = 'follow_up_later' then 3 when l.next_due_on < v_today then 0 when l.next_due_on = v_today then 1 else 2 end,
        case l.temperature when 'hot' then 0 when 'warm' then 1 else 2 end,
        l.expected_value_paise desc nulls last,
        l.next_due_on, l.lead_no
    ) as rn
    from public.sales_leads l
    where l.stage = p_stage
      and l.assigned_to is not null and (v_all or l.assigned_to = v_uid or l.assigned_to = any (v_juniors))
      and (v_holder is null or l.assigned_to = v_holder)
      and (coalesce(p_market, '') = '' or l.market = p_market)
      and (coalesce(p_segment, '') = '' or l.segment = p_segment)
      and (coalesce(p_temperature, '') = '' or l.temperature = p_temperature)
      and (coalesce(p_source, '') = '' or l.source = p_source)
      and (coalesce(p_size, '') = '' or public.sales_lead_size(l) = any (v_sizes))
      and (v_q = ''
        or (length(v_digits) >= 3 and l.phone_e164 like '%' || v_digits || '%')
        or l.name ilike v_like or l.location ilike v_like or l.requirement ilike v_like)
      and (l.stage not in ('converted', 'dead') or l.closed_at >= now() - interval '30 days')
  )
  select jsonb_build_object(
    'n', (select count(*) from ranked),
    'overdue', (select count(*) from ranked r where r.stage not in ('follow_up_later', 'converted', 'dead') and r.next_due_on < v_today),
    'due_today', (select count(*) from ranked r where r.stage not in ('follow_up_later', 'converted', 'dead') and r.next_due_on = v_today),
    'rows', (
      select coalesce(jsonb_agg(public.sales_lead_row(x) order by r.rn), '[]'::jsonb)
      from ranked r
      join public.sales_leads x on x.id = r.id
      where r.rn > v_offset and r.rn <= v_offset + v_limit
    )
  ) into v_result;

  return v_result;
end;
$$;

create function public.sales_board_summary(
  p_holder text default 'all',
  p_market text default null,
  p_segment text default null,
  p_temperature text default null,
  p_source text default null,
  p_q text default null,
  p_size text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.sales_leads_require(null);
  v_all boolean := public.sales_lead_sees_all(v_uid);
  v_juniors uuid[];
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_q text := btrim(coalesce(p_q, ''));
  v_digits text := regexp_replace(btrim(coalesce(p_q, '')), '[^0-9]', '', 'g');
  v_like text := '%' || replace(replace(replace(btrim(coalesce(p_q, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_holder uuid := case when p_holder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_holder::uuid end;
  v_sizes text[] := case when coalesce(p_size, '') = 'big_medium' then array['big', 'medium'] else array[p_size] end;
  v_result jsonb;
begin
  select coalesce(array_agg(a.subject_id), '{}') into v_juniors from public.sales_lead_access a where a.viewer_id = v_uid;

  with f as (
    select l.stage, l.next_due_on, l.expected_value_paise, l.closed_at,
           -- A case, so the check is made for an open lead only.
           case when l.stage in ('converted', 'dead') then false else public.sales_lead_stuck(l) end as is_stuck
    from public.sales_leads l
    where l.assigned_to is not null and (v_all or l.assigned_to = v_uid or l.assigned_to = any (v_juniors))
      and (v_holder is null or l.assigned_to = v_holder)
      and (coalesce(p_market, '') = '' or l.market = p_market)
      and (coalesce(p_segment, '') = '' or l.segment = p_segment)
      and (coalesce(p_temperature, '') = '' or l.temperature = p_temperature)
      and (coalesce(p_source, '') = '' or l.source = p_source)
      and (coalesce(p_size, '') = '' or public.sales_lead_size(l) = any (v_sizes))
      and (v_q = ''
        or (length(v_digits) >= 3 and l.phone_e164 like '%' || v_digits || '%')
        or l.name ilike v_like or l.location ilike v_like or l.requirement ilike v_like)
  )
  select jsonb_build_object(
    'stats', (
      select jsonb_build_object(
        'open', count(*),
        'value_paise', coalesce(sum(f.expected_value_paise), 0),
        'overdue', count(*) filter (where f.stage <> 'follow_up_later' and f.next_due_on < v_today),
        'due_today', count(*) filter (where f.stage <> 'follow_up_later' and f.next_due_on = v_today),
        'stuck', count(*) filter (where f.is_stuck)
      ) from f where f.stage not in ('converted', 'dead')
    ),
    'stages', (
      select coalesce(jsonb_object_agg(g.stage, jsonb_build_object('n', g.n, 'value_paise', g.v)), '{}'::jsonb)
      from (
        select f.stage, count(*) as n, coalesce(sum(f.expected_value_paise), 0) as v
        from f
        where f.stage not in ('converted', 'dead') or f.closed_at >= now() - interval '30 days'
        group by f.stage
      ) g
    ),
    -- Who holds leads: everyone this person may see, whatever the filters (as in sales_board).
    'holders', (
      select coalesce(jsonb_agg(jsonb_build_object('id', h.assigned_to, 'name', u.full_name, 'n', h.n) order by u.full_name), '[]'::jsonb)
      from (
        select m.assigned_to, count(*)::integer as n
        from public.sales_leads m
        where m.assigned_to is not null and (v_all or m.assigned_to = v_uid or m.assigned_to = any (v_juniors))
          and m.stage not in ('converted', 'dead')
        group by m.assigned_to
      ) h
      join public.users u on u.id = h.assigned_to
    ),
    -- Only somebody who can do something about the queue is told its size.
    'waiting_allotment', case when v_all then (
      select count(*) from public.sales_leads l where l.assigned_to is null and l.stage not in ('converted', 'dead') and not l.is_history
    ) end
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.sales_board_page(text, integer, integer, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.sales_board_page(text, integer, integer, text, text, text, text, text, text, text) to authenticated;
revoke all on function public.sales_board_summary(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.sales_board_summary(text, text, text, text, text, text, text) to authenticated;

do $$
declare v_fn text;
begin
  foreach v_fn in array array['public.sales_board_page(text, integer, integer, text, text, text, text, text, text, text)', 'public.sales_board_summary(text, text, text, text, text, text, text)'] loop
    if has_function_privilege('anon', v_fn, 'EXECUTE') then raise exception 'SALES_BOARD_SIZE: % is open to anon', v_fn; end if;
    if not has_function_privilege('authenticated', v_fn, 'EXECUTE') then raise exception 'SALES_BOARD_SIZE: % lost its grant', v_fn; end if;
  end loop;
  if has_function_privilege('authenticated', 'public.sales_lead_size(public.sales_leads)', 'EXECUTE') then
    raise exception 'SALES_BOARD_SIZE: sales_lead_size is internal';
  end if;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('sales_board_page', 'sales_board_summary')) <> 2 then
    raise exception 'SALES_BOARD_SIZE: an old version of a board function is still there';
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

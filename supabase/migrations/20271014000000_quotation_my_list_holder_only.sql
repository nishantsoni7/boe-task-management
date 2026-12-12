-- 20271014000000_quotation_my_list_holder_only.sql
--
-- Quotations: "My quotations" is the sales person's own list (owner, 12 Dec 2026: "if i have created a lead and added it to a sales
-- person, it should not show in my lead. It will break the logic of pipeline from each of them").
--
-- Two functions re-created from their latest definitions with one change each: a quotation counts as yours when you are its sales
-- person (owner_id), no longer also when you only made it (created_by).
--   quotation_list   (20271007000000 text)  the 'mine' rows
--   quotation_cards  (20270822000000 text)  me.open_count and me.open_value, so the tile still counts what the list counts
-- Not changed: who may SEE or EDIT a quotation (quotation_sees, quotation_may_edit). The maker can still open it from All or a link.
--
-- WRITE: functions only (same signatures and grants). No table, column, row, policy or table grant changes, so no backup is needed.
-- ROLLBACK: run the quotation_list definition from 20271007000000 and the quotation_cards definition from 20270822000000 again.

begin;

create or replace function public.quotation_list(p_scope text default 'mine')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record; v jsonb;
begin
  select * into a from public.quotation_actor();
  if p_scope not in ('mine', 'all') then raise exception 'QUOTATION_INVALID: scope' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(r order by r.updated_at desc), '[]'::jsonb) into v from (
    select q.id, q.quote_no, q.quote_name, q.status, q.client_name, q.project_name, q.owner_id,
           (select u.full_name from public.users u where u.id = q.owner_id) as owner_name,
           q.created_at, q.updated_at, q.sent_at, q.valid_days, (q.share_token is not null) as shared,
           (select count(*) from public.quotation_lines l where l.quotation_id = q.id) as line_count,
           (select l.image_path from public.quotation_lines l where l.quotation_id = q.id and l.image_path is not null
              order by l.position limit 1) as first_image,
           public.quotation_value_before_gst(q.id) as value_before_gst,
           (select max(e.at) from public.quotation_events e where e.quotation_id = q.id and e.kind = 'opened') as last_opened_at,
           public.quotation_delete_blocker(q, a.p_uid, a.p_admin, a.p_create, a.p_edit) is null as may_delete,
           public.quotation_may_edit(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_create, a.p_edit, a.p_view_all) as may_edit
    from public.quotations q
    where (p_scope = 'all' and (a.p_admin or a.p_view_all))
       or q.owner_id = a.p_uid
    order by q.updated_at desc
    limit 500
  ) r;
  return v;
end $$;
revoke all on function public.quotation_list(text) from public, anon;
grant execute on function public.quotation_list(text) to authenticated;

create or replace function public.quotation_cards(p_from date, p_to date, p_person uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  a record; v_uid uuid; v_me jsonb; v_desk jsonb; v_team jsonb;
begin
  select * into a from public.quotation_actor();
  v_uid := coalesce(p_person, a.p_uid);
  if v_uid <> a.p_uid and not (a.p_admin or a.p_view_all) then
    raise exception 'QUOTATIONS_FORBIDDEN: you may only see your own cards' using errcode = '42501';
  end if;

  with mine as (
    select q.id, q.status, (q.created_at at time zone 'Asia/Kolkata')::date as made_on,
           case when (q.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to then public.quotation_value_before_gst(q.id) end as v
    from public.quotations q where q.owner_id = v_uid)
  select jsonb_build_object(
    'person', v_uid, 'name', (select u.full_name from public.users u where u.id = v_uid),
    'open_count', (select count(*) from public.quotations o where o.owner_id = v_uid and o.status in ('draft', 'sent', 'negotiating')),
    'open_value', coalesce((select sum(public.quotation_value_before_gst(o.id)) from public.quotations o
                            where o.owner_id = v_uid and o.status in ('draft', 'sent', 'negotiating')), 0),
    'waiting_senior', (select count(*) from public.quotation_requests r where r.requested_by = v_uid and r.status = 'pending'),
    'made', count(*) filter (where made_on between p_from and p_to),
    'sent', count(*) filter (where made_on between p_from and p_to and status in ('sent', 'negotiating', 'confirmed', 'lost')),
    'confirmed', count(*) filter (where made_on between p_from and p_to and status = 'confirmed'),
    'value_made', coalesce(sum(v), 0),
    'value_confirmed', coalesce(sum(v) filter (where status = 'confirmed'), 0))
  into v_me from mine;

  if public.quotation_is_desk(v_uid) then
    select jsonb_build_object(
      'waiting', count(*) filter (where r.status = 'pending'),
      'oldest_at', min(r.created_at) filter (where r.status = 'pending'),
      'answered', count(*) filter (where r.status = 'answered' and (r.answered_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
      'avg_hours', round((avg(extract(epoch from (r.answered_at - r.created_at)) / 3600.0)
                          filter (where r.status = 'answered' and (r.answered_at at time zone 'Asia/Kolkata')::date between p_from and p_to))::numeric, 1))
    into v_desk from public.quotation_requests r where r.to_user = v_uid;
  end if;

  if a.p_admin or a.p_view_all then
    with team as (
      select q.owner_id, q.status, public.quotation_value_before_gst(q.id) as v
      from public.quotations q where (q.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to),
    per as (
      select t.owner_id as id, (select u.full_name from public.users u where u.id = t.owner_id) as name,
             count(*) as made, count(*) filter (where t.status in ('sent', 'negotiating', 'confirmed', 'lost')) as sent,
             count(*) filter (where t.status = 'confirmed') as confirmed, coalesce(sum(t.v), 0) as value,
             coalesce(sum(t.v) filter (where t.status = 'confirmed'), 0) as value_confirmed
      from team t group by t.owner_id)
    select jsonb_build_object(
      'made', coalesce(sum(made), 0), 'sent', coalesce(sum(sent), 0), 'confirmed', coalesce(sum(confirmed), 0),
      'value_made', coalesce(sum(value), 0), 'value_confirmed', coalesce(sum(value_confirmed), 0),
      'top', (select jsonb_build_object('id', p2.id, 'name', p2.name, 'made', p2.made) from per p2 order by p2.made desc, p2.value desc limit 1),
      'people', coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'made', made, 'sent', sent, 'confirmed', confirmed,
                                                      'value_made', value, 'value_confirmed', value_confirmed) order by made desc, value desc), '[]'::jsonb))
    into v_team from per;
  end if;

  return jsonb_build_object('me', v_me, 'desk', v_desk, 'team', v_team, 'from', p_from, 'to', p_to);
end $$;
revoke all on function public.quotation_cards(date, date, uuid) from public, anon;
grant execute on function public.quotation_cards(date, date, uuid) to authenticated;

do $$
declare v_list text := pg_get_functiondef('public.quotation_list(text)'::regprocedure);
        v_cards text := pg_get_functiondef('public.quotation_cards(date, date, uuid)'::regprocedure);
begin
  if has_function_privilege('anon', 'public.quotation_list(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_list(text)', 'execute')
     or has_function_privilege('anon', 'public.quotation_cards(date, date, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_cards(date, date, uuid)', 'execute') then
    raise exception 'QUOTATION_MY_LIST: function grants are wrong';
  end if;
  if position('q.created_by = a.p_uid' in v_list) > 0 or position('o.created_by = v_uid' in v_cards) > 0 then
    raise exception 'QUOTATION_MY_LIST: the maker is still counted';
  end if;
  if position('quote_name' in v_list) = 0 then
    raise exception 'QUOTATION_MY_LIST: the list does not carry the name';
  end if;
end $$;

commit;

-- 20271016000000_quotation_list_lead.sql
--
-- Quotations list, grouped by lead (owner, 12 Dec 2026, design B: each lead's name once, with its quotations beside it).
-- The list did not say which lead a quotation belongs to, and two leads may share a name.
--
-- quotation_list re-created from 20271014000000 with one change: each row also carries lead_id.
--
-- WRITE: one function (same signature and grants). No table, column, row, policy or table grant changes, so no backup is needed.
-- Either order with the code is safe: without lead_id the screen shows every quotation on its own.
-- ROLLBACK: run the quotation_list definition from 20271014000000 again.

begin;

create or replace function public.quotation_list(p_scope text default 'mine')
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record; v jsonb;
begin
  select * into a from public.quotation_actor();
  if p_scope not in ('mine', 'all') then raise exception 'QUOTATION_INVALID: scope' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(r order by r.updated_at desc), '[]'::jsonb) into v from (
    select q.id, q.lead_id, q.quote_no, q.quote_name, q.status, q.client_name, q.project_name, q.owner_id,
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

do $$
declare v_list text := pg_get_functiondef('public.quotation_list(text)'::regprocedure);
begin
  if has_function_privilege('anon', 'public.quotation_list(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.quotation_list(text)', 'execute') then
    raise exception 'QUOTATION_LIST_LEAD: function grants are wrong';
  end if;
  if position('q.lead_id' in v_list) = 0 or position('quote_name' in v_list) = 0 or position('q.created_by = a.p_uid' in v_list) > 0 then
    raise exception 'QUOTATION_LIST_LEAD: the list is not the expected one';
  end if;
end $$;

commit;

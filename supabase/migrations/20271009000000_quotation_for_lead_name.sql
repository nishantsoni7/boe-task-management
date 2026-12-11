-- The quotation's internal name on the lead (owner, 2026-12-11: "show the name on the lead page too", after 20271007000000 gave each
-- quotation a name seen only inside BOE).
--
-- quotation_for_lead (last defined in 20270812000000) adds quote_name to each quotation it lists, so the lead panel's Quotations line
-- and the "Client confirmed the order?" box can tell apart several quotations for one lead. Nothing else in it changes.
--
-- READ-ONLY: one function replaced; no table, column, policy, grant on a table or data changes. No backup is needed when a verified one
--   from the same day stands. The screens read quote_name only when present, so the code and this migration can go out in either order.
--
-- ROLLBACK: re-create quotation_for_lead from 20270812000000.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotations' and column_name = 'quote_name') then
    raise exception 'DEPENDENCY MISSING: quotations.quote_name (20271007000000) must exist';
  end if;
end $$;

create or replace function public.quotation_for_lead(p_lead uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare a record; l public.sales_leads;
begin
  begin
    select * into a from public.quotation_actor();
  exception when insufficient_privilege then
    return jsonb_build_object('open', false, 'may_create', false, 'quotations', '[]'::jsonb);
  end;
  select * into l from public.sales_leads where id = p_lead;
  if l.id is null or not public.sales_lead_visible(l.assigned_to, l.created_by) then
    return jsonb_build_object('open', true, 'may_create', false, 'quotations', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'open', true,
    'may_create', a.p_create,
    'quotations', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.updated_at desc)
      from (
        select q.id, q.quote_no, q.quote_name, q.status, q.updated_at,
               (select u.full_name from public.users u where u.id = q.owner_id) as owner_name,
               (select v.version_no from public.quotation_versions v where v.quotation_id = q.id order by v.version_no desc limit 1) as version_no,
               coalesce((select v.value_before_gst from public.quotation_versions v where v.quotation_id = q.id order by v.version_no desc limit 1),
                        public.quotation_value_before_gst(q.id)) as value
        from public.quotations q
        where q.lead_id = p_lead and public.quotation_sees(q.owner_id, q.created_by, a.p_uid, a.p_admin, a.p_view_all)
        order by q.updated_at desc
        limit 20
      ) x), '[]'::jsonb)
  );
end $$;

revoke all on function public.quotation_for_lead(uuid) from public, anon;
grant execute on function public.quotation_for_lead(uuid) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_for_lead(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.quotation_for_lead(uuid)', 'EXECUTE') then
    raise exception 'QUOTATION_FOR_LEAD: the function must be callable by signed-in people only';
  end if;
  if position('quote_name' in pg_get_functiondef('public.quotation_for_lead(uuid)'::regprocedure)) = 0 then
    raise exception 'QUOTATION_FOR_LEAD: the lead list does not carry the name';
  end if;
end $$;

commit;

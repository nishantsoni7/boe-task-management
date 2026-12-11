-- The quotation's internal name in the price-approval queue (owner, 2026-12-11: "show the name in the price review queue too", after
-- 20271007000000 gave each quotation a name seen only inside BOE, and 20271009000000 showed it on the lead).
--
-- quotation_price_queue (defined in 20270617000000, never restated since) adds quote_name to each row, so the pricing desk's
-- "Waiting for price approval" card can tell apart several quotations for one client. Nothing else in it changes.
--
-- READ-ONLY: one function replaced; no table, column, policy, grant on a table or data changes. No backup is needed when a verified one
--   from the same day stands. The card reads quote_name only when present, so the code and this migration can go out in either order.
--
-- ROLLBACK: re-create quotation_price_queue from 20270617000000.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quotations' and column_name = 'quote_name') then
    raise exception 'DEPENDENCY MISSING: quotations.quote_name (20271007000000) must exist';
  end if;
end $$;

create or replace function public.quotation_price_queue()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare a record;
begin
  select * into a from public.quotation_actor();
  if not (a.p_admin or (a.p_edit and a.p_view_all)) then raise exception 'QUOTATIONS_FORBIDDEN: only the pricing desk sees this list' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'quote_no', q.quote_no, 'quote_name', q.quote_name, 'client_name', q.client_name, 'project_name', q.project_name,
             'owner_name', (select u.full_name from public.users u where u.id = q.owner_id), 'value_before_gst', public.quotation_value_before_gst(q.id),
             'requested_at', st.at, 'reasons', st.reasons) order by st.at)
    from public.quotations q
    cross join lateral (select public.quotation_price_state(q.id) as s) x
    cross join lateral (select (x.s->>'at')::timestamptz as at, x.s->'reasons' as reasons) st
    where q.status in ('draft', 'sent', 'negotiating')
      and exists (select 1 from public.quotation_price_reviews pr where pr.quotation_id = q.id and pr.decision = 'requested')
      and x.s->>'state' = 'requested'), '[]'::jsonb);
end $$;
revoke all on function public.quotation_price_queue() from public, anon;
grant execute on function public.quotation_price_queue() to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.quotation_price_queue()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.quotation_price_queue()', 'EXECUTE') then
    raise exception 'QUOTATION_PRICE_QUEUE: the function must be callable by signed-in people only';
  end if;
  if position('quote_name' in pg_get_functiondef('public.quotation_price_queue()'::regprocedure)) = 0 then
    raise exception 'QUOTATION_PRICE_QUEUE: the queue does not carry the name';
  end if;
end $$;

commit;

-- Dispatch plan, piece 3 (owner, 16 Dec 2026): Fair share.
-- Each salesperson's share of the month's dispatch plan should follow their
-- share of sales in the two months before it. The page needs those sales.
--
-- A sale (owner, 16 Dec 2026): a Confirmed Order's value before GST, counted in
-- the month it was confirmed. The value is the Order's Product Value exactly as
-- the Orders dashboard counts revenue (20270328000000, CTE "rev"): the PI's
-- after-discount subtotal where the Order still carries the PI's gross, else
-- the Order's own figure; cancelled and test Orders left out. Each month stands
-- alone (owner): no shortfall is carried from one month to the next.
--
-- KIND: adds ONE read-only function. No table, no row, no grant on a table.
--
-- dispatch_plan_sales(p_month text) -- p_month is the plan month, "2026-12".
--   Planners only (orders.plan_dispatch, admins included); anyone else gets
--   DISPATCH_PLAN_FORBIDDEN. Answers
--   { "from": "2026-10-01", "to": "2026-11-30",
--     "people": [{ "name": "Mohit Sharma", "value": 9220000, "orders": 5 }, ...],   -- largest first
--     "unassigned": { "value": 0, "orders": 0 },   -- Orders with no salesperson
--     "noValue": 0 }                               -- Orders with no Product Value
--
-- ROLLBACK: drop function public.dispatch_plan_sales(text);
-- (the page shows "Sales could not be read" and nothing else breaks).

do $dep$
begin
  if to_regprocedure('public.dispatch_plan_for_you()') is null
     or to_regclass('public.orders') is null
     or to_regclass('public.order_submissions') is null
     or to_regclass('public.order_pi_versions') is null then
    raise exception 'DEPENDENCY MISSING: 20271027000000_dispatch_plan.sql and the Orders tables must be applied first';
  end if;
end $dep$;

create or replace function public.dispatch_plan_sales(p_month text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_to   date;
  v_from date;
  v_out  jsonb;
begin
  if auth.uid() is null
     or not coalesce(public.module_entry_open('orders'), false)
     or not public.actor_has_module_permission('orders', 'plan_dispatch') then
    raise exception 'DISPATCH_PLAN_FORBIDDEN: only a planner sees sales' using errcode = '42501';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'DISPATCH_PLAN_BAD_STATE: month must look like 2026-12' using errcode = '22023';
  end if;

  v_to   := (p_month || '-01')::date - 1;                       -- last day of the month before
  v_from := date_trunc('month', v_to - interval '1 month')::date; -- first day of the month before that

  with rev as (
    select o.assigned_to,
           case
             when o.total_product_value is null or o.total_product_value = 'NaN'::numeric then null
             when coalesce(pi.d, 0) <> 0 and pi.g is not null and o.total_product_value = pi.g and pi.st is not null
               then pi.st
             else o.total_product_value end as pv
      from public.orders o
      left join lateral (
        select s.gross_product_amount as g, s.discount_amount as d, s.subtotal_after_discount as st
          from public.order_submissions s
         where s.id = coalesce(
                 (select v.submission_id from public.order_pi_versions v
                   where v.order_id = o.id and v.status = 'approved'
                   order by v.version_number desc limit 1),
                 o.source_order_submission_id)) pi on true
     where coalesce(o.is_test_data, false) = false
       and o.status <> 'cancelled'
       and o.confirm_date between v_from and v_to
  ), per as (
    select r.assigned_to, nullif(btrim(u.full_name), '') as name,
           round(coalesce(sum(r.pv), 0))::bigint as value, count(*) filter (where r.pv is not null)::int as orders
      from rev r left join public.users u on u.id = r.assigned_to
     where r.assigned_to is not null
     group by r.assigned_to, u.full_name
  )
  select jsonb_build_object(
           'from', v_from,
           'to', v_to,
           'people', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(p.name, 'Unnamed'), 'value', p.value, 'orders', p.orders)
                                                order by p.value desc, p.name)
                                 from per p where p.value > 0), '[]'::jsonb),
           'unassigned', jsonb_build_object(
             'value', (select round(coalesce(sum(pv), 0))::bigint from rev where assigned_to is null),
             'orders', (select count(*)::int from rev where assigned_to is null and pv is not null)),
           'noValue', (select count(*)::int from rev where pv is null))
    into v_out;
  return v_out;
end;
$fn$;
revoke all on function public.dispatch_plan_sales(text) from public, anon;
grant execute on function public.dispatch_plan_sales(text) to authenticated, service_role;

do $assert$
begin
  if not (select prosecdef and provolatile = 's' from pg_proc where oid = 'public.dispatch_plan_sales(text)'::regprocedure) then
    raise exception 'ASSERT: dispatch_plan_sales must be SECURITY DEFINER and STABLE';
  end if;
  if has_function_privilege('anon', 'public.dispatch_plan_sales(text)', 'execute') then
    raise exception 'ASSERT: anon must not call dispatch_plan_sales';
  end if;
  -- With no signed-in person it refuses.
  begin
    perform public.dispatch_plan_sales('2026-12');
    raise exception 'ASSERT: dispatch_plan_sales answered without a caller';
  exception when insufficient_privilege then null;
  end;
end $assert$;

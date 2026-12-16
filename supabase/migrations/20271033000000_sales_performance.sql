-- Orders: Sales performance, piece 1 (owner, 16 Dec 2026; mockup v2 approved).
--
-- WHY
--   The owner, as head of sales, wants total sales by period (this month, last
--   month, the month before, the last 3 / 6 / 12 months, the financial year)
--   and each salesperson's sales month by month against their target, with
--   what to discuss with each of them. Piece 1 counts Confirmed Orders only;
--   the old ClickUp orders are piece 2.
--
-- A SALE (the same rule as the Orders dashboard's Revenue card, 20270328000000
-- CTE "rev", and dispatch_plan_sales, 20271029000000): a Confirmed Order, not
-- cancelled, not test data, counted on its confirm_date (India time). Its value
-- is the Product Value after discount, excl. GST: the PI's after-discount
-- subtotal where the Order still carries the PI's gross, else the Order's own
-- figure. The salesperson is orders.assigned_to.
--
-- KIND: one new permission action (a row in permission_actions and one in
-- module_permission_actions) and ONE read-only function. No table, no column,
-- no existing row changed, no grant on a table.
--
-- 1. orders.view_sales_performance, deny-by-default; admins hold it through
--    the admin branch of actor_has_module_permission.
-- 2. sales_performance_read() -> jsonb, everything the page needs in one read:
--    { "today": "2026-12-16", "from": "2025-01-01",
--      "orders":   [{ "d": "2026-12-03", "p": <assigned_to or null>, "v": 1250000 }, ...],
--      "noValue":  [{ "m": "2026-12", "n": 1 }, ...],   -- Orders with no Product Value (not in any sum)
--      "future":   0,                                    -- Orders confirmed after today (not counted yet)
--      "people":   [{ "id", "name", "active", "targets": { "2026-12": 2200000 },
--                     "lastOrder": "2026-12-14" | null, "advanceDue": 640000, "advanceOrders": 2,
--                     "waiting": 1, "returned": 0, "lost": 1 }, ...] }
--    orders covers the current month and the 23 before it (enough for "last 12
--    months" and the 6 months before "last 6 months"). Rupees are whole rupees.
--    advanceDue = the 40% advance gate's own shortfall (order_advance_position)
--    on the person's open Orders (not dispatched); waiting / returned = PIs
--    submitted / sent back to them now; lost = PIs rejected (closed, deal lost)
--    this month. Targets are Scoreboard's monthly sales targets.
--
-- ROLLBACK
--   drop function public.sales_performance_read();
--   delete from public.module_permission_actions where action_id =
--     (select id from public.permission_actions where action_key = 'view_sales_performance');
--   delete from public.permission_actions where action_key = 'view_sales_performance';
--   (the page then says "not set up on this database"; nothing else reads them)

do $dep$
begin
  if to_regprocedure('public.actor_has_module_permission(text, text)') is null
     or to_regprocedure('public.module_entry_open(text)') is null
     or to_regprocedure('public.order_advance_position(uuid)') is null
     or to_regclass('public.orders') is null
     or to_regclass('public.order_submissions') is null
     or to_regclass('public.order_pi_versions') is null
     or to_regclass('public.scoreboard_targets') is null then
    raise exception 'DEPENDENCY MISSING: permission functions, order_advance_position, the Orders tables or scoreboard_targets';
  end if;
  if not exists (select 1 from public.permission_modules where module_key = 'orders') then
    raise exception 'DEPENDENCY MISSING: permission module orders';
  end if;
end $dep$;


-- ═══ §1. Permission ═════════════════════════════════════════════════════════

insert into public.permission_actions (action_key, display_name, is_system)
values ('view_sales_performance', 'View sales performance', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'view_sales_performance'
where pm.module_key = 'orders'
on conflict (module_id, action_id) do nothing;


-- ═══ §2. The read ═══════════════════════════════════════════════════════════

create or replace function public.sales_performance_read()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_today   date := timezone('Asia/Kolkata', now())::date;
  v_cur     date := date_trunc('month', timezone('Asia/Kolkata', now()))::date;
  v_from    date := (date_trunc('month', timezone('Asia/Kolkata', now())) - interval '23 months')::date;
  -- The start of this month in India, as a moment (rejected_at is a timestamptz).
  v_cur_at  timestamptz := (date_trunc('month', timezone('Asia/Kolkata', now())))::timestamp at time zone 'Asia/Kolkata';
  v_out     jsonb;
begin
  if auth.uid() is null
     or not coalesce(public.module_entry_open('orders'), false)
     or not public.actor_has_module_permission('orders', 'view_sales_performance') then
    raise exception 'SALES_PERFORMANCE_FORBIDDEN: no access to Sales performance' using errcode = '42501';
  end if;

  with confirmed as materialized (
    select o.id, o.assigned_to, o.confirm_date, o.status, o.total_product_value
      from public.orders o
     where coalesce(o.is_test_data, false) = false
       and o.status <> 'cancelled'
  ),
  rev as (
    -- The Revenue card's derivation, word for word (see the header).
    select c.assigned_to, c.confirm_date,
           case
             when c.total_product_value is null or c.total_product_value = 'NaN'::numeric then null
             when coalesce(pi.d, 0) <> 0 and pi.g is not null and c.total_product_value = pi.g and pi.st is not null
               then pi.st
             else c.total_product_value end as pv
      from confirmed c
      left join lateral (
        select s.gross_product_amount as g, s.discount_amount as d, s.subtotal_after_discount as st
          from public.order_submissions s
         where s.id = coalesce(
                 (select v.submission_id from public.order_pi_versions v
                   where v.order_id = c.id and v.status = 'approved'
                   order by v.version_number desc limit 1),
                 (select o2.source_order_submission_id from public.orders o2 where o2.id = c.id))) pi on true
     where c.confirm_date between v_from and v_today
  ),
  adv as (
    -- The 40% gate's own shortfall on open Orders; an Order whose value is not
    -- known has no shortfall and is left out, as on the salesperson's dashboard.
    select c.assigned_to, (p.pos ->> 'shortfall')::numeric as shortfall
      from confirmed c
      cross join lateral (select public.order_advance_position(c.id) as pos) p
     where c.status <> 'dispatched'
       and c.assigned_to is not null
       and coalesce((p.pos ->> 'value_known')::boolean, false)
       and coalesce((p.pos ->> 'shortfall')::numeric, 0) > 0
  ),
  pis as (
    select s.salesperson_id as id,
           count(*) filter (where s.status = 'submitted')::int as waiting,
           count(*) filter (where s.status = 'needs_changes')::int as returned,
           count(*) filter (where s.status = 'rejected' and s.rejected_at >= v_cur_at)::int as lost
      from public.order_submissions s
     where s.salesperson_id is not null
       and s.deletion_claim_token is null
       and s.status in ('submitted', 'needs_changes', 'rejected')
     group by s.salesperson_id
  ),
  who as (
    select distinct assigned_to as id from rev where assigned_to is not null
    union
    select t.employee_id from public.scoreboard_targets t
     where t.month between v_from and v_cur and t.sales_target is not null
  )
  select jsonb_build_object(
    'today', v_today,
    'from', v_from,
    'orders', coalesce((select jsonb_agg(jsonb_build_object('d', r.confirm_date, 'p', r.assigned_to, 'v', round(r.pv)::bigint)
                                         order by r.confirm_date)
                          from rev r where r.pv is not null), '[]'::jsonb),
    'noValue', coalesce((select jsonb_agg(jsonb_build_object('m', x.m, 'n', x.n) order by x.m)
                           from (select to_char(r.confirm_date, 'YYYY-MM') as m, count(*)::int as n
                                   from rev r where r.pv is null group by 1) x), '[]'::jsonb),
    'future', (select count(*)::int from confirmed c where c.confirm_date > v_today),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'name', coalesce(nullif(btrim(u.full_name), ''), 'Unnamed'),
        'active', coalesce(u.is_active, false),
        'targets', coalesce((select jsonb_object_agg(to_char(t.month, 'YYYY-MM'), round(t.sales_target)::bigint)
                               from public.scoreboard_targets t
                              where t.employee_id = w.id and t.month between v_from and v_cur
                                and t.sales_target is not null), '{}'::jsonb),
        'lastOrder', (select max(c.confirm_date) from confirmed c where c.assigned_to = w.id and c.confirm_date <= v_today),
        'advanceDue', (select round(coalesce(sum(a.shortfall), 0))::bigint from adv a where a.assigned_to = w.id),
        'advanceOrders', (select count(*)::int from adv a where a.assigned_to = w.id),
        'waiting', coalesce(p.waiting, 0),
        'returned', coalesce(p.returned, 0),
        'lost', coalesce(p.lost, 0))
        order by u.full_name)
      from who w
      left join public.users u on u.id = w.id
      left join pis p on p.id = w.id), '[]'::jsonb))
  into v_out;
  return v_out;
end;
$fn$;
revoke all on function public.sales_performance_read() from public, anon;
grant execute on function public.sales_performance_read() to authenticated, service_role;

comment on function public.sales_performance_read() is
  'Orders > Sales performance in one read: Confirmed-Order sales (Revenue card rule: product value after discount excl. GST, by confirm_date IST, not cancelled, not test) for the current month and the 23 before it, one row per Order; Scoreboard sales targets; per person the 40% advance shortfall on open Orders, PIs waiting / returned now and lost this month. Admins and holders of orders.view_sales_performance only. 20271033000000.';


-- ═══ §3. Self-assertions (executed) ═════════════════════════════════════════

do $assert$
begin
  if (select count(*) from public.module_permission_actions mpa
        join public.permission_actions pa on pa.id = mpa.action_id
        join public.permission_modules pm on pm.id = mpa.module_id
       where pm.module_key = 'orders' and pa.action_key = 'view_sales_performance'
         and mpa.default_allowed = false) <> 1 then
    raise exception 'ASSERT: view_sales_performance must exist on orders, denied by default';
  end if;
  if not (select prosecdef and provolatile = 's' from pg_proc where oid = 'public.sales_performance_read()'::regprocedure) then
    raise exception 'ASSERT: sales_performance_read must be SECURITY DEFINER and STABLE';
  end if;
  if has_function_privilege('anon', 'public.sales_performance_read()', 'execute')
     or not has_function_privilege('authenticated', 'public.sales_performance_read()', 'execute') then
    raise exception 'ASSERT: sales_performance_read must be callable by authenticated only';
  end if;
  -- With no signed-in person it refuses.
  begin
    perform public.sales_performance_read();
    raise exception 'ASSERT: sales_performance_read answered without a caller';
  exception when insufficient_privilege then null;
  end;
end $assert$;

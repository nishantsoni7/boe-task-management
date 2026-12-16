-- Dispatch plan: find an order that is not on the pending sheet (owner, 16 Dec 2026:
-- "there should be an option to add other orders also from the Old orders or
-- confirmed orders by searching").
--
-- The plan lists only the orders on Operations' uploaded sheet. A planner can now
-- search Confirmed Orders and Old Orders ClickUp by order number or client and add
-- one. The page keeps what it adds inside the plan document itself
-- (dispatch_plan_book.state.added, saved through dispatch_plan_save as before), so
-- this migration only reads.
--
-- KIND: adds ONE read-only function. No table, no row, no grant on a table.
--
-- dispatch_plan_find_orders(p_q text) -- p_q: an order number ("546", "5") or part
--   of a client name, 1 to 60 characters. Digits search order numbers only.
--   Planners only (orders.plan_dispatch, admins included); anyone else gets
--   DISPATCH_PLAN_FORBIDDEN, Operations included. Answers up to 15 Confirmed Orders
--   and 15 Old Orders, newest number first:
--   { "results": [
--       { "source": "confirmed", "no": "546", "client": "...", "agent": "Mohit Sharma",
--         "status": "running", "state": null,
--         "lines": [{ "code": "546-BE0001", "row": 1, "item": "...", "qty": 4, "rate": 21000, "sent": 0 }] },
--       { "source": "clickup", "no": "487", ..., "state": "saved",
--         "lines": [{ "code": "487-B001", "row": 3, ... }] } ] }
--   Confirmed Orders: the products of the PI in force (the newest approved PI
--   version, else the PI the Order came from), each with its Order Product Code,
--   its rate before GST, and "sent" = pieces in dispatched lots. Cancelled and test
--   Orders are left out.
--   Old Orders: the products saved from the order's Excel (clickup_order_sheets
--   state "saved"; any other state answers no lines), the code as the Excel wrote
--   it (the page turns "487-B001" into the sheet's "487-BE0001"). Cancelled ones,
--   ones without a number, and numbers that are also a Confirmed Order are left out.
--
-- ROLLBACK: drop function public.dispatch_plan_find_orders(text);
-- (the page says the search is not available; orders already added stay planned).

do $dep$
begin
  if to_regprocedure('public.dispatch_plan_sales(text)') is null
     or to_regprocedure('public.order_operational_number(text)') is null
     or to_regclass('public.order_submission_items') is null
     or to_regclass('public.order_product_codes') is null
     or to_regclass('public.order_dispatch_lots') is null
     or to_regclass('public.order_dispatch_lot_lines') is null
     or to_regclass('public.clickup_draft_orders') is null
     or to_regclass('public.clickup_order_sheets') is null
     or to_regclass('public.clickup_order_items') is null then
    raise exception 'DEPENDENCY MISSING: 20271029000000_dispatch_plan_fair_share.sql, the Orders tables and the ClickUp order tables must be applied first';
  end if;
end $dep$;

create or replace function public.dispatch_plan_find_orders(p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_q    text := btrim(coalesce(p_q, ''));
  v_no   text;
  v_like text;
  v_conf jsonb;
  v_cu   jsonb;
begin
  if auth.uid() is null
     or not coalesce(public.module_entry_open('orders'), false)
     or not public.actor_has_module_permission('orders', 'plan_dispatch') then
    raise exception 'DISPATCH_PLAN_FORBIDDEN: only a planner searches orders' using errcode = '42501';
  end if;
  if char_length(v_q) not between 1 and 60 then
    raise exception 'DISPATCH_PLAN_BAD_STATE: type 1 to 60 characters' using errcode = '22023';
  end if;

  -- Digits search only the number, from its start ("54" finds 540-549); anything else searches the client
  -- (and an Old Order's task name).
  v_no   := case when v_q ~ '^[0-9]+$' then coalesce(nullif(ltrim(v_q, '0'), ''), '0') end;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with conf as (
    select o.id,
           public.order_operational_number(o.display_number) as no,
           coalesce(o.client_name, '') as client,
           o.status,
           coalesce(nullif(btrim(u.full_name), ''), '') as agent,
           coalesce((select v.submission_id from public.order_pi_versions v
                      where v.order_id = o.id and v.status = 'approved'
                      order by v.version_number desc limit 1),
                    o.source_order_submission_id) as sid,
           o.display_number
      from public.orders o
      left join public.users u on u.id = o.assigned_to
     where coalesce(o.is_test_data, false) = false
       and o.status <> 'cancelled'
       and ((v_no is not null and public.order_operational_number(o.display_number) like v_no || '%')
            or (v_no is null and o.client_name ilike v_like))
     order by o.display_number desc
     limit 15
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'source', 'confirmed', 'no', c.no, 'client', c.client, 'agent', c.agent, 'status', c.status, 'state', null,
           'lines', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'code', case when pc.boe_sequence is not null
                                   then c.no || '-BE' || lpad(pc.boe_sequence::text, greatest(4, char_length(pc.boe_sequence::text)), '0')
                                   else c.no || '-' || coalesce(i.item_sequence, 'R' || i.source_row) end,
                      'row', i.source_row,
                      'item', coalesce(i.product_name, i.item_sequence, 'Item ' || i.source_row),
                      'qty', i.quantity,
                      'rate', i.cost_per_piece,
                      'sent', coalesce((select sum(ll.quantity)
                                          from public.order_dispatch_lot_lines ll
                                          join public.order_dispatch_lots t on t.id = ll.lot_id
                                         where t.order_id = c.id and t.status = 'dispatched'
                                           and ll.item_sequence = i.item_sequence), 0))
                    order by i.sort_order, i.source_row)
               from public.order_submission_items i
               left join public.order_product_codes pc on pc.order_id = c.id and pc.submission_item_id = i.id
              where i.submission_id = c.sid), '[]'::jsonb))
           order by c.display_number desc), '[]'::jsonb)
    into v_conf
    from conf c
   where c.no is not null;

  with cu as (
    select d.id,
           btrim(d.order_no) as no,
           coalesce(d.client_name, '') as client,
           d.status,
           coalesce(d.assignees[1], '') as agent,
           s.state
      from public.clickup_draft_orders d
      left join public.clickup_order_sheets s on s.draft_id = d.id
     where lower(coalesce(d.status, '')) <> 'cancelled'
       and nullif(btrim(d.order_no), '') is not null
       and ((v_no is not null and coalesce(nullif(ltrim(btrim(d.order_no), '0'), ''), '0') like v_no || '%')
            or (v_no is null and (d.client_name ilike v_like or d.name ilike v_like)))
       and not exists (select 1 from public.orders o
                        where coalesce(o.is_test_data, false) = false and o.status <> 'cancelled'
                          and public.order_operational_number(o.display_number) = ltrim(btrim(d.order_no), '0'))
     order by case when btrim(d.order_no) ~ '^[0-9]+$' then btrim(d.order_no)::bigint end desc nulls last, d.order_no desc
     limit 15
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'source', 'clickup', 'no', u.no, 'client', u.client, 'agent', u.agent, 'status', u.status, 'state', u.state,
           'lines', case when u.state = 'saved' then coalesce((
             select jsonb_agg(jsonb_build_object(
                      'code', coalesce(i.code, ''), 'row', i.sheet_row,
                      'item', coalesce(nullif(btrim(i.name), ''), 'Row ' || i.sheet_row),
                      'qty', i.quantity,
                      'rate', coalesce(i.rate, case when i.quantity > 0 then i.total / i.quantity end),
                      'sent', 0)
                    order by i.sheet_row)
               from public.clickup_order_items i
              where i.draft_id = u.id), '[]'::jsonb) else '[]'::jsonb end)
           order by case when u.no ~ '^[0-9]+$' then u.no::bigint end desc nulls last, u.no desc), '[]'::jsonb)
    into v_cu
    from cu u;

  return jsonb_build_object('results', v_conf || v_cu);
end;
$fn$;
revoke all on function public.dispatch_plan_find_orders(text) from public, anon;
grant execute on function public.dispatch_plan_find_orders(text) to authenticated, service_role;

do $assert$
begin
  if not (select prosecdef and provolatile = 's' from pg_proc where oid = 'public.dispatch_plan_find_orders(text)'::regprocedure) then
    raise exception 'ASSERT: dispatch_plan_find_orders must be SECURITY DEFINER and STABLE';
  end if;
  if has_function_privilege('anon', 'public.dispatch_plan_find_orders(text)', 'execute') then
    raise exception 'ASSERT: anon must not call dispatch_plan_find_orders';
  end if;
  -- With no signed-in person it refuses.
  begin
    perform public.dispatch_plan_find_orders('5');
    raise exception 'ASSERT: dispatch_plan_find_orders answered without a caller';
  exception when insufficient_privilege then null;
  end;
end $assert$;

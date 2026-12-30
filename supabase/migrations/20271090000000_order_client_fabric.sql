-- The client sends the fabric for some products, and the PI's price says so (owner, 29 Dec 2026).
-- The products are kept on the PI version (order_pi_versions.proposal -> 'client_fabric', written by the pi-edits
-- route with the rest of the proposal). Here: ONE new read function, and three read functions that also answer it.
-- No table, column or stored row changes; signatures and grants stay.
--
-- ROLLBACK: drop function public.order_client_fabric_read(uuid); re-run order_submission_fabric_finish_read from
-- 20270431000000, order_payment_plan_read from 20270504000000 and order_pi_version_detail from 20270116000000.

create or replace function public.order_submission_fabric_finish_read(p_submission_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub   public.order_submissions%rowtype;
  v_order public.orders%rowtype;
  v_items jsonb;
  v_lines jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_view_order_submission_fabric_finish(p_submission_id) then
    raise exception 'FABRIC_FINISH_FORBIDDEN' using errcode = '42501';
  end if;

  select * into v_sub from public.order_submissions where id = p_submission_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if v_sub.order_id is not null then
    select * into v_order from public.orders where id = v_sub.order_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_sequence', coalesce(nullif(btrim(i.item_sequence), ''), i.id::text),
           'item_id', i.id,
           'product_name', i.product_name,
           'source_product_code', i.source_product_code,
           'quantity', i.quantity,
           'sort_order', i.sort_order
         ) order by i.sort_order, i.source_row), '[]'::jsonb)
    into v_items
    from public.order_submission_items i
   where i.submission_id = p_submission_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_sequence', l.item_sequence,
           'sheet', case when l.sheet_read_at is null then null else jsonb_build_object(
             'fabric_metres_per_piece', l.sheet_fabric_metres_per_piece,
             'fabric_price_per_metre',  l.sheet_fabric_price_per_metre,
             'packing_cost_per_piece',  l.sheet_packing_cost_per_piece,
             'packing_type',            l.sheet_packing_type,
             'finish',                  l.sheet_finish) end,
           'typed', case when l.typed_at is null then null else jsonb_build_object(
             'fabric_metres_per_piece', l.typed_fabric_metres_per_piece,
             'fabric_price_per_metre',  l.typed_fabric_price_per_metre,
             'packing_cost_per_piece',  l.typed_packing_cost_per_piece,
             'packing_type',            l.typed_packing_type,
             'finish',                  l.typed_finish) end,
           'typed_by_name', (select u.full_name from public.users u where u.id = l.typed_by),
           'typed_at', l.typed_at,
           'sheet_read_at', l.sheet_read_at
         )), '[]'::jsonb)
    into v_lines
    from public.order_submission_fabric_finish_lines l
   where l.submission_id = p_submission_id;

  return jsonb_build_object(
    'found', true,
    'can_edit', public.can_edit_order_submission_fabric_finish(p_submission_id),
    'submission', jsonb_build_object(
      'id', v_sub.id,
      'status', v_sub.status,
      'order_id', v_sub.order_id,
      'order_status', v_order.status,
      'display_number', v_order.display_number,
      'client_name', v_sub.client_name,
      'source_workbook_name', v_sub.source_workbook_name,
      'fabric_cost', v_sub.fabric_cost,
      'fabric_cost_meaning', v_sub.fabric_cost_meaning,
      'fabric_cost_text', v_sub.fabric_cost_text,
      'packing_cost', v_sub.packing_cost,
      'packing_cost_meaning', v_sub.packing_cost_meaning,
      'packing_cost_text', v_sub.packing_cost_text,
      'sheet_read_at', (select max(l.sheet_read_at) from public.order_submission_fabric_finish_lines l
                         where l.submission_id = p_submission_id)),
    'items', v_items,
    'lines', v_lines,
    -- the products whose fabric the client sends, on the version in force
    'client_fabric', (select v.proposal -> 'client_fabric' from public.order_pi_versions v where v.submission_id = p_submission_id and v.status = 'approved'));
end;
$$;
revoke all on function public.order_submission_fabric_finish_read(uuid) from public, anon;
grant execute on function public.order_submission_fabric_finish_read(uuid) to authenticated, service_role;

create or replace function public.order_payment_plan_read(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_sub public.order_submissions%rowtype;
  v_items jsonb;
  v_plan jsonb;
  v_lots jsonb;
  v_fin jsonb;
  v_client jsonb;
begin
  perform public.order_payment_plan_assert(p_order_id, false);

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  select * into v_sub from public.order_submissions where id = v_order.source_order_submission_id;
  if not found then
    return jsonb_build_object('found', true, 'has_pi', false,
                              'order', jsonb_build_object('id', v_order.id, 'display_number', v_order.display_number));
  end if;

  -- A product whose fabric the client sends has no fabric rate of its own; a part BOE still supplies is shared like any other cost.
  select coalesce(v.proposal -> 'client_fabric', '{}'::jsonb) into v_client
    from public.order_pi_versions v where v.submission_id = v_sub.id and v.status = 'approved';

  select coalesce(jsonb_agg(jsonb_build_object(
           'item_sequence', coalesce(nullif(btrim(i.item_sequence), ''), i.id::text),
           'product_name', i.product_name,
           'quantity', i.quantity,
           'rate', i.cost_per_piece,
           'line_total', i.total_amount,
           'dimensions', i.dimensions,
           'material', i.material,
           'fabric_metres_per_piece', case when coalesce(v_client, '{}'::jsonb) ? coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) then null
             else coalesce(f.typed_fabric_metres_per_piece, f.sheet_fabric_metres_per_piece) end,
           'fabric_price_per_metre', case when coalesce(v_client, '{}'::jsonb) ? coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) then null
             else coalesce(f.typed_fabric_price_per_metre, f.sheet_fabric_price_per_metre) end,
           'packing_cost_per_piece', coalesce(f.typed_packing_cost_per_piece, f.sheet_packing_cost_per_piece),
           'packing_type', coalesce(f.typed_packing_type, f.sheet_packing_type),
           'finish_specs', case when f.typed_finish is not null and jsonb_array_length(f.typed_finish) > 0
                                then f.typed_finish else coalesce(f.sheet_finish, '[]'::jsonb) end
         ) order by i.sort_order), '[]'::jsonb)
    into v_items
    from public.order_submission_items i
    left join public.order_submission_fabric_finish_lines f
      on f.submission_id = i.submission_id
     and f.item_sequence = coalesce(nullif(btrim(i.item_sequence), ''), i.id::text)
   where i.submission_id = v_sub.id;

  select jsonb_build_object(
           'pending_percent', p.pending_percent,
           'billing_percent', p.billing_percent,
           'advance_account_override', p.advance_account_override,
           'advance_cash_override', p.advance_cash_override,
           'note', p.note,
           'updated_at', p.updated_at)
    into v_plan
    from public.order_payment_plans p
   where p.order_id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'lot_no', t.lot_no,
           'status', t.status,
           'planned_on', t.planned_on,
           'dispatched_on', t.dispatched_on,
           'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                         'item_sequence', l.item_sequence, 'quantity', l.quantity)
                         order by l.item_sequence), '[]'::jsonb)
                       from public.order_dispatch_lot_lines l where l.lot_id = t.id)
         ) order by t.lot_no), '[]'::jsonb)
    into v_lots
    from public.order_dispatch_lots t
   where t.order_id = p_order_id;

  select jsonb_build_object(
           'verified', coalesce(sum(a.allocated_amount) filter (where public.finance_payment_status_is_verified(r.status)), 0),
           'awaiting', coalesce(sum(a.allocated_amount) filter (where r.status in ('pending_approval', 'needs_clarification')), 0),
           'payment_count', count(*) filter (where r.status <> 'rejected'),
           'account_verified', coalesce(sum(a.allocated_amount) filter (
              where public.finance_payment_status_is_verified(r.status) and public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'account_awaiting', coalesce(sum(a.allocated_amount) filter (
              where r.status in ('pending_approval', 'needs_clarification') and public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'cash_verified', coalesce(sum(a.allocated_amount) filter (
              where public.finance_payment_status_is_verified(r.status) and not public.finance_payment_mode_is_account(r.payment_mode)), 0),
           'cash_awaiting', coalesce(sum(a.allocated_amount) filter (
              where r.status in ('pending_approval', 'needs_clarification') and not public.finance_payment_mode_is_account(r.payment_mode)), 0))
    into v_fin
    from public.finance_payment_allocations a
    join public.finance_payment_requests r on r.id = a.payment_request_id
   where a.order_id = p_order_id
     and a.status = 'active'
     and r.deleted_at is null;

  return jsonb_build_object(
    'found', true,
    'has_pi', true,
    'order', jsonb_build_object(
      'id', v_order.id,
      'display_number', v_order.display_number,
      'status', v_order.status,
      'total_value', v_order.total_value,
      'client_name', v_sub.client_name),
    'pi', jsonb_build_object(
      'gross_product_amount', v_sub.gross_product_amount,
      'discount_amount', v_sub.discount_amount,
      'subtotal_after_discount', v_sub.subtotal_after_discount,
      'fabric_cost', v_sub.fabric_cost,
      'packing_cost', v_sub.packing_cost,
      'transportation_amount', v_sub.transportation_amount,
      'transportation_text', v_sub.transportation_text,
      'total_before_gst', v_sub.total_before_gst,
      'gst_amount', v_sub.gst_amount,
      'grand_total', v_sub.grand_total,
      'billing_percentage', v_sub.billing_percentage),
    'items', v_items,
    'plan', v_plan,
    'lots', v_lots,
    'finance', v_fin
  );
end;
$$;
revoke all on function public.order_payment_plan_read(uuid) from public, anon;
grant execute on function public.order_payment_plan_read(uuid) to authenticated;

create or replace function public.order_pi_version_detail(p_version_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v   public.order_pi_versions%rowtype;
  v_c jsonb;
begin
  select * into v from public.order_pi_versions where id = p_version_id;
  if not found or not coalesce(public.can_view_order_as_actor(v.order_id), false) then
    raise exception 'ORDER_PI_VERSION_NOT_FOUND: that PI version does not exist' using errcode = 'P0002';
  end if;

  if v.status = 'approved' then
    return jsonb_build_object('source', 'live', 'content', null);
  end if;
  select content into v_c from public.order_pi_version_contents where version_id = v.id;
  if v_c is not null then
    return jsonb_build_object('source', 'captured', 'content', v_c, 'client_fabric', v.proposal -> 'client_fabric');
  end if;
  if v.source_kind = 'edit' then
    return jsonb_build_object('source', 'proposal', 'content', v.proposal);
  end if;
  if v.status = 'superseded' then
    select sp.superseded_snapshot into v_c from public.order_pi_revision_staged_parses sp
     where sp.version_id = v.superseded_by_version_id;
    return jsonb_build_object('source', case when v_c is null then 'none' else 'snapshot' end, 'content', v_c);
  end if;
  select sp.payload - 'processing_token' into v_c from public.order_pi_revision_staged_parses sp where sp.version_id = v.id;
  return jsonb_build_object('source', case when v_c is null then 'none' else 'staged' end,
                            'content', case when v_c is null then null else jsonb_build_object('payload', v_c) end);
end;
$$;
revoke all on function public.order_pi_version_detail(uuid) from public, anon;
grant execute on function public.order_pi_version_detail(uuid) to authenticated;

-- What the approvals say about who sends each product's fabric, beside what the PI charges: the Order's reminder.
create or replace function public.order_client_fabric_read(p_submission_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.can_view_order_submission_fabric_finish(p_submission_id) then
    raise exception 'FABRIC_FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'in_force', (select v.proposal -> 'client_fabric' from public.order_pi_versions v where v.submission_id = s.id and v.status = 'approved'),
      'waiting', (select jsonb_build_object('version', v.version_number, 'client_fabric', v.proposal -> 'client_fabric',
                                            'all_client', coalesce(v.proposal -> 'terms' ->> 'fabric_responsibility' = 'client', false))
                    from public.order_pi_versions v where v.submission_id = s.id and v.status in ('pending', 'admin_approved')
                   order by v.version_number desc limit 1),
      'all_client', coalesce(s.fabric_responsibility = 'client', false),
      'pi_fabric_cost', s.fabric_cost,
      'products', (
        select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.name, 'marked', coalesce(f.marked, false), 'has_fabric', f.marked is not null, 'cost', p.cost)
                                  order by p.sort_order), '[]'::jsonb)
          from (select coalesce(nullif(btrim(i.item_sequence), ''), i.id::text) as seq, i.product_name as name, i.sort_order,
                       round(coalesce(l.typed_fabric_metres_per_piece, l.sheet_fabric_metres_per_piece)
                             * coalesce(l.typed_fabric_price_per_metre, l.sheet_fabric_price_per_metre) * i.quantity, 2) as cost
                  from public.order_submission_items i
                  left join public.order_submission_fabric_finish_lines l
                    on l.submission_id = i.submission_id and l.item_sequence = coalesce(nullif(btrim(i.item_sequence), ''), i.id::text)
                 where i.submission_id = s.id) p
          left join (select x.item_sequence, bool_and(x.client_supplies_at is not null) as marked
                       from public.order_finish_items x
                      where x.submission_id = p_submission_id and x.material = 'fabric' and jsonb_array_length(x.options) > 0
                      group by 1) f on f.item_sequence = p.seq))
      from public.order_submissions s where s.id = p_submission_id);
end $$;
revoke all on function public.order_client_fabric_read(uuid) from public, anon;
grant execute on function public.order_client_fabric_read(uuid) to authenticated;

do $check$
declare f text;
begin
  foreach f in array array['order_client_fabric_read', 'order_submission_fabric_finish_read', 'order_payment_plan_read', 'order_pi_version_detail'] loop
    if has_function_privilege('anon', 'public.' || f || '(uuid)', 'execute') or not has_function_privilege('authenticated', 'public.' || f || '(uuid)', 'execute') then
      raise exception 'SELF-CHECK: % has the wrong grants', f;
    end if;
  end loop;
end $check$;

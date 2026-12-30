-- The client sends the fabric but has not chosen it yet (owner, 30 Dec 2026): the rest of the Order must still go to production.
-- Sales marks the empty fabric "The client sends this fabric". It then holds nothing up, Operations sees it as not chosen and not received,
-- and the Order asks for its cost to come off the PI. Fabric only: any other material must still be chosen.
-- Five re-created functions. No table, column or stored row changes; signatures and grants stay.
--
-- ROLLBACK: re-run order_finish_complete and order_finish_save from 20271067000000, order_finish_supply and order_finish_my_work from
-- 20271087000000 and order_client_fabric_read from 20271090000000.
begin;

-- As before, and a fabric the client will choose and send does not hold the Order.
create or replace function public.order_finish_complete(p_submission uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.order_finish_products(p_submission))
     and not exists (
       select 1 from public.order_finish_products(p_submission) p join public.order_finish_sheets s on s.submission_id = p_submission
        where not (p.seq = any (s.no_finish))
          and (not exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = p.seq)
               or exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = p.seq and i.state <> 'approved'
                           and not (i.material = 'fabric' and i.client_supplies_at is not null and jsonb_array_length(i.options) = 0))));
$$;

-- As before, and also on a fabric not chosen yet.
create or replace function public.order_finish_supply(p_items uuid[], p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_pi uuid; n integer; r record;
begin
  select min(submission_id::text)::uuid, count(distinct submission_id) into v_pi, n from public.order_finish_items where id = any (p_items);
  if v_pi is null or n <> 1 or p_on is null then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  perform public.order_finish_sales_lock(v_pi);
  if not p_on and exists (select 1 from public.order_finish_items where id = any (p_items) and received_at is not null) then
    raise exception 'FINISH_RECEIVED: Operations has already received this material' using errcode = '22023';
  end if;
  for r in update public.order_finish_items set client_supplies_at = case when p_on then now() end, updated_at = now()
            where id = any (p_items) and (jsonb_array_length(options) > 0 or material = 'fabric') and (client_supplies_at is null) = p_on returning id, jsonb_array_length(options) = 0 as unchosen loop
    perform public.order_finish_log(v_pi, r.id, 'sales', case when p_on and r.unchosen then 'The client will choose and send this fabric' when p_on then 'The client is sending this material' else 'BOE is supplying this material again' end);
  end loop;
  perform public.order_finish_sync(v_pi);
end $$;

-- As before, and an item may say client_sends (true or false; absent: unchanged).
create or replace function public.order_finish_save(p_submission uuid, p_products jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  s public.order_finish_sheets; p jsonb; v jsonb; ord bigint; v_seq text; v_item public.order_finish_items; v_opts jsonb; v_state text; v_keep uuid[]; v_id uuid; v_note text; v_on uuid[] := '{}'; v_off uuid[] := '{}';
begin
  s := public.order_finish_sales_lock(p_submission);
  if jsonb_typeof(p_products) <> 'array' or jsonb_array_length(p_products) > 200 then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  for p in select * from jsonb_array_elements(p_products) loop
    v_seq := p->>'seq';
    if not exists (select 1 from public.order_finish_products(p_submission) x where x.seq = v_seq) then
      raise exception 'FINISH_NOT_ON_ORDER: this product is no longer on the order' using errcode = '22023';
    end if;
    if jsonb_array_length(coalesce(p->'items', '[]')) > 20 then raise exception 'FINISH_INVALID: at most 20 finishes per product' using errcode = '22023'; end if;
    v_keep := '{}';
    for v, ord in select t.v, t.ord from jsonb_array_elements(coalesce(p->'items', '[]')) with ordinality t(v, ord) loop
      v_item := null;
      if v->>'id' is not null then
        select * into v_item from public.order_finish_items where id = (v->>'id')::uuid and submission_id = p_submission and item_sequence = v_seq;
        if v_item.id is null then raise exception 'FINISH_STALE' using errcode = '40001'; end if;
      end if;
      v_opts := public.order_finish_check_options(p_submission, v->'options', v_item.options);
      v_note := nullif(btrim(v->>'note'), '');
      if v_item.id is not null and v_opts = v_item.options and v_item.material = v->>'material' and v_item.part = btrim(v->>'part') then
        update public.order_finish_items set position = ord, sales_note = case when state in ('draft', 'ready', 'ops_check', 'change') then v_note else sales_note end where id = v_item.id;
        v_id := v_item.id; v_keep := v_keep || v_id;
        if (v->>'client_sends')::boolean then v_on := v_on || v_id; elsif not (v->>'client_sends')::boolean then v_off := v_off || v_id; end if;
        continue;
      end if;
      if s.accepted_at is not null and v_item.state in ('approved', 'reopen') then
        raise exception 'FINISH_LOCKED: Operations has the final list. Ask them for the change first' using errcode = '22023';
      end if;
      v_state := case when jsonb_array_length(v_opts) = 0 then 'draft' when public.order_finish_needs_ops(v_opts) then 'ops_check' else 'ready' end;
      if v_item.id is null then
        insert into public.order_finish_items (submission_id, item_sequence, material, part, position, options, state, sales_note)
        values (p_submission, v_seq, v->>'material', btrim(v->>'part'), ord, v_opts, v_state, v_note) returning id into v_id;
      else
        v_id := v_item.id;
        update public.order_finish_items set material = v->>'material', part = btrim(v->>'part'), position = ord, options = v_opts, state = v_state, sales_note = v_note,
          resume = 'ready', picked = null, client_ok = false, ops_note = null, ops_option = null, approved_at = null, approved_name = null, approved_by = null,
          proof_path = null, approved_qty = null, updated_at = now(),
          previous = case when v_item.state in ('with_client', 'change', 'approved', 'ops_problem', 'sample') and jsonb_array_length(v_item.options) > 0
                          then v_item.options->coalesce(v_item.picked, 0) else v_item.previous end
         where id = v_id;
      end if;
      v_keep := v_keep || v_id;
      if (v->>'client_sends')::boolean then v_on := v_on || v_id; elsif not (v->>'client_sends')::boolean then v_off := v_off || v_id; end if;
      if jsonb_array_length(v_opts) > 0 then
        perform public.order_finish_log(p_submission, v_id, 'sales', 'Chose ' || (select string_agg(concat_ws(', ', x->>'name', x->>'code'), ' or ') from jsonb_array_elements(v_opts) x));
      end if;
    end loop;
    if s.accepted_at is not null and exists (select 1 from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = v_seq and not (i.id = any (v_keep))) then
      raise exception 'FINISH_LOCKED: Operations has the final list. Ask them for the change first' using errcode = '22023';
    end if;
    delete from public.order_finish_items i where i.submission_id = p_submission and i.item_sequence = v_seq and not (i.id = any (v_keep));
    update public.order_finish_sheets set no_finish = case when coalesce((p->>'no_finish')::boolean, false) and cardinality(v_keep) = 0
      then array_append(array_remove(no_finish, v_seq), v_seq) else array_remove(no_finish, v_seq) end where submission_id = p_submission;
  end loop;
  if cardinality(v_on) > 0 then perform public.order_finish_supply(v_on, true); end if;
  if cardinality(v_off) > 0 then perform public.order_finish_supply(v_off, false); end if;
  perform public.order_finish_sync(p_submission);
exception
  when unique_violation then raise exception 'FINISH_PART_TWICE: the same part is listed twice for one material' using errcode = '22023';
  when check_violation or not_null_violation or invalid_text_representation then raise exception 'FINISH_INVALID: %', sqlerrm using errcode = '22023';
end $$;

-- As before; Operations also waits for a fabric the client has not chosen.
create or replace function public.order_finish_my_work()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with it as (
    select i.*, o.id as order_id, o.display_number, x.client_name, p.name as product, p.qty, o.assigned_to, f.accepted_at,
           -- the day to answer by has passed, and nobody reminded the client in the last two days
           i.state = 'with_client' and f.reply_by < (now() at time zone 'Asia/Kolkata')::date and coalesce(f.reminded_at < now() - interval '2 days', true) as late
      from public.order_finish_items i
      join public.order_finish_sheets f on f.submission_id = i.submission_id
      join public.order_submissions x on x.id = i.submission_id
      join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
      join lateral public.order_finish_products(i.submission_id) p on p.seq = i.item_sequence
     where auth.uid() is not null)
  select jsonb_build_object(
    'sales', (select coalesce(jsonb_agg(t order by t.since), '[]') from (
       select order_id, submission_id, display_number as number, client_name as client, count(*) as n, min(updated_at) as since,
              count(*) filter (where state = 'change') as changes, count(*) filter (where late) as late,
              count(*) filter (where (state = 'with_client' and question is not null and answer is null) or (state = 'approved' and wish is not null)) as asks
         from it where assigned_to = auth.uid() and (state in ('change', 'sample', 'ops_problem') or late or (state = 'with_client' and question is not null and answer is null) or (state = 'approved' and wish is not null)) group by 1, 2, 3, 4) t),
    'ops', (select coalesce(jsonb_agg(to_jsonb(it) - 'approved_by' - 'assigned_to' - 'late' order by it.updated_at), '[]')
              from it where (state in ('ops_check', 'reopen', 'ops_problem') or (state = 'approved' and qty > approved_qty and (options->picked->>'source' = 'client' or (options->picked->>'source' = 'stock' and client_supplies_at is null)))
                             or (state = 'approved' and (options->picked->>'source' = 'client' or client_supplies_at is not null) and received_at is null)
                             or (material = 'fabric' and client_supplies_at is not null and jsonb_array_length(options) = 0 and received_at is null))
                        and public.order_finish_is_ops(submission_id)),
    'ready', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'submission_id', f.submission_id, 'number', o.display_number, 'client', x.client_name) order by o.display_number), '[]')
              from public.order_finish_sheets f join public.order_submissions x on x.id = f.submission_id
              join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
             where f.accepted_at is null and not exists (select 1 from public.order_finish_items i where i.submission_id = f.submission_id and i.wish is not null) and public.order_finish_is_ops(f.submission_id) and public.order_finish_complete(f.submission_id)));
$$;

-- As before, and a fabric not chosen yet counts once it is marked.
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
                      where x.submission_id = p_submission_id and x.material = 'fabric' and (jsonb_array_length(x.options) > 0 or x.client_supplies_at is not null)
                      group by 1) f on f.item_sequence = p.seq))
      from public.order_submissions s where s.id = p_submission_id);
end $$;

do $check$
declare f text;
begin
  foreach f in array array['order_finish_supply(uuid[], boolean)', 'order_finish_save(uuid, jsonb)', 'order_finish_my_work()', 'order_client_fabric_read(uuid)'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') or not has_function_privilege('authenticated', 'public.' || f, 'execute') then
      raise exception 'SELF-CHECK: % has the wrong grants', f;
    end if;
  end loop;
end $check$;

commit;

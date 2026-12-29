-- The client sends the material themselves (owner, 29 Dec 2026): they approve our fabric or stone, then buy it elsewhere and send it.
-- Sales marks the approved choice; the approval stays. Operations receives it like the client's own fabric.
-- One nullable column, one new function and three re-created ones: no existing row changes, same signatures and grants.
-- received_metres holds the quantity received; its unit (m, sq ft, pieces) is written in the history.

alter table public.order_finish_items add column if not exists client_supplies_at timestamptz;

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
            where id = any (p_items) and jsonb_array_length(options) > 0 and (client_supplies_at is null) = p_on returning id loop
    perform public.order_finish_log(v_pi, r.id, 'sales', case when p_on then 'The client is sending this material' else 'BOE is supplying this material again' end);
  end loop;
end $$;

revoke all on function public.order_finish_supply(uuid[], boolean) from public, anon;
grant execute on function public.order_finish_supply(uuid[], boolean) to authenticated;

create or replace function public.order_finish_ops(p_item uuid, p_action text, p_note text default null, p_option jsonb default null, p_metres numeric default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare i public.order_finish_items; v_note text := nullif(btrim(p_note), ''); v_opt jsonb; v_qty numeric;
begin
  select * into i from public.order_finish_items where id = p_item;
  if i.id is null or auth.uid() is null or not public.order_finish_is_ops(i.submission_id) then raise exception 'FINISH_FORBIDDEN' using errcode = '42501'; end if;
  perform 1 from public.order_finish_sheets where submission_id = i.submission_id for update;
  select * into i from public.order_finish_items where id = p_item for update;
  if p_action = 'can_make' and i.state = 'ops_check' then
    update public.order_finish_items set state = resume, resume = 'ready', ops_note = v_note, updated_at = now(),
      options = (select jsonb_agg(case when x->>'source' in ('custom', 'client') then x || '{"ops_ok": true}' else x end order by n) from jsonb_array_elements(i.options) with ordinality t(x, n)) where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws(': ', 'We can make it', v_note));
  elsif p_action = 'problem' and i.state in ('ops_check', 'ready', 'with_client', 'approved') and v_note is not null then
    if p_option is not null then
      v_opt := public.order_finish_check_options(i.submission_id, jsonb_build_array(p_option), null)->0 || '{"ops_ok": true}';
    end if;
    update public.order_finish_items set state = 'ops_problem', resume = case when i.state = 'approved' then 'approved' else 'ready' end, client_ok = false, ops_note = v_note, ops_option = v_opt, updated_at = now(),
      previous = case when i.state = 'with_client' then i.options->0 else i.previous end where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws('. Suggests ', v_note, v_opt->>'name'));
  elsif p_action = 'received' and (i.options @> '[{"source": "client"}]' or i.client_supplies_at is not null) and i.received_at is null and p_metres > 0 then
    update public.order_finish_items set received_at = now(), received_metres = p_metres, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Received the client''s material: ' || p_metres || ' ' || case when v_note in ('sq ft', 'pieces') then v_note else 'm' end);
  elsif p_action = 'allow_change' and i.state = 'reopen' then
    update public.order_finish_items set state = 'change', updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', concat_ws(': ', 'Agreed to the change', v_note));
  elsif p_action = 'refuse_change' and i.state = 'reopen' and v_note is not null then
    update public.order_finish_items set state = 'approved', ops_note = v_note, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Cannot change it now: ' || v_note);
  elsif p_action = 'stock_ok' and i.state = 'approved' then
    select p.qty into v_qty from public.order_finish_products(i.submission_id) p where p.seq = i.item_sequence;
    update public.order_finish_items set approved_qty = v_qty, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'operations', 'Enough for the new quantity');
  else raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  perform public.order_finish_sync(i.submission_id);
end $$;

create or replace function public.order_finish_public(p_token text, p_opened boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets := public.order_finish_public_sheet(p_token);
begin
  if p_opened and s.opened_at is null then update public.order_finish_sheets set opened_at = now() where submission_id = s.submission_id; end if;
  return (
    select jsonb_build_object('submission_id', s.submission_id, 'issue', s.issue, 'reply_by', s.reply_by, 'sent_at', s.sent_at, 'number', o.display_number, 'client', x.client_name,
      'salesperson', u.full_name, 'complete', public.order_finish_complete(s.submission_id),
      'signed', (select jsonb_build_object('name', g.signed_name, 'at', g.signed_at) from public.order_finish_signatures g where g.submission_id = s.submission_id order by g.signed_at desc limit 1),
      'products', (select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.name, 'code', p.code, 'qty', p.qty) order by p.sort_order), '[]') from public.order_finish_products(s.submission_id) p),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'seq', i.item_sequence, 'material', i.material, 'part', i.part, 'picked', i.picked, 'client_ok', i.client_ok,
                   'state', case when i.state in ('with_client', 'approved') then i.state when i.state = 'reopen' then 'approved' else 'with_boe' end,
                   'note', case when i.state = 'with_client' then i.sales_note end, 'client_note', i.client_note,
                   'can_edit', i.state in ('change', 'sample'), 'sample', i.state = 'sample', 'round', r.n, 'asked', case when i.state = 'with_client' then r.asked end, 'terms', case when i.state = 'with_client' then i.terms end,
                   'client_supplies', i.client_supplies_at is not null, 'question', i.question, 'answer', i.answer, 'wish', i.wish, 'wish_answer', i.wish_answer, 'approved_at', i.approved_at,
                   'previous', i.previous - 'ref' - 'ops_ok' - 'source',
                   -- a new choice stays hidden until it is sent: until then the client sees what they saw before
                   'options', (select jsonb_agg((q - 'ref' - 'ops_ok') order by n) from jsonb_array_elements(
                      case when i.state in ('with_client', 'approved', 'reopen', 'change', 'sample') or i.resume = 'approved' then i.options else jsonb_build_array(i.previous) end) with ordinality t(q, n))) order by p.sort_order, i.position), '[]')
                  from public.order_finish_items i join public.order_finish_products(s.submission_id) p on p.seq = i.item_sequence
                 cross join lateral public.order_finish_round(i.id) r
                 -- a finish the client has not been shown yet is not on their page
                 where i.submission_id = s.submission_id and (i.state in ('with_client', 'approved', 'reopen', 'change', 'sample') or i.previous is not null or i.resume = 'approved')))
      from public.order_submissions x join public.orders o on o.id = x.order_id left join public.users u on u.id = o.assigned_to where x.id = s.submission_id);
end $$;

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
                             or (state = 'approved' and (options->picked->>'source' = 'client' or client_supplies_at is not null) and received_at is null))
                        and public.order_finish_is_ops(submission_id)),
    'ready', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'submission_id', f.submission_id, 'number', o.display_number, 'client', x.client_name) order by o.display_number), '[]')
              from public.order_finish_sheets f join public.order_submissions x on x.id = f.submission_id
              join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
             where f.accepted_at is null and not exists (select 1 from public.order_finish_items i where i.submission_id = f.submission_id and i.wish is not null) and public.order_finish_is_ops(f.submission_id) and public.order_finish_complete(f.submission_id)));
$$;

do $check$
begin
  if has_function_privilege('anon', 'public.order_finish_supply(uuid[], boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.order_finish_supply(uuid[], boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_public(text, boolean)', 'execute')
     or not has_function_privilege('service_role', 'public.order_finish_public(text, boolean)', 'execute') then
    raise exception 'SELF-CHECK: an approval function has the wrong grants';
  end if;
end $check$;

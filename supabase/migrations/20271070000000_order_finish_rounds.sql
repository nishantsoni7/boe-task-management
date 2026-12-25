-- Orders: the to and fro of the client's approvals (owner, 25 Dec 2026, Approvals redesign version 2).
--
-- WHAT IT ADDS, on the tables of 20271067000000
--   1. The client may ask a question, correct or take back a request, and ask for a change AFTER signing (a wish: what was signed stays
--      until Sales agrees, and Operations too once they hold the final list).
--   2. Each round is kept: what was offered (with its picture), what the client answered, and whether the price or delivery changes.
--   3. The client reads their own words beside the next choice.
--   4. Sales' own list also counts questions, wishes and clients who are late to answer.
-- New nullable columns and re-created functions only: no existing row changes, same signatures, same grants.
--
-- ROLLBACK: restore the seven functions from 20271067000000, drop trigger order_finish_items_round and the two new functions, then drop the
-- new columns (questions, wishes and round pictures recorded meanwhile are lost).
begin;

do $dep$
begin
  if to_regprocedure('public.order_finish_public_answer(text, uuid[], text, integer, text, text)') is null
     or to_regprocedure('public.order_finish_sales(uuid, text, text)') is null or to_regprocedure('public.order_finish_send(uuid, date)') is null then
    raise exception 'DEPENDENCY MISSING: 20271067000000_order_finish_approvals';
  end if;
end $dep$;

alter table public.order_finish_items
  add column question    text check (char_length(question) <= 400),
  add column answer      text check (char_length(answer) <= 400),
  add column wish        text check (char_length(wish) <= 400),
  add column wish_photo  text,
  add column wish_answer text check (char_length(wish_answer) <= 400),
  add column terms       text check (char_length(terms) <= 400);
-- {kind, options, note, photo, terms}: what the words alone cannot show.
alter table public.order_finish_events add column data jsonb;

-- What belongs to one round ends with it, whichever function moves the finish on.
create or replace function public.order_finish_items_round()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.state <> old.state then
    if new.state = 'approved' or (new.state = 'with_client' and old.state <> 'sample') then new.question := null; new.answer := null; end if;
    if new.state not in ('approved', 'reopen', 'ops_problem') then new.wish := null; new.wish_photo := null; new.wish_answer := null; end if;
  end if;
  if new.options -> 0 ->> 'image_path' is distinct from old.options -> 0 ->> 'image_path' or jsonb_array_length(new.options) <> jsonb_array_length(old.options) then new.terms := null; end if;
  return new;
end $$;
create trigger order_finish_items_round before update on public.order_finish_items for each row execute function public.order_finish_items_round();

-- How often the client was sent this finish, and what they asked between the last two times.
create or replace function public.order_finish_round(p_item uuid)
returns table (n integer, asked text) language sql stable security definer set search_path = public, pg_temp
as $$
  with sent as (select e.id, row_number() over (order by e.id desc) as k from public.order_finish_events e
                 where e.item_id = p_item and (e.data->>'kind' = 'sent' or e.text like 'Sent to the client, issue %'))
  select (select count(*)::integer from sent),
         (select e.data->>'note' from public.order_finish_events e
           where e.item_id = p_item and e.data->>'kind' in ('change', 'sample', 'phone', 'wish')
             and e.id < (select id from sent where k = 1) and e.id > (select id from sent where k = 2) order by e.id desc limit 1);
$$;

-- As in 20271067000000, and the round is kept with its pictures.
create or replace function public.order_finish_send(p_submission uuid, p_reply_by date default null)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets; v_name text; n integer;
begin
  s := public.order_finish_sales_lock(p_submission);
  select x->>'name' into v_name from public.order_finish_items i, jsonb_array_elements(i.options) x
   where i.submission_id = p_submission and i.state = 'ready' and x->>'image_path' is null limit 1;
  if v_name is not null then raise exception 'FINISH_PHOTO_NEEDED: % needs a photo', v_name using errcode = '22023'; end if;
  with sent as (
    update public.order_finish_items i set state = 'with_client', client_ok = false, picked = null, client_note = null, client_photo = null, updated_at = now()
     where i.submission_id = p_submission and i.state = 'ready'
       and exists (select 1 from public.order_finish_products(p_submission) p where p.seq = i.item_sequence) returning i.id, i.options, i.sales_note, i.terms)
  insert into public.order_finish_events (submission_id, item_id, actor_id, who, text, data)
  select p_submission, id, auth.uid(), 'sales', 'Sent to the client, issue ' || (s.issue + 1),
         jsonb_strip_nulls(jsonb_build_object('kind', 'sent', 'options', options, 'note', sales_note, 'terms', terms)) from sent;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'FINISH_NOTHING_READY' using errcode = '22023'; end if;
  update public.order_finish_sheets set issue = issue + 1, link_on = true, sent_at = now(), sent_by = auth.uid(), opened_at = null, reminded_at = null, reply_by = p_reply_by
   where submission_id = p_submission;
  return n;
end $$;

-- As before, and: client_said · reply · terms · wish_yes · wish_no.
create or replace function public.order_finish_sales(p_item uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare i public.order_finish_items; s public.order_finish_sheets; v_note text := nullif(btrim(p_note), '');
begin
  select * into i from public.order_finish_items where id = p_item;
  if i.id is null then raise exception 'FINISH_NOT_FOUND' using errcode = 'P0002'; end if;
  s := public.order_finish_sales_lock(i.submission_id);
  select * into i from public.order_finish_items where id = p_item for update;
  if p_action = 'use_suggestion' and i.state = 'ops_problem' and i.ops_option is not null then
    update public.order_finish_items set previous = options->coalesce(picked, 0), options = jsonb_build_array(ops_option), state = 'ready', resume = 'ready', sales_note = v_note,
      picked = null, client_ok = false, ops_note = null, ops_option = null, approved_at = null, approved_name = null, approved_by = null, proof_path = null, approved_qty = null, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Took Operations'' suggestion: ' || (i.ops_option->>'name'));
  elsif p_action = 'sample_sent' and i.state = 'sample' then
    update public.order_finish_items set state = 'with_client', sales_note = v_note, client_ok = false, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Sent a real sample');
  elsif p_action = 'answer' and i.state = 'ops_problem' and v_note is not null then
    update public.order_finish_items set state = 'ops_check', ops_note = null, ops_option = null, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Answered: ' || v_note);
  elsif p_action = 'ask_ops' and i.state in ('ready', 'change') and jsonb_array_length(i.options) > 0 and v_note is not null then
    update public.order_finish_items set state = 'ops_check', updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Asked Operations: ' || v_note);
  elsif p_action = 'ask_change' and i.state = 'approved' and s.accepted_at is not null and v_note is not null then
    update public.order_finish_items set state = 'reopen', client_note = v_note, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Asked to change it after the final list: ' || v_note);
  -- What the client said outside the page (by phone, at a visit). The client reads these words beside the next choice.
  elsif p_action = 'client_said' and v_note is not null and (i.state in ('with_client', 'change', 'sample') or (i.state = 'approved' and s.accepted_at is null)) then
    update public.order_finish_items set state = 'change', client_ok = false, picked = null, client_note = left(v_note, 400), client_photo = null, updated_at = now() where id = p_item;
    insert into public.order_finish_events (submission_id, item_id, actor_id, who, text, data)
    values (i.submission_id, p_item, auth.uid(), 'sales', left('The client said by phone: ' || v_note, 600), jsonb_build_object('kind', 'phone', 'note', v_note));
  elsif p_action = 'reply' and i.question is not null and v_note is not null then
    update public.order_finish_items set answer = left(v_note, 400), updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Answered the client: ' || v_note);
  -- Whether the price or the delivery changes with this choice, in words the client reads before approving.
  elsif p_action = 'terms' and i.state = 'ready' and v_note is not null then
    update public.order_finish_items set terms = left(v_note, 400) where id = p_item;
  -- A change asked after signing: yes sends it on (to Operations when they hold the final list), no keeps what was signed.
  elsif p_action = 'wish_yes' and i.state = 'approved' and i.wish is not null then
    update public.order_finish_items set state = case when s.accepted_at is null then 'change' else 'reopen' end, client_note = i.wish, client_photo = i.wish_photo,
      picked = case when s.accepted_at is null then null else picked end, updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', case when s.accepted_at is null then 'Agreed to the client''s change' else 'Asked Operations to allow the client''s change' end);
  elsif p_action = 'wish_no' and i.state = 'approved' and i.wish is not null and v_note is not null then
    update public.order_finish_items set wish = null, wish_photo = null, wish_answer = left(v_note, 400), updated_at = now() where id = p_item;
    perform public.order_finish_log(i.submission_id, p_item, 'sales', 'Could not change it, told the client: ' || v_note);
  else raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  perform public.order_finish_sync(i.submission_id);
end $$;

-- As before, and each event's own data.
create or replace function public.order_finish_read(p_submission uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets;
begin
  if auth.uid() is null or not public.can_view_order_submission_fabric_finish(p_submission) then
    raise exception 'FINISH_FORBIDDEN' using errcode = '42501';
  end if;
  select * into s from public.order_finish_sheets where submission_id = p_submission;
  return jsonb_build_object(
    'can_sales', public.can_edit_order_submission_fabric_finish(p_submission),
    'can_ops', public.order_finish_is_ops(p_submission),
    'sheet', case when s.submission_id is null then null else jsonb_build_object(
      -- The link opens the client's page, so only the people who send it get it.
      'token', case when public.can_edit_order_submission_fabric_finish(p_submission) then s.token end, 'link_on', s.link_on, 'issue', s.issue,
      'reply_by', s.reply_by, 'sent_at', s.sent_at, 'opened_at', s.opened_at, 'reminded_at', s.reminded_at, 'no_finish', to_jsonb(s.no_finish),
      'accepted_at', s.accepted_at, 'accepted_by', (select u.full_name from public.users u where u.id = s.accepted_by)) end,
    'complete', s.submission_id is not null and public.order_finish_complete(p_submission),
    'order', (select jsonb_build_object('id', o.id, 'number', o.display_number, 'client', x.client_name,
                'salesperson', (select u.full_name from public.users u where u.id = o.assigned_to))
                from public.order_submissions x left join public.orders o on o.id = x.order_id where x.id = p_submission),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.name, 'code', p.code, 'qty', p.qty) order by p.sort_order), '[]') from public.order_finish_products(p_submission) p),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) - 'submission_id' - 'approved_by' order by i.position, i.updated_at), '[]')
                from public.order_finish_items i join public.order_finish_products(p_submission) p on p.seq = i.item_sequence where i.submission_id = p_submission),
    'signatures', (select coalesce(jsonb_agg(jsonb_build_object('name', g.signed_name, 'at', g.signed_at, 'issue', g.issue, 'proof_path', g.proof_path,
                     'recorded_by', (select u.full_name from public.users u where u.id = g.recorded_by)) order by g.signed_at desc), '[]')
                     from public.order_finish_signatures g where g.submission_id = p_submission),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('item_id', e.item_id, 'who', e.who, 'text', e.text, 'at', e.at, 'name', e.full_name, 'data', e.data) order by e.id desc), '[]')
                 from (select ev.*, u.full_name from public.order_finish_events ev left join public.users u on u.id = ev.actor_id
                        where ev.submission_id = p_submission order by ev.id desc limit 400) e));
end $$;

-- As before, and not while a wish of the client is unanswered.
create or replace function public.order_finish_accept(p_submission uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.order_finish_is_ops(p_submission) then raise exception 'FINISH_FORBIDDEN' using errcode = '42501'; end if;
  perform 1 from public.order_finish_sheets where submission_id = p_submission for update;
  if not found or not public.order_finish_complete(p_submission) then raise exception 'FINISH_NOT_COMPLETE' using errcode = '22023'; end if;
  if exists (select 1 from public.order_finish_items i join public.order_finish_products(p_submission) p on p.seq = i.item_sequence where i.submission_id = p_submission and i.wish is not null) then
    raise exception 'FINISH_WISH_OPEN: the client asked for a change, Sales must answer it first' using errcode = '22023';
  end if;
  update public.order_finish_sheets set accepted_at = now(), accepted_by = auth.uid() where submission_id = p_submission and accepted_at is null;
  perform public.order_finish_log(p_submission, null, 'operations', 'Accepted the final list');
end $$;

-- As before, and the round, what the client asked, their question and wish.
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
                   'question', i.question, 'answer', i.answer, 'wish', i.wish, 'wish_answer', i.wish_answer, 'approved_at', i.approved_at,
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

-- approve · undo · change · sample as before, and: question · wish · unwish · withdraw.
create or replace function public.order_finish_public_answer(p_token text, p_items uuid[], p_action text, p_pick integer default null, p_note text default null, p_photo text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare s public.order_finish_sheets := public.order_finish_public_sheet(p_token); n integer; v_note text := nullif(btrim(left(p_note, 400)), '');
begin
  perform 1 from public.order_finish_sheets where submission_id = s.submission_id for update;
  if cardinality(p_items) is null or cardinality(p_items) = 0 then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  if p_photo is not null and not public.order_finish_path_ok(s.submission_id, p_photo) then raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  if p_action = 'approve' then
    update public.order_finish_items set client_ok = true, picked = coalesce(p_pick, 0) where id = any (p_items) and submission_id = s.submission_id and state = 'with_client'
      and (case when p_pick is null then jsonb_array_length(options) = 1 else p_pick between 0 and jsonb_array_length(options) - 1 end);
  elsif p_action = 'undo' then
    update public.order_finish_items set client_ok = false, picked = null where id = any (p_items) and submission_id = s.submission_id and state = 'with_client';
  elsif p_action = 'question' then
    if v_note is null then raise exception 'FINISH_NOTE_NEEDED' using errcode = '22023'; end if;
    update public.order_finish_items set question = v_note, answer = null, updated_at = now() where id = any (p_items) and submission_id = s.submission_id and state = 'with_client';
  -- A change asked after signing. What was signed stays until Sales agrees.
  elsif p_action = 'wish' then
    if v_note is null and p_photo is null then raise exception 'FINISH_NOTE_NEEDED' using errcode = '22023'; end if;
    update public.order_finish_items set wish = coalesce(v_note, 'See the photo'), wish_photo = p_photo, wish_answer = null, updated_at = now() where id = any (p_items) and submission_id = s.submission_id and state = 'approved';
  elsif p_action = 'unwish' then
    update public.order_finish_items set wish = null, wish_photo = null, updated_at = now() where id = any (p_items) and submission_id = s.submission_id and state = 'approved' and wish is not null;
  -- The client takes a request back while Sales has not offered another.
  elsif p_action = 'withdraw' then
    update public.order_finish_items set state = 'with_client', client_ok = false, picked = null, client_note = null, client_photo = null, updated_at = now()
     where id = any (p_items) and submission_id = s.submission_id and state in ('change', 'sample');
  elsif p_action in ('change', 'sample') then
    if p_action = 'change' and v_note is null and p_photo is null then raise exception 'FINISH_NOTE_NEEDED' using errcode = '22023'; end if;
    update public.order_finish_items set state = p_action, client_ok = false, picked = null, client_note = v_note, client_photo = coalesce(p_photo, client_photo), updated_at = now()
     -- also over a request not answered yet: the client corrects it, and the photo sent before stays. A sample already asked for is not asked twice.
     where id = any (p_items) and submission_id = s.submission_id and (state in ('with_client', 'change') or (state = 'sample' and p_action = 'change'));
  else raise exception 'FINISH_INVALID' using errcode = '22023'; end if;
  get diagnostics n = row_count;
  if n <> cardinality(p_items) then raise exception 'FINISH_STALE' using errcode = '40001'; end if;
  if p_action not in ('approve', 'undo') then
    insert into public.order_finish_events (submission_id, item_id, who, text, data)
    select s.submission_id, t, 'client', case p_action when 'sample' then concat_ws(': ', 'Asked for a real sample', v_note) when 'question' then 'Asked: ' || v_note when 'wish' then 'Asked to change it after signing: ' || coalesce(v_note, 'see the photo')
             when 'unwish' then 'Keeps what was signed' when 'withdraw' then 'Took the request back' else 'Asked for a change: ' || coalesce(v_note, 'see the photo') end,
           jsonb_strip_nulls(jsonb_build_object('kind', p_action, 'note', v_note, 'photo', p_photo)) from unnest(p_items) t;
  end if;
  if p_action = 'sample' then
    -- Sample Tracking's own first step: a request by the Order's salesperson, which an admin approves there.
    insert into public.sample_dispatches (catalog_type, catalog_name, client_name, requested_by, status, notes)
    select case i.material when 'fabric' then 'fabric_catalog' when 'metal' then 'metal_color_catalog' when 'wood' then 'wooden_swatches_catalog' when 'rope' then 'rope_catalog' else 'other' end,
           left((select string_agg(concat_ws(' ', q->>'name', q->>'code'), ' / ') from jsonb_array_elements(i.options) q), 300), coalesce(nullif(btrim(x.client_name), ''), 'Client'), o.assigned_to, 'pending_approval',
           concat_ws('. ', 'Asked by the client on the finish approval page, Order ' || coalesce(o.display_number, ''), v_note)
      from public.order_finish_items i join public.order_submissions x on x.id = i.submission_id join public.orders o on o.id = x.order_id
     where i.id = any (p_items) and o.assigned_to is not null;
  end if;
  perform public.order_finish_sync(s.submission_id);
end $$;

-- As before; for Sales also questions, wishes and late clients.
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
              from it where (state in ('ops_check', 'reopen', 'ops_problem') or (state = 'approved' and qty > approved_qty and options->picked->>'source' in ('stock', 'client'))
                             or (state = 'approved' and options->picked->>'source' = 'client' and received_at is null))
                        and public.order_finish_is_ops(submission_id)),
    'ready', (select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'submission_id', f.submission_id, 'number', o.display_number, 'client', x.client_name) order by o.display_number), '[]')
              from public.order_finish_sheets f join public.order_submissions x on x.id = f.submission_id
              join public.orders o on o.id = x.order_id and o.status not in ('cancelled', 'dispatched')
             where f.accepted_at is null and not exists (select 1 from public.order_finish_items i where i.submission_id = f.submission_id and i.wish is not null) and public.order_finish_is_ops(f.submission_id) and public.order_finish_complete(f.submission_id)));
$$;

revoke all on function public.order_finish_items_round(), public.order_finish_round(uuid) from public, anon, authenticated, service_role;

do $check$
begin
  if has_function_privilege('anon', 'public.order_finish_public_answer(text, uuid[], text, integer, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_public_answer(text, uuid[], text, integer, text, text)', 'execute')
     or not has_function_privilege('service_role', 'public.order_finish_public_answer(text, uuid[], text, integer, text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.order_finish_sales(uuid, text, text)', 'execute')
     or has_function_privilege('anon', 'public.order_finish_sales(uuid, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.order_finish_round(uuid)', 'execute') then
    raise exception 'SELF-CHECK: an approval function has the wrong grants';
  end if;
end $check$;

commit;

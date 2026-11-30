-- Sales Incentives, piece 3c-B (2 of 3): tell the right person when a note changes hands.
--
-- WHO IS TOLD, AND WHEN (an AFTER trigger on incentive_order_notes, in the SAME transaction as the change, so a notification
-- can neither be missing for a change that happened nor exist for one that was rolled back; the doors are not touched)
--   a note is SENT with a senior named as helper    -> that senior            incentive_help_requested
--     (the status becomes submitted, or the named senior changes while it is submitted; not when the senior has already
--      answered and the answer still stands)
--   the senior answers (confirmed or declined)       -> the salesperson        incentive_help_answered
--   the approver RETURNS a note                      -> the salesperson        incentive_note_returned (with the approver's words)
--   the approver APPROVES a note                     -> the salesperson        incentive_note_approved
-- Nobody is told about their own action. Nobody is told when a note is merely saved as a draft, and the approvers are not
-- pinged for every note sent (the For you card already says what waits for them).
--
-- NO FIGURE ever goes in a title or a body: only the order number, the client's name, who and what. entity_id carries the
-- ORDER id; the inbox opens Help requests for a help request and My Incentive for everything else.
--
-- A NOTIFICATION MUST NEVER FAIL THE ACTION. The function catches every error, writes a warning to the database log and lets
-- the approval, return or answer through. (The rehearsal proves the rows are really written, so a silent failure cannot hide.)
-- is_push_sent is true, as for every database-written row: the push system is a second delivery, driven by the insert
-- trigger on notifications (20270425000000), and only for a person with a device registered.
--
-- ROLLBACK: drop trigger incentive_order_notes_notify on public.incentive_order_notes;
--           drop function public.incentive_notes_notify();   (rows already written stay readable)

do $$
begin
  if to_regclass('public.incentive_order_notes') is null
     or to_regclass('public.notifications') is null
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                     where t.typname = 'notification_type' and e.enumlabel = 'incentive_note_approved')
     or not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
                     where t.typname = 'notification_type' and e.enumlabel = 'incentive_help_requested') then
    raise exception 'DEPENDENCY MISSING: 20270901000000 and 20270903000000 must be applied first';
  end if;
end $$;

create or replace function public.incentive_notes_notify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_actor        uuid := auth.uid();
  v_old_status   text := case when tg_op = 'UPDATE' then old.status end;
  v_old_helper   uuid := case when tg_op = 'UPDATE' then old.assisted_by end;
  v_old_answer   text := case when tg_op = 'UPDATE' then old.assist_response end;
  v_salesperson  uuid;
  v_number       text;
  v_client       text;
  v_sales_name   text;
  v_senior_name  text;
begin
  select o.assigned_to, coalesce(nullif(o.display_number, ''), left(o.id::text, 8)), coalesce(nullif(btrim(o.client_name), ''), 'a client')
    into v_salesperson, v_number, v_client
    from public.orders o where o.id = new.order_id;
  if not found then return new; end if;

  select u.full_name into v_sales_name from public.users u where u.id = v_salesperson;

  -- 1. A note is sent to the approver with a senior named as the helper: the senior is asked. Not when the senior's answer
  --    already stands (a note re-sent after a return keeps the answer when the senior is the same person).
  if new.status = 'submitted' and new.assisted_by is not null and new.assist_response is null
     and (v_old_status is distinct from 'submitted' or v_old_helper is distinct from new.assisted_by)
     and new.assisted_by is distinct from v_actor then
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, new.order_id, 'incentive_help_requested'::notification_type,
           format('Help requested: order %s', v_number),
           format('%s says you helped on order %s for %s. Please confirm, or say you did not help.', coalesce(v_sales_name, 'A salesperson'), v_number, v_client),
           true
      from public.users u
     where u.id = new.assisted_by and coalesce(u.is_active, false) and coalesce(u.is_deleted, false) = false;
  end if;

  -- 2. The senior answers: the salesperson is told which way.
  if new.assist_response is not null and new.assist_response is distinct from v_old_answer
     and v_salesperson is not null and v_salesperson is distinct from v_actor then
    select u.full_name into v_senior_name from public.users u where u.id = new.assisted_by;
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, new.order_id, 'incentive_help_answered'::notification_type,
           case new.assist_response when 'confirmed' then format('Help confirmed: order %s', v_number)
                                    else format('Help not confirmed: order %s', v_number) end,
           case new.assist_response when 'confirmed' then format('%s confirmed they helped on order %s for %s.', coalesce(v_senior_name, 'Your senior'), v_number, v_client)
                                    else format('%s said they did not help on order %s for %s, so the order counts without help.', coalesce(v_senior_name, 'Your senior'), v_number, v_client) end,
           true
      from public.users u
     where u.id = v_salesperson and coalesce(u.is_active, false) and coalesce(u.is_deleted, false) = false;
  end if;

  -- 3. The approver returns the note: the salesperson is told, with the approver's own words.
  if new.status = 'returned' and v_old_status is distinct from 'returned'
     and v_salesperson is not null and v_salesperson is distinct from v_actor then
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, new.order_id, 'incentive_note_returned'::notification_type,
           format('Incentive details returned: order %s', v_number),
           format('The approver sent order %s for %s back.%s', v_number, v_client, coalesce(' They said: ' || nullif(btrim(new.decision_note), ''), '')),
           true
      from public.users u
     where u.id = v_salesperson and coalesce(u.is_active, false) and coalesce(u.is_deleted, false) = false;
  end if;

  -- 4. The approver approves the note: the salesperson is told, and what happens next.
  if new.status = 'approved' and v_old_status is distinct from 'approved'
     and v_salesperson is not null and v_salesperson is distinct from v_actor then
    insert into public.notifications (user_id, task_id, entity_id, type, title, body, is_push_sent)
    select u.id, null, new.order_id, 'incentive_note_approved'::notification_type,
           format('Incentive details approved: order %s', v_number),
           format('Order %s for %s is approved. It is paid once the order has shipped; ask for it when it is ready.', v_number, v_client),
           true
      from public.users u
     where u.id = v_salesperson and coalesce(u.is_active, false) and coalesce(u.is_deleted, false) = false;
  end if;

  return new;
exception when others then
  -- A notification must never undo or block an approval, a return or an answer.
  raise warning 'incentive_notes_notify failed: %', sqlerrm;
  return new;
end;
$fn$;

revoke all on function public.incentive_notes_notify() from public, anon, authenticated;

drop trigger if exists incentive_order_notes_notify on public.incentive_order_notes;
create trigger incentive_order_notes_notify
  after insert or update on public.incentive_order_notes
  for each row execute function public.incentive_notes_notify();

do $check$
begin
  if not exists (select 1 from pg_trigger where tgname = 'incentive_order_notes_notify'
                  and tgrelid = 'public.incentive_order_notes'::regclass and not tgisinternal) then
    raise exception 'SELF-CHECK: the trigger is missing';
  end if;
  if has_function_privilege('anon', 'public.incentive_notes_notify()', 'execute')
     or has_function_privilege('authenticated', 'public.incentive_notes_notify()', 'execute') then
    raise exception 'SELF-CHECK: the trigger function is callable by a client role';
  end if;
  if exists (select 1
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'incentive\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) as cfg where cfg like 'search_path=%')) then
    raise exception 'SELF-CHECK: every incentive definer function must pin its search_path';
  end if;
end $check$;

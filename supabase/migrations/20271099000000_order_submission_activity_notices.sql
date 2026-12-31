-- The other PI alerts leave the browser too (owner, 31 Dec 2026), as pi_exception_requested did in 20271097000000.
-- An exception approved or refused, a correction asked for or answered, and a revised PI sent or rejected are now
-- written in the same transaction as the action, from the PI's own activity log. Same types, people and words as
-- /api/orders/submissions/notify, whose 2-minute rule skips the browser's copy.
-- pi_revision_approved is NOT here: it names the approver's new prices, which are saved after the approval commits,
-- so the approving server routes send it.
-- One trigger and function replace the pair from 20271097000000. No table, column or stored row changes.
--
-- ROLLBACK: drop trigger order_submission_activity_notify on public.order_submission_activity;
--           drop function public.order_submission_activity_notify(); then re-run 20271097000000.
begin;

create or replace function public.order_submission_activity_notify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client text;
  v_owner  uuid;
  v_users  uuid[];
  v_type   notification_type;
  v_title  text;
begin
  select coalesce(nullif(btrim(s.client_name), ''), 'a PI'), coalesce(s.submitted_by, s.created_by)
    into v_client, v_owner
    from public.order_submissions s where s.id = new.submission_id;
  v_users := array[v_owner];

  if new.action = 'advance_exception_requested' then
    -- A take back logs the request and its approval in one call, so nobody is asked.
    if new.metadata @> '{"taken_back": true}' then return null; end if;
    v_type  := 'pi_exception_requested';
    v_title := format('%s needs approval to confirm an Order below 40%% payment.', v_client);
    v_users := (select array_agg(user_id) from public.users_with_module_permission('orders', 'approve_advance_exception'));

  elsif new.action = 'advance_exception_approved' then
    v_type  := 'pi_exception_approved';
    v_title := format('Approval to proceed below 40%% was granted for %s.', v_client);

  elsif new.action = 'advance_exception_rejected' then
    v_type  := 'pi_exception_rejected';
    v_title := format('Approval to proceed below 40%% was refused for %s.', v_client);

  elsif new.action = 'correction_requested' then
    v_type  := 'pi_correction_requested';
    v_title := format('%s: the PI owner has asked for a correction.', v_client);
    v_users := (select array_agg(user_id) from public.users_with_module_permission('orders', 'approve_order'));

  elsif new.action = 'correction_resolved' then
    v_type  := 'pi_correction_resolved';
    v_title := format('Your correction request for %s was actioned.', v_client);

  elsif new.action = 'correction_rejected' then
    v_type  := 'pi_correction_rejected';
    v_title := format('Your correction request for %s was not actioned.', v_client);

  elsif new.action = 'pi_revision_proposed' then
    -- An approver's own revision is approved at once, in a second call: nothing waits for anybody.
    if coalesce(public.user_holds_permission(new.actor_id, 'orders', 'approve_order'), false) then return null; end if;
    v_type  := 'pi_revision_proposed';
    v_title := format('%s: a revised PI is waiting for approval.', v_client);
    v_users := (select array_agg(u.id) from public.users u where u.role = 'admin');

  elsif new.action = 'pi_revision_rejected' then
    v_type  := 'pi_revision_rejected';
    v_title := format('The revised PI for %s was rejected.', v_client);
    v_users := array[v_owner, (select v.uploaded_by from public.order_pi_versions v where v.id = (new.metadata ->> 'version_id')::uuid)];

  else
    return null;
  end if;

  perform public.order_notify_users(v_users, new.actor_id, new.submission_id, v_type, v_title, v_client);
  return null;
exception when others then
  raise warning 'order_submission_activity_notify skipped a notice for PI %: %', new.submission_id, sqlerrm;
  return null;
end;
$$;
revoke all on function public.order_submission_activity_notify() from public, anon, authenticated;

drop trigger if exists order_submission_activity_exception_notify on public.order_submission_activity;
drop function if exists public.order_submission_exception_notify();

drop trigger if exists order_submission_activity_notify on public.order_submission_activity;
create trigger order_submission_activity_notify
  after insert on public.order_submission_activity
  for each row execute function public.order_submission_activity_notify();

commit;

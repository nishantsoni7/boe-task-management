-- A PI sent below the 40% advance tells its approvers from the database (owner, 31 Dec 2026).
-- "pi_exception_requested" was sent only by the salesperson's browser after the submit, so a closed tab or a lost
-- connection lost it silently. It is now written in the same transaction as the request. The browser still sends it
-- too; the 2-minute rule in /api/orders/submissions/notify skips the second one.
-- One new trigger and its function. No table, column, stored row or existing function changes.
--
-- ROLLBACK: drop trigger order_submission_activity_exception_notify on public.order_submission_activity;
--           drop function public.order_submission_exception_notify();
begin;

create or replace function public.order_submission_exception_notify()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_client text;
begin
  select coalesce(nullif(btrim(s.client_name), ''), 'a PI') into v_client
    from public.order_submissions s where s.id = new.submission_id;
  perform public.order_notify_users(
    (select array_agg(user_id) from public.users_with_module_permission('orders', 'approve_advance_exception')),
    new.actor_id, new.submission_id, 'pi_exception_requested',
    format('%s needs approval to confirm an Order below 40%% payment.', v_client), v_client);
  return null;
exception when others then
  raise warning 'order_submission_exception_notify skipped a notice for PI %: %', new.submission_id, sqlerrm;
  return null;
end;
$$;
revoke all on function public.order_submission_exception_notify() from public, anon, authenticated;

-- A take back logs the same action but is decided in the same call, so nobody is asked.
drop trigger if exists order_submission_activity_exception_notify on public.order_submission_activity;
create trigger order_submission_activity_exception_notify
  after insert on public.order_submission_activity
  for each row
  when (new.action = 'advance_exception_requested' and not (new.metadata @> '{"taken_back": true}'))
  execute function public.order_submission_exception_notify();

commit;

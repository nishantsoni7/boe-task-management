-- The simple task screen, step 2 (owner, 2 Jan 2027): the order a task is about, and giving an unopened task to somebody else.
--
-- 1. tasks.order_number: null = nobody said, so the screen reads it from the title; '' = somebody said "no order";
--    digits = that order, without leading zeros ("557" for order 0557).
-- 2. reassign_unopened_task(task, person): the giver changes who a task is for, only while that person has not opened it.
--    tasks_enforce_review_path() lets that one change through; its other lines are unchanged from 20260834000000.
--
-- 3. notifications_push_dispatch() no longer leaves out a new task (task_assigned): the inbox shows it again, so a phone may too.
--    Its other lines are unchanged from 20270425000000.
--
-- Alters public.tasks (one new empty column), so take a backup first.
-- Rollback: drop function reassign_unopened_task(uuid, uuid); re-run tasks_enforce_review_path() from 20260834000000
-- and notifications_push_dispatch() from 20270425000000;
-- alter table tasks drop column order_number.

begin;

alter table public.tasks
  add column order_number text null
  constraint tasks_order_number_shape check (order_number ~ '^([1-9][0-9]{0,5})?$');

create or replace function public.tasks_enforce_review_path()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid       uuid := auth.uid();
  v_delegated boolean;
  v_ordinary  boolean;
begin
  if v_uid is null then
    return new;
  end if;

  if new.created_by  is distinct from old.created_by
     or (new.assigned_to is distinct from old.assigned_to
         and coalesce(current_setting('boe.task_reassign_context', true), '') <> old.id::text) then
    raise exception
      'TASK_OWNERSHIP_IMMUTABLE: A task cannot be reassigned or re-attributed. Use Copy & Assign to create a new task.'
      using errcode = '42501';
  end if;

  if new.status is not distinct from old.status then
    return new;
  end if;

  v_ordinary := coalesce(old.task_type, 'general') <> 'quotation_request';
  v_delegated :=
       (old.created_by is not null and old.assigned_to is not null and old.created_by <> old.assigned_to)
    or (new.created_by is not null and new.assigned_to is not null and new.created_by <> new.assigned_to);

  if not (v_ordinary and v_delegated) then
    return new;
  end if;

  if public.in_task_review() then
    return new;
  end if;

  if new.status::text = 'completed' then
    raise exception
      'TASK_APPROVAL_REQUIRED: A delegated task is completed by its creator. Submit it for approval instead.'
      using errcode = '42501';
  end if;

  if new.status::text = 'pending_approval' then
    raise exception
      'TASK_REVIEW_PATH_REQUIRED: Submit for approval through the review action, which records who submitted it and tells the creator.'
      using errcode = '42501';
  end if;

  -- Leaving pending_approval is the creator's decision, made through the
  -- function. Cancellation is the one exception: it is a different decision,
  -- it belongs to the creator/admin, and it already runs through
  -- /api/cancel-task, which records a reason.
  if old.status::text = 'pending_approval' and new.status::text <> 'cancelled' then
    raise exception
      'TASK_REVIEW_PATH_REQUIRED: A task awaiting approval moves only when its creator approves or returns it.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create function public.reassign_unopened_task(p_task_id uuid, p_person uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_task public.tasks%rowtype;
  v_old  text;
  v_new  text;
begin
  select * into v_task from public.tasks where id = p_task_id for update;
  -- The same answer for "no such task" and "not yours", so neither can be probed.
  if v_uid is null or not found or v_task.created_by is distinct from v_uid or not public.module_entry_open('task_management') then
    raise exception 'TASK_REASSIGN_FORBIDDEN: Only the person who gave this task can give it to somebody else' using errcode = '42501';
  end if;
  if coalesce(v_task.task_type, 'general') = 'quotation_request' or v_task.assigned_to is null or v_task.assigned_to = v_uid then
    raise exception 'TASK_REASSIGN_NOT_HERE: This task cannot be given to somebody else. Use Copy instead' using errcode = '22023';
  end if;
  if v_task.status::text <> 'pending' or v_task.acknowledged_at is not null
     or exists (select 1 from public.task_reads r where r.task_id = p_task_id and r.user_id = v_task.assigned_to)
     or exists (select 1 from public.task_activity_log l where l.task_id = p_task_id and l.actor_id = v_task.assigned_to) then
    raise exception 'TASK_ALREADY_OPENED: This task was already opened. Cancel it and use Copy to give it to somebody else' using errcode = '55000';
  end if;
  if p_person = v_uid or p_person = v_task.assigned_to
     or not exists (select 1 from public.users u where u.id = p_person and u.is_active and not coalesce(u.is_deleted, false)) then
    raise exception 'TASK_REASSIGN_PERSON: Choose another active person' using errcode = '22023';
  end if;

  select full_name into v_old from public.users where id = v_task.assigned_to;
  select full_name into v_new from public.users where id = p_person;

  perform set_config('boe.task_reassign_context', p_task_id::text, true);
  update public.tasks set assigned_to = p_person, last_update_at = now() where id = p_task_id;
  perform set_config('boe.task_reassign_context', '', true);

  -- The first person can no longer open this task: what pointed them to it goes too.
  delete from public.notifications  where task_id = p_task_id and user_id = v_task.assigned_to;
  delete from public.user_top_tasks where task_id = p_task_id and user_id = v_task.assigned_to;

  insert into public.task_activity_log (task_id, actor_id, action, old_val, new_val)
  values (p_task_id, v_uid, 'delegated', v_old, v_new);
end $$;
revoke all on function public.reassign_unopened_task(uuid, uuid) from public, anon;
grant execute on function public.reassign_unopened_task(uuid, uuid) to authenticated;

create or replace function public.notifications_push_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url    text;
  v_secret text;
begin
  -- Rows the inbox never shows get no banner (kept in step with pushPolicy.ts).
  if new.is_digest
     or new.type::text in ('escalation','overdue','stale_flag','morning_digest','evening_digest')
  then
    return new;
  end if;

  -- Most people have no device registered: no secret read, no HTTP call.
  if not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    return new;
  end if;

  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'push_dispatch_url' limit 1;
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'push_dispatch_secret' limit 1;
  if v_url is null or v_secret is null then
    return new;
  end if;

  perform net.http_post(
    url     := v_url,
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body    := jsonb_build_object('notification_id', new.id),
    timeout_milliseconds := 3000
  );
  return new;
exception when others then
  return new;
end;
$$;

do $$
begin
  if has_function_privilege('anon', 'public.reassign_unopened_task(uuid, uuid)', 'execute') then
    raise exception 'SIMPLE_TASKS_2: a signed-out visitor could give a task to somebody else';
  end if;
  if (select count(*) from pg_trigger where tgrelid = 'public.tasks'::regclass and tgname = 'tasks_enforce_review_path' and tgenabled = 'O') <> 1
     or position('TASK_APPROVAL_REQUIRED' in pg_get_functiondef('public.tasks_enforce_review_path()'::regprocedure)) = 0 then
    raise exception 'SIMPLE_TASKS_2: the approval rule on tasks is not in place';
  end if;
  if exists (select 1 from public.tasks where order_number is not null) then
    raise exception 'SIMPLE_TASKS_2: order_number should start empty';
  end if;
end $$;

commit;

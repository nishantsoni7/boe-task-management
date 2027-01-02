-- The simple task screen, step 1 (owner, 2 Jan 2027): who sees it, and who has opened a task.
--
-- 1. A protected Task Management action `use_simple_tasks` (explicit grant only, granted to the owner account).
--    It decides which SCREEN a person is offered, never which tasks they may read or change.
-- 2. `task_reads`: when each of a task's two people last opened it. Opening a task must not write `acknowledged`,
--    which counts as an active day in Team Performance.
-- New objects only: no existing table, function or row changes.
--
-- Rollback: drop function mark_task_read(uuid, boolean); drop table task_reads; delete the use_simple_tasks rows from
-- employee_permission_overrides, module_permission_actions, permission_actions.

begin;

insert into public.permission_actions (action_key, display_name, is_system)
values ('use_simple_tasks', 'Use the simple task screen', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'use_simple_tasks'
where pm.module_key = 'task_management'
on conflict (module_id, action_id) do nothing;

insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select u.id, pm.id, pa.id, true, u.id, now()
from public.users u
cross join (select id from public.permission_modules where module_key = 'task_management') pm
cross join (select id from public.permission_actions where action_key = 'use_simple_tasks') pa
where u.employee_code = 'TEST-001'
on conflict (user_id, module_id, action_id) do update
  set allowed = true, revoked_by = null, revoked_at = null;

create table public.task_reads (
  task_id             uuid        not null references public.tasks(id) on delete cascade,
  user_id             uuid        not null references public.users(id) on delete cascade,
  read_at             timestamptz not null default now(),
  -- "Not needed": the person decided the last comment does not need an answer.
  reply_not_needed_at timestamptz null,
  primary key (task_id, user_id)
);

alter table public.task_reads enable row level security;
revoke all on public.task_reads from public, anon, authenticated;
grant select on public.task_reads to authenticated;

-- A person reads their own marks; the giver of a task also reads the other person's, to see "Not opened".
create policy task_reads_select on public.task_reads for select to authenticated
  using (
    public.module_entry_open('task_management')
    and (
      user_id = auth.uid()
      or exists (select 1 from public.tasks t where t.id = task_id and t.created_by = auth.uid())
    )
  );

-- The only way to write one: for oneself, on a task one gave or was given, by the database's clock.
-- p_reply_not_needed: true sets the mark, false takes it back (Undo), null leaves it alone.
create function public.mark_task_read(p_task_id uuid, p_reply_not_needed boolean default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or not public.module_entry_open('task_management')
     or not exists (select 1 from public.tasks t where t.id = p_task_id and v_uid in (t.created_by, t.assigned_to)) then
    raise exception 'TASK_READ_FORBIDDEN: Only the two people on a task can mark it as opened' using errcode = '42501';
  end if;

  insert into public.task_reads (task_id, user_id, reply_not_needed_at)
  values (p_task_id, v_uid, case when p_reply_not_needed then now() end)
  on conflict (task_id, user_id) do update
    set read_at = now(),
        reply_not_needed_at = case
          when p_reply_not_needed is null then task_reads.reply_not_needed_at
          when p_reply_not_needed then now()
        end;
end $$;
revoke all on function public.mark_task_read(uuid, boolean) from public, anon;
grant execute on function public.mark_task_read(uuid, boolean) to authenticated;

do $$
declare v_count int;
begin
  select count(*) into v_count
  from public.module_permission_actions mpa
  join public.permission_modules pm on pm.id = mpa.module_id
  join public.permission_actions pa on pa.id = mpa.action_id
  where pm.module_key = 'task_management' and pa.action_key = 'use_simple_tasks' and not mpa.default_allowed;
  if v_count <> 1 then raise exception 'SIMPLE_TASKS: use_simple_tasks is not registered off by default'; end if;

  select count(*) into v_count
  from public.role_permissions rp join public.permission_actions pa on pa.id = rp.action_id
  where pa.action_key = 'use_simple_tasks' and rp.allowed;
  if v_count <> 0 then raise exception 'SIMPLE_TASKS: a role default grants use_simple_tasks'; end if;

  select count(*) into v_count
  from public.employee_permission_overrides o join public.permission_actions pa on pa.id = o.action_id
  where pa.action_key = 'use_simple_tasks' and o.allowed and o.revoked_at is null;
  if v_count <> 1 then raise exception 'SIMPLE_TASKS: expected exactly the owner grant, found %', v_count; end if;

  if has_table_privilege('anon', 'public.task_reads', 'select')
     or has_table_privilege('authenticated', 'public.task_reads', 'insert')
     or has_table_privilege('authenticated', 'public.task_reads', 'update')
     or has_table_privilege('authenticated', 'public.task_reads', 'delete')
     or has_function_privilege('anon', 'public.mark_task_read(uuid, boolean)', 'execute') then
    raise exception 'SIMPLE_TASKS: task_reads privileges are wider than intended';
  end if;
end $$;

commit;

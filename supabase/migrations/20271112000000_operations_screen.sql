-- The Operations screen (owner, 2 Jan 2027, step 4 of 5): the same tasks and messages, laid out like the app Operations uses today.
--
-- 1. A protected Task Management action `use_operations_screen` (explicit grant only). Nobody is granted it here.
--    It decides which SCREEN a person is offered, never which tasks they may read or change.
-- 2. Messages open for whoever has either of the two screens. Before: only the simple task screen.
-- 3. `mark_task_unread`: that screen's "Mark as Unread".
-- No table or row of anybody's changes. Apply BEFORE the merge: the screen calls 3, and needs 2 to send a message.
--
-- Rollback: put messages_open_for back as in 20271109000000; drop function mark_task_unread(uuid); delete the
-- use_operations_screen rows from employee_permission_overrides, module_permission_actions, permission_actions.

begin;

insert into public.permission_actions (action_key, display_name, is_system)
values ('use_operations_screen', 'Use the Operations screen', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'use_operations_screen'
where pm.module_key = 'task_management'
on conflict (module_id, action_id) do nothing;

-- Same signature, so its grants and the policies that call it stay.
create or replace function public.messages_open_for(p_user uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.users u where u.id = p_user and u.is_active and not coalesce(u.is_deleted, false))
     and (public.resolve_permission(p_user, 'task_management', 'use_simple_tasks')
       or public.resolve_permission(p_user, 'task_management', 'use_operations_screen'));
$$;

-- My own mark only, and it is moved back, not removed: the giver must not read "Not opened" again.
create function public.mark_task_unread(p_task_id uuid)
returns void language sql security definer set search_path = public, pg_temp
as $$
  update public.task_reads set read_at = 'epoch'
  where task_id = p_task_id and user_id = auth.uid() and public.module_entry_open('task_management');
$$;
revoke all on function public.mark_task_unread(uuid) from public, anon;
grant execute on function public.mark_task_unread(uuid) to authenticated;

do $$
declare v_count int;
begin
  select count(*) into v_count
  from public.module_permission_actions mpa
  join public.permission_modules pm on pm.id = mpa.module_id
  join public.permission_actions pa on pa.id = mpa.action_id
  where pm.module_key = 'task_management' and pa.action_key = 'use_operations_screen' and not mpa.default_allowed;
  if v_count <> 1 then raise exception 'OPERATIONS_SCREEN: use_operations_screen is not registered off by default'; end if;

  select count(*) into v_count
  from public.role_permissions rp join public.permission_actions pa on pa.id = rp.action_id
  where pa.action_key = 'use_operations_screen' and rp.allowed;
  if v_count <> 0 then raise exception 'OPERATIONS_SCREEN: a role default grants use_operations_screen'; end if;

  if has_function_privilege('anon', 'public.mark_task_unread(uuid)', 'execute') or has_function_privilege('anon', 'public.messages_open_for(uuid)', 'execute') then
    raise exception 'OPERATIONS_SCREEN: a visitor can run a function';
  end if;
end $$;

commit;

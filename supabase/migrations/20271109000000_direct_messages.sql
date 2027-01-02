-- Messages between two people on the simple task screen, step 3 (owner, 2 Jan 2027).
--
-- WHO READS ONE: its two people, and the holder of the protected action `read_all_messages` (explicit grant only, the owner
-- account; an administrator does not get it by role). The screen tells everybody so: "The admin can read messages here."
-- WHO WRITES ONE: the sender, as themselves, to somebody the screen is switched on for. Nobody edits or deletes a message;
-- "seen" is written only by the person it was sent to, so the admin's reading leaves no mark.
-- A message of a task carries its task_id; the task itself is an ordinary row in `tasks`.
-- A phone alert goes through the notifications table as every other one does. No inbox lists that row: the count beside
-- Messages is the unread messages themselves.
--
-- New objects only: no existing table, function or row changes.
--
-- Rollback: drop trigger direct_messages_alert on direct_messages; drop function direct_message_alert(), mark_messages_read(uuid,
-- timestamptz), message_conversations(uuid), message_people(); drop the two message_files_* policies on storage.objects;
-- drop table direct_messages; drop function messages_open_for(uuid); delete the read_all_messages rows from
-- employee_permission_overrides, module_permission_actions, permission_actions. The bucket and the enum value may stay.

begin;

alter type notification_type add value if not exists 'direct_message';

insert into public.permission_actions (action_key, display_name, is_system)
values ('read_all_messages', 'Read everybody''s messages', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'read_all_messages'
where pm.module_key = 'task_management'
on conflict (module_id, action_id) do nothing;

insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select u.id, pm.id, pa.id, true, u.id, now()
from public.users u
cross join (select id from public.permission_modules where module_key = 'task_management') pm
cross join (select id from public.permission_actions where action_key = 'read_all_messages') pa
where u.employee_code = 'TEST-001'
on conflict (user_id, module_id, action_id) do update
  set allowed = true, revoked_by = null, revoked_at = null;

-- Whoever has the screen has Messages. Asked about the other person too: a message to somebody without it would never be seen.
create function public.messages_open_for(p_user uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.users u where u.id = p_user and u.is_active and not coalesce(u.is_deleted, false))
     and public.resolve_permission(p_user, 'task_management', 'use_simple_tasks');
$$;
revoke all on function public.messages_open_for(uuid) from public, anon;
grant execute on function public.messages_open_for(uuid) to authenticated;

create table public.direct_messages (
  -- Chosen by the sender's screen: a send repeated after a lost connection is the same message, not a second one.
  id           uuid        primary key default gen_random_uuid(),
  sender_id    uuid        not null default auth.uid() references public.users(id),
  recipient_id uuid        not null references public.users(id),
  -- The two people, in one order whoever wrote: one chat is one value.
  pair         text        not null generated always as (least(sender_id, recipient_id)::text || ':' || greatest(sender_id, recipient_id)::text) stored,
  body         text        not null default '' check (length(body) <= 4000),
  task_id      uuid        null references public.tasks(id) on delete set null,
  file_path    text        null unique,
  file_name    text        null check (length(file_name) <= 300),
  created_at   timestamptz not null default now(),
  read_at      timestamptz null,
  constraint direct_messages_two_people check (sender_id <> recipient_id),
  constraint direct_messages_not_empty check (btrim(body) <> '' or file_path is not null),
  constraint direct_messages_own_file check (file_path is null or (file_name is not null and split_part(file_path, '/', 1) = sender_id::text))
);
create index direct_messages_chat on public.direct_messages (pair, created_at desc);
create index direct_messages_unread on public.direct_messages (recipient_id, sender_id) where read_at is null;
create index direct_messages_task on public.direct_messages (task_id) where task_id is not null;

alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from public, anon, authenticated;
grant select on public.direct_messages to authenticated;
-- Not the sender, the time or "seen": those are the database's.
grant insert (id, recipient_id, body, task_id, file_path, file_name) on public.direct_messages to authenticated;

create policy direct_messages_read on public.direct_messages for select to authenticated
  using (
    (select public.module_entry_open('task_management'))
    and ((select auth.uid()) in (sender_id, recipient_id) or (select public.actor_has_permission('task_management', 'read_all_messages')))
  );
create policy direct_messages_send on public.direct_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select public.module_entry_open('task_management'))
    and public.messages_open_for(sender_id)
    and public.messages_open_for(recipient_id)
    and (task_id is null or exists (
      select 1 from public.tasks t where t.id = task_id and t.created_by = sender_id and t.assigned_to = recipient_id))
  );

-- Everybody I can write to.
create function public.message_people()
returns setof uuid language sql stable security definer set search_path = public, pg_temp
as $$
  select u.id from public.users u
  where public.messages_open_for(auth.uid()) and u.id <> auth.uid() and public.messages_open_for(u.id);
$$;
revoke all on function public.message_people() from public, anon;
grant execute on function public.message_people() to authenticated;

-- One person's chats, newest first: for that person, or for the admin. Names people who left too, whom `users` itself hides.
create function public.message_conversations(p_person uuid)
returns table (other_id uuid, other_name text, sender_id uuid, body text, file_name text, task_id uuid, created_at timestamptz, unread int)
language sql stable security definer set search_path = public, pg_temp
as $$
  select u.id, u.full_name, m.sender_id, m.body, m.file_name, m.task_id, m.created_at,
         (select count(*)::int from public.direct_messages n where n.recipient_id = p_person and n.sender_id = u.id and n.read_at is null)
  from public.users u
  cross join lateral (
    select d.* from public.direct_messages d
    where d.pair = least(p_person, u.id)::text || ':' || greatest(p_person, u.id)::text
    order by d.created_at desc limit 1
  ) m
  where u.id <> p_person
    and public.module_entry_open('task_management')
    and (p_person = auth.uid() or public.actor_has_permission('task_management', 'read_all_messages'))
  order by m.created_at desc;
$$;
revoke all on function public.message_conversations(uuid) from public, anon;
grant execute on function public.message_conversations(uuid) to authenticated;

-- The only way to write "seen": for messages sent to oneself, up to the last one that was on the screen.
create function public.mark_messages_read(p_from uuid, p_until timestamptz)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'MESSAGES_FORBIDDEN: Sign in first' using errcode = '42501';
  end if;
  update public.direct_messages set read_at = now()
  where recipient_id = auth.uid() and sender_id = p_from and read_at is null and created_at <= p_until;
  update public.notifications set is_read = true, read_at = now()
  where user_id = auth.uid() and entity_id = p_from and type::text = 'direct_message' and not is_read and created_at <= p_until;
end $$;
revoke all on function public.mark_messages_read(uuid, timestamptz) from public, anon;
grant execute on function public.mark_messages_read(uuid, timestamptz) to authenticated;

-- A person's message reaches the other person's phone: once in ten minutes per sender, never the words. A task alerts by itself.
create function public.direct_message_alert()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.notifications n
    where n.user_id = new.recipient_id and n.entity_id = new.sender_id and n.type::text = 'direct_message'
      and not n.is_read and n.created_at > now() - interval '10 minutes'
  ) then
    insert into public.notifications (user_id, entity_id, type, title)
    select new.recipient_id, new.sender_id, 'direct_message'::notification_type, u.full_name || ' sent you a message'
    from public.users u where u.id = new.sender_id;
  end if;
  return null;
exception when others then
  -- The message matters more than its alert.
  raise warning 'direct_message_alert: %', sqlerrm;
  return null;
end $$;
revoke all on function public.direct_message_alert() from public, anon, authenticated;
create trigger direct_messages_alert after insert on public.direct_messages
  for each row when (new.task_id is null) execute function public.direct_message_alert();

-- Private files, '<sender>/<message id>.<ext>'. The message's own policy decides who may open one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('message-files', 'message-files', false, 10485760, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/csv'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy message_files_read on storage.objects for select to authenticated
  using (bucket_id = 'message-files' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.direct_messages m where m.file_path = name)));
create policy message_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'message-files' and (storage.foldername(name))[1] = auth.uid()::text and (select public.messages_open_for(auth.uid())));

do $$
declare v_count int;
begin
  select count(*) into v_count
  from public.module_permission_actions mpa
  join public.permission_modules pm on pm.id = mpa.module_id
  join public.permission_actions pa on pa.id = mpa.action_id
  where pm.module_key = 'task_management' and pa.action_key = 'read_all_messages' and not mpa.default_allowed;
  if v_count <> 1 then raise exception 'MESSAGES: read_all_messages is not registered off by default'; end if;

  select count(*) into v_count
  from public.role_permissions rp join public.permission_actions pa on pa.id = rp.action_id
  where pa.action_key = 'read_all_messages' and rp.allowed;
  if v_count <> 0 then raise exception 'MESSAGES: a role default grants read_all_messages'; end if;

  select count(*) into v_count
  from public.employee_permission_overrides o join public.permission_actions pa on pa.id = o.action_id
  where pa.action_key = 'read_all_messages' and o.allowed and o.revoked_at is null;
  if v_count <> 1 then raise exception 'MESSAGES: expected exactly the owner grant, found %', v_count; end if;

  if has_table_privilege('anon', 'public.direct_messages', 'select')
     or has_table_privilege('authenticated', 'public.direct_messages', 'update')
     or has_table_privilege('authenticated', 'public.direct_messages', 'delete')
     or has_column_privilege('authenticated', 'public.direct_messages', 'sender_id', 'insert')
     or has_column_privilege('authenticated', 'public.direct_messages', 'read_at', 'insert')
     or has_function_privilege('anon', 'public.message_conversations(uuid)', 'execute') then
    raise exception 'MESSAGES: direct_messages privileges are wider than intended';
  end if;
end $$;

commit;

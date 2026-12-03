-- Follow-ups (owner, 3 Dec 2026): a private list of things to raise with people, with the discussion history.
--
-- Adds a protected Task Management action `use_follow_ups` (explicit grant only, no admin branch; granted to the
-- owner account), and three new tables each person can read and change only for themselves.
-- No existing table, function or row changes.
--
-- Rollback: drop table follow_up_notes, follow_up_items, follow_up_people; drop function follow_ups_open();
-- delete the use_follow_ups rows from employee_permission_overrides, module_permission_actions, permission_actions.

begin;

insert into public.permission_actions (action_key, display_name, is_system)
values ('use_follow_ups', 'Use Follow-ups', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key = 'use_follow_ups'
where pm.module_key = 'task_management'
on conflict (module_id, action_id) do nothing;

insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select u.id, pm.id, pa.id, true, u.id, now()
from public.users u
cross join (select id from public.permission_modules where module_key = 'task_management') pm
cross join (select id from public.permission_actions where action_key = 'use_follow_ups') pa
where u.employee_code = 'TEST-001'
on conflict (user_id, module_id, action_id) do update
  set allowed = true, revoked_by = null, revoked_at = null;

create or replace function public.follow_ups_open()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select public.module_entry_open('task_management')
     and public.actor_has_permission('task_management', 'use_follow_ups')
$$;
revoke all on function public.follow_ups_open() from public, anon;
grant execute on function public.follow_ups_open() to authenticated;

create table public.follow_up_people (
  id         uuid        primary key default gen_random_uuid(),
  owner_id   uuid        not null default auth.uid() references public.users(id) on delete cascade,
  user_id    uuid        null references public.users(id) on delete set null,
  name       text        not null check (length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);
create unique index follow_up_people_name_unique on public.follow_up_people (owner_id, lower(btrim(name)));

create table public.follow_up_items (
  id           uuid        primary key default gen_random_uuid(),
  owner_id     uuid        not null default auth.uid() references public.users(id) on delete cascade,
  person_id    uuid        not null,
  task_id      uuid        null references public.tasks(id) on delete set null,
  title        text        not null check (length(btrim(title)) between 1 and 300),
  hidden_until date        null,
  done_at      timestamptz null,
  deleted_at   timestamptz null,
  created_at   timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (person_id, owner_id) references public.follow_up_people (id, owner_id) on delete cascade
);
create index follow_up_items_owner_idx on public.follow_up_items (owner_id) where deleted_at is null;

create table public.follow_up_notes (
  id         uuid        primary key default gen_random_uuid(),
  owner_id   uuid        not null default auth.uid() references public.users(id) on delete cascade,
  item_id    uuid        not null,
  body       text        not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (item_id, owner_id) references public.follow_up_items (id, owner_id) on delete cascade
);
create index follow_up_notes_item_idx on public.follow_up_notes (item_id, created_at desc);

alter table public.follow_up_people enable row level security;
alter table public.follow_up_items  enable row level security;
alter table public.follow_up_notes  enable row level security;

revoke all on public.follow_up_people, public.follow_up_items, public.follow_up_notes from public, anon, authenticated;
grant select, insert         on public.follow_up_people to authenticated;
grant select, insert, update on public.follow_up_items  to authenticated;
grant select, insert         on public.follow_up_notes  to authenticated;

create policy follow_up_people_own on public.follow_up_people for all to authenticated
  using (owner_id = auth.uid() and public.follow_ups_open())
  with check (owner_id = auth.uid() and public.follow_ups_open());
create policy follow_up_items_own on public.follow_up_items for all to authenticated
  using (owner_id = auth.uid() and public.follow_ups_open())
  with check (owner_id = auth.uid() and public.follow_ups_open());
create policy follow_up_notes_own on public.follow_up_notes for all to authenticated
  using (owner_id = auth.uid() and public.follow_ups_open())
  with check (owner_id = auth.uid() and public.follow_ups_open());

do $$
declare v_count int;
begin
  select count(*) into v_count
  from public.module_permission_actions mpa
  join public.permission_modules pm on pm.id = mpa.module_id
  join public.permission_actions pa on pa.id = mpa.action_id
  where pm.module_key = 'task_management' and pa.action_key = 'use_follow_ups' and not mpa.default_allowed;
  if v_count <> 1 then raise exception 'FOLLOW_UPS: use_follow_ups is not registered off by default'; end if;

  select count(*) into v_count
  from public.role_permissions rp join public.permission_actions pa on pa.id = rp.action_id
  where pa.action_key = 'use_follow_ups' and rp.allowed;
  if v_count <> 0 then raise exception 'FOLLOW_UPS: a role default grants use_follow_ups'; end if;

  select count(*) into v_count
  from public.employee_permission_overrides o join public.permission_actions pa on pa.id = o.action_id
  where pa.action_key = 'use_follow_ups' and o.allowed and o.revoked_at is null;
  if v_count <> 1 then raise exception 'FOLLOW_UPS: expected exactly the owner grant, found %', v_count; end if;

  if has_table_privilege('anon', 'public.follow_up_items', 'select')
     or has_table_privilege('authenticated', 'public.follow_up_items', 'delete') then
    raise exception 'FOLLOW_UPS: table privileges are wider than intended';
  end if;
end $$;

commit;

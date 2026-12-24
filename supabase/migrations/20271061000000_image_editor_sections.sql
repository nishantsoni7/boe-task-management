-- Image Editor: one switch per section (owner, 24 Dec 2026).
--
-- WHY
--   `view` opened Studio Image, Hotel Catalog and Fabric Catalog Images together, so nobody could be given one of
--   them alone, and `create` paid for pictures in two sections at once. Each section now has its own action:
--     use_studio             Studio Image        (its paid action stays `create`)
--     use_hotel_catalog      Hotel Catalog       (its lock-and-delete action stays `approve`)
--     make_catalog_pictures  Hotel Catalog: make and change pictures (this was `create`)
--     use_fabric_images      Fabric Catalog Images
--   `view` stays the module's own door: every section is dormant without it.
--
-- KIND: rows only. Four permission_actions, their module links (denied by default), the admin role's rows, and a
--   copy of what people hold today, so nobody gains or loses anything on the day this is applied. No table, column,
--   function or policy changes, and no existing row is changed. The app before this change ignores the new rows.
--
-- ROLLBACK (the links, role rows and copied grants go with the actions, ON DELETE CASCADE)
--   delete from public.permission_actions where action_key in
--     ('use_studio', 'use_hotel_catalog', 'make_catalog_pictures', 'use_fabric_images');

insert into public.permission_actions (action_key, display_name, is_system)
values
  ('use_studio',            'Use Studio Image',           false),
  ('use_hotel_catalog',     'Use Hotel Catalog',          false),
  ('make_catalog_pictures', 'Make Hotel Catalog pictures', false),
  ('use_fabric_images',     'Use Fabric Catalog Images',  false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa
  on pa.action_key in ('use_studio', 'use_hotel_catalog', 'make_catalog_pictures', 'use_fabric_images')
where pm.module_key = 'image_editor'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from public.permission_modules pm
join public.permission_actions pa
  on pa.action_key in ('use_studio', 'use_hotel_catalog', 'make_catalog_pictures', 'use_fabric_images')
where pm.module_key = 'image_editor'
on conflict (role, module_id, action_id) do nothing;

-- What a person, or a department, holds today, carried over with the same answer, the same granter and the same date.
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select o.user_id, o.module_id, added.id, o.allowed, o.granted_by, o.granted_at
from public.employee_permission_overrides o
join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'image_editor'
join public.permission_actions old on old.id = o.action_id
join (values ('view', 'use_studio'), ('view', 'use_hotel_catalog'), ('view', 'use_fabric_images'),
             ('create', 'make_catalog_pictures')) as carry (old_key, new_key) on carry.old_key = old.action_key
join public.permission_actions added on added.action_key = carry.new_key
where o.revoked_at is null
on conflict (user_id, module_id, action_id) do nothing;

insert into public.department_permissions (department_id, module_id, action_id, allowed)
select d.department_id, d.module_id, added.id, d.allowed
from public.department_permissions d
join public.permission_modules pm on pm.id = d.module_id and pm.module_key = 'image_editor'
join public.permission_actions old on old.id = d.action_id
join (values ('view', 'use_studio'), ('view', 'use_hotel_catalog'), ('view', 'use_fabric_images'),
             ('create', 'make_catalog_pictures')) as carry (old_key, new_key) on carry.old_key = old.action_key
join public.permission_actions added on added.action_key = carry.new_key
on conflict (department_id, module_id, action_id) do nothing;

-- ── Proof that it landed as written (runs on apply; a failure aborts the migration) ──────────────────────────
do $$
declare
  n integer;
begin
  select count(*) into n
    from public.module_permission_actions mpa
    join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'image_editor'
    join public.permission_actions pa on pa.id = mpa.action_id
      and pa.action_key in ('use_studio', 'use_hotel_catalog', 'make_catalog_pictures', 'use_fabric_images')
    where mpa.default_allowed = false;
  if n <> 4 then raise exception 'image editor sections: four actions must be registered, denied by default (found %)', n; end if;

  -- Nobody gained or lost: for every person, each new action answers exactly what the old one answers.
  select count(*) into n
    from public.users u
    cross join (values ('view', 'use_studio'), ('view', 'use_hotel_catalog'), ('view', 'use_fabric_images'),
                       ('create', 'make_catalog_pictures')) as carry (old_key, new_key)
    where public.resolve_permission(u.id, 'image_editor', carry.old_key)
      is distinct from public.resolve_permission(u.id, 'image_editor', carry.new_key);
  if n <> 0 then raise exception 'image editor sections: % answers differ from what people hold today', n; end if;
end $$;

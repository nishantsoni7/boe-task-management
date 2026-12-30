-- 20271092000000_hotel_catalog_in_catalog_manager.sql
--
-- The Hotel Catalog moves from the Image Editor into the Catalog Manager (owner, 30 Dec 2026: "Hotel catalog, chairs
-- catalog, table catalog, we'll all be managing it from here only").
--
-- WHY
--   The Catalog Manager had one switch (`view`) and the Hotel Catalog was a section of the Image Editor. The Catalog
--   Manager now has one switch per section, `view` staying the module's door:
--     use_product_catalogues  Product catalogues  (ticks: create, edit)                    NEW action
--     use_hotel_catalog       Hotel Catalog       (ticks: make_catalog_pictures, approve)  the same three actions the
--                                                                                          Image Editor used
--
-- KIND: new rows, and one function made narrower. No table or column changes, and no row that exists today is
--   changed or deleted, with one exception: a person's `view` of the Catalog Manager that was switched off or revoked
--   is switched on when they hold the Hotel Catalog today (they could not open the module otherwise). Product
--   catalogues stay closed to them, because that section is copied from what they held BEFORE this file ran.
--
-- NOBODY GAINS OR LOSES (proved at the foot; a difference aborts the migration)
--   Every person who is not an Administrator is read once, as the app reads them today:
--     product catalogues  = Catalog Manager `view`
--     Hotel Catalog       = Image Editor `view` AND `use_hotel_catalog`, then `make_catalog_pictures` and `approve`
--   and gets the same answers in the Catalog Manager, written as their own grants (the highest rule, so a team or
--   role rule cannot change the answer). The granter is whoever gave them an Image Editor or Catalog Manager grant;
--   where the access came from a team rule alone, the longest-standing active Administrator.
--   A team rule that opened the Hotel Catalog is therefore not carried as a team rule: someone who joins that team
--   later is given the Hotel Catalog by name.
--
-- THE FUNCTION: catalog_manager_can(action), the door of the five catalog_* tables and the catalog-photos bucket, now
--   also asks for use_product_catalogues. The Hotel Catalog has no row rules (its tables are closed to the browser and
--   its routes check each caller), so nothing else in the database changes.
--
-- ORDER OF RELEASE: apply this FIRST, then merge the pull request straight away. The app before the merge still reads
--   the Image Editor's rows (untouched here), so the Hotel Catalog keeps working. In between, a person newly given the
--   Catalog Manager on the old Access screen gets `view` without the new section and cannot read the product
--   catalogue until the merge; switch "Product catalogues" on for them afterwards.
--
-- NOT DONE HERE: the Image Editor's rows for use_hotel_catalog, make_catalog_pictures and approve stay. After the merge
--   nothing reads them (retired in src/lib/permissions/modules.ts).
--
-- ROLLBACK: revert the pull request first. Then put catalog_manager_can back as 20271091000000 wrote it, and:
--   delete from public.module_permission_actions mpa using public.permission_modules pm, public.permission_actions pa
--    where pm.id = mpa.module_id and pa.id = mpa.action_id and pm.module_key = 'catalog_manager'
--      and pa.action_key in ('use_product_catalogues', 'use_hotel_catalog', 'make_catalog_pictures', 'approve');
--   delete from public.role_permissions / employee_permission_overrides for the same module and four actions;
--   delete from public.permission_actions where action_key = 'use_product_catalogues';
--   (a `view` switched on above stays on; switch it off on the Access screen if it is not wanted.)

do $$
begin
  if not exists (select 1 from public.permission_modules where module_key = 'catalog_manager')
     or to_regprocedure('public.catalog_manager_can(text)') is null then
    raise exception 'DEPENDENCY MISSING: apply 20271091000000 (Catalog Manager) first';
  end if;
  if (select count(*) from public.permission_actions
       where action_key in ('view', 'approve', 'use_hotel_catalog', 'make_catalog_pictures')) <> 4 then
    raise exception 'DEPENDENCY MISSING: the Hotel Catalog actions (20270907000000, 20271061000000) must exist';
  end if;
  if exists (select 1 from public.permission_actions where action_key = 'use_product_catalogues') then
    raise exception 'ALREADY APPLIED: use_product_catalogues is already registered';
  end if;
end $$;

-- ── 1. What every person holds today, read before anything is written ────────────────────────────────────────
create temporary table catalog_carry on commit drop as
select u.id as user_id,
       public.resolve_permission(u.id, 'catalog_manager', 'view') as product,
       h.hotel,
       h.hotel and public.resolve_permission(u.id, 'image_editor', 'make_catalog_pictures') as make,
       h.hotel and public.resolve_permission(u.id, 'image_editor', 'approve') as approve,
       coalesce(
         (select o.granted_by
            from public.employee_permission_overrides o
            join public.permission_modules pm on pm.id = o.module_id and pm.module_key in ('image_editor', 'catalog_manager')
           where o.user_id = u.id and o.revoked_at is null
           order by (pm.module_key = 'image_editor') desc, o.granted_at desc
           limit 1),
         (select a.id from public.users a
           where a.role = 'admin' and a.is_active and not coalesce(a.is_deleted, false)
           order by a.created_at, a.id
           limit 1)
       ) as granter
from public.users u
cross join lateral (
  select public.resolve_permission(u.id, 'image_editor', 'view')
     and public.resolve_permission(u.id, 'image_editor', 'use_hotel_catalog') as hotel
) h
where u.role is distinct from 'admin';

do $$
begin
  if exists (select 1 from catalog_carry where (product or hotel) and granter is null) then
    raise exception 'NO GRANTER: there is no active Administrator to record as the granter of the copied access';
  end if;
end $$;

-- ── 2. The actions, their links (denied by default) and the Admin role's rows ─────────────────────────────────
insert into public.permission_actions (action_key, display_name, is_system)
values ('use_product_catalogues', 'Use Product Catalogues', false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa
  on pa.action_key in ('use_product_catalogues', 'use_hotel_catalog', 'make_catalog_pictures', 'approve')
where pm.module_key = 'catalog_manager'
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from public.permission_modules pm
join public.permission_actions pa
  on pa.action_key in ('use_product_catalogues', 'use_hotel_catalog', 'make_catalog_pictures', 'approve')
where pm.module_key = 'catalog_manager'
on conflict (role, module_id, action_id) do nothing;

-- ── 3. The same answers, as each person's own grants ─────────────────────────────────────────────────────────
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select c.user_id, pm.id, pa.id, true, c.granter, now()
from catalog_carry c
join public.permission_modules pm on pm.module_key = 'catalog_manager'
join public.permission_actions pa on
     (pa.action_key = 'use_product_catalogues' and c.product)
  or (pa.action_key = 'view' and c.hotel)
  or (pa.action_key = 'use_hotel_catalog' and c.hotel)
  or (pa.action_key = 'make_catalog_pictures' and c.make)
  or (pa.action_key = 'approve' and c.approve)
on conflict (user_id, module_id, action_id) do update
  set allowed = true, granted_by = excluded.granted_by, granted_at = excluded.granted_at, revoked_by = null, revoked_at = null
  where not public.employee_permission_overrides.allowed or public.employee_permission_overrides.revoked_at is not null;

-- ── 4. The product catalogue's door also asks for its section ────────────────────────────────────────────────
create or replace function public.catalog_manager_can(p_action text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.users u
    where u.id = auth.uid()
      and u.is_active
      and not coalesce(u.is_deleted, false)
      and (u.role = 'admin'
           or (public.resolve_permission(u.id, 'catalog_manager', 'view')
               and public.resolve_permission(u.id, 'catalog_manager', 'use_product_catalogues')
               and public.resolve_permission(u.id, 'catalog_manager', p_action)))
  );
$$;
revoke all on function public.catalog_manager_can(text) from public, anon;
grant execute on function public.catalog_manager_can(text) to authenticated;

-- ── Proof that it landed as written (runs on apply; a failure aborts the migration) ──────────────────────────
do $$
declare
  n integer;
begin
  select count(*) into n
    from public.module_permission_actions mpa
    join public.permission_modules pm on pm.id = mpa.module_id and pm.module_key = 'catalog_manager'
    join public.permission_actions pa on pa.id = mpa.action_id
      and pa.action_key in ('use_product_catalogues', 'use_hotel_catalog', 'make_catalog_pictures', 'approve')
    where mpa.default_allowed = false;
  if n <> 4 then raise exception 'catalog manager sections: four actions must be registered, denied by default (found %)', n; end if;

  select count(*) into n
    from public.role_permissions rp
    join public.permission_modules pm on pm.id = rp.module_id and pm.module_key = 'catalog_manager'
    where rp.role = 'admin' and rp.allowed;
  if n <> 7 then raise exception 'catalog manager sections: the Admin role must hold all seven actions (found %)', n; end if;

  -- Nobody gained or lost: each person's answers in the Catalog Manager are what they held before this file ran.
  select count(*) into n
    from catalog_carry c
    cross join lateral (
      select public.resolve_permission(c.user_id, 'catalog_manager', 'view') as door,
             public.resolve_permission(c.user_id, 'catalog_manager', 'use_hotel_catalog') as section
    ) now_
    where (now_.door and public.resolve_permission(c.user_id, 'catalog_manager', 'use_product_catalogues')) is distinct from c.product
       or (now_.door and now_.section) is distinct from c.hotel
       or (now_.door and now_.section and public.resolve_permission(c.user_id, 'catalog_manager', 'make_catalog_pictures')) is distinct from c.make
       or (now_.door and now_.section and public.resolve_permission(c.user_id, 'catalog_manager', 'approve')) is distinct from c.approve;
  if n <> 0 then raise exception 'catalog manager sections: % people would gain or lose access', n; end if;
end $$;

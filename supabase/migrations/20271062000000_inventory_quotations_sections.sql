-- Inventory and Quotations: one switch per section (owner, 24 Dec 2026, piece 2 of the Access page).
--
-- WHY
--   `view` opened everything in each module. Each section now has its own action, `view` staying the module's door:
--     inventory   use_stock           products, booking requests (ticks: create, edit, delete, approve)
--                 use_fabric_library  the Fabric Library (tick: manage_fabrics)
--                 use_fabric_stock    the stock rolls copied from the ERP
--     quotations  use_quotations      quotations and requests (ticks: create, edit, view_all, view_reports)
--                 use_fabric_stock    the same stock rolls, for salespeople without Inventory
--                 view_reports        the Reports page. A page switch only: the report counts quotations its reader may
--                                     already open, so the database has nothing more to refuse.
--
-- KIND: new rows (actions, links, a copy of what people hold today, so nobody gains or loses anything), one new
--   function, and rules made narrower. No table or column changes, no existing row changes.
--
-- WHERE THE RULE LIVES: inventory_actor() and quotation_actor() are the doors every function of the two modules goes
--   through, so the section is asked there once. The remaining direct checks and the row rules follow below. A function
--   changed by one line is changed from its LIVE text, and the migration aborts unless that line is there exactly once.
--
-- ROLLBACK: revert the pull request first (the app before it ignores the new rows). Then run the two replace blocks and
--   the policies the other way round, and:
--   drop function public.module_section_open(text, text);
--   delete from public.permission_actions where action_key in
--     ('use_stock', 'use_fabric_library', 'use_fabric_stock', 'use_quotations', 'view_reports');

-- ── 1. The actions, and a copy of what people hold today ─────────────────────────────────────────────────────
insert into public.permission_actions (action_key, display_name, is_system)
values
  ('use_stock',          'Use Stock',          false),
  ('use_fabric_library', 'Use Fabric Library', false),
  ('use_fabric_stock',   'Use Fabric Stock',   false),
  ('use_quotations',     'Use Quotations',     false),
  ('view_reports',       'View Reports',       false)
on conflict (action_key) do nothing;

create temporary table section_links (module_key text, action_key text) on commit drop;
insert into section_links values
  ('inventory', 'use_stock'), ('inventory', 'use_fabric_library'), ('inventory', 'use_fabric_stock'),
  ('quotations', 'use_quotations'), ('quotations', 'use_fabric_stock'), ('quotations', 'view_reports');

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from section_links l
join public.permission_modules pm on pm.module_key = l.module_key
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from section_links l
join public.permission_modules pm on pm.module_key = l.module_key
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (role, module_id, action_id) do nothing;

-- Same answer, same granter, same date as the person's `view`.
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select o.user_id, o.module_id, added.id, o.allowed, o.granted_by, o.granted_at
from public.employee_permission_overrides o
join public.permission_modules pm on pm.id = o.module_id
join public.permission_actions old on old.id = o.action_id and old.action_key = 'view'
join section_links l on l.module_key = pm.module_key
join public.permission_actions added on added.action_key = l.action_key
where o.revoked_at is null
on conflict (user_id, module_id, action_id) do nothing;

insert into public.department_permissions (department_id, module_id, action_id, allowed)
select d.department_id, d.module_id, added.id, d.allowed
from public.department_permissions d
join public.permission_modules pm on pm.id = d.module_id
join public.permission_actions old on old.id = d.action_id and old.action_key = 'view'
join section_links l on l.module_key = pm.module_key
join public.permission_actions added on added.action_key = l.action_key
on conflict (department_id, module_id, action_id) do nothing;

-- ── 2. One question: may the caller open this section? ───────────────────────────────────────────────────────
create or replace function public.module_section_open(p_module_key text, p_section_key text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $function$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin')
    or (public.resolve_permission(auth.uid(), p_module_key, 'view')
        and public.resolve_permission(auth.uid(), p_module_key, p_section_key));
$function$;
revoke all on function public.module_section_open(text, text) from public, anon;
grant execute on function public.module_section_open(text, text) to authenticated, service_role;

-- ── 3. The doors ─────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  c record;
  v_def text;
begin
  for c in
    select * from (values
      ('quotation_actor',            $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('quotation_for_pi',           $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('quotation_for_request',      $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('quotation_picture_mark_get', $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('quotation_payment_details',  $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('pricing_photo_facts_for',    $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('pricing_pool',               $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('pricing_standards_list',     $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('pricing_training_library',   $q$public.module_entry_open('quotations')$q$, $q$public.module_section_open('quotations', 'use_quotations')$q$),
      ('quotation_is_desk',          $q$public.resolve_permission(u.id, 'quotations', 'view') and$q$, $q$public.resolve_permission(u.id, 'quotations', 'view') and public.resolve_permission(u.id, 'quotations', 'use_quotations') and$q$),
      ('quotation_can_own',          $q$(public.resolve_permission(u.id, 'quotations', 'view')$q$, $q$(public.resolve_permission(u.id, 'quotations', 'view') and public.resolve_permission(u.id, 'quotations', 'use_quotations')$q$),
      ('inventory_actor',            $q$public.resolve_permission(p_uid, 'inventory', 'view')$q$, $q$(public.resolve_permission(p_uid, 'inventory', 'view') and public.resolve_permission(p_uid, 'inventory', 'use_stock'))$q$),
      ('inventory_booking_notify',   $q$public.resolve_permission(u.id, 'inventory', 'approve')$q$, $q$(public.resolve_permission(u.id, 'inventory', 'view') and public.resolve_permission(u.id, 'inventory', 'use_stock') and public.resolve_permission(u.id, 'inventory', 'approve'))$q$),
      ('fabric_can_manage',          $q$public.resolve_permission(u.id, 'inventory', 'manage_fabrics')$q$, $q$(public.resolve_permission(u.id, 'inventory', 'view') and public.resolve_permission(u.id, 'inventory', 'use_fabric_library') and public.resolve_permission(u.id, 'inventory', 'manage_fabrics'))$q$)
    ) as t (fn, was, now_is)
  loop
    -- `strict` also refuses a missing or an overloaded name.
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if (length(v_def) - length(replace(v_def, c.was, ''))) / length(c.was) <> 1 then
      raise exception 'sections: % no longer reads as expected; nothing was changed', c.fn;
    end if;
    execute replace(v_def, c.was, c.now_is);
  end loop;
end $$;

-- What the two modules' screens may show. Both answered "forbidden" to somebody outside the main section; they now say
-- "none of it", because that person may still be on a fabric page of the same module.
create or replace function public.inventory_my_access()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $function$
declare a record;
begin
  if public.module_entry_open('inventory') and not public.module_section_open('inventory', 'use_stock') then
    return jsonb_build_object('create', false, 'edit', false, 'delete', false, 'approve', false,
                              'manage_fabrics', public.fabric_can_manage());
  end if;
  select * into a from public.inventory_actor();
  return jsonb_build_object('create', a.p_create, 'edit', a.p_edit, 'delete', a.p_delete, 'approve', a.p_approve,
                            'manage_fabrics', public.fabric_can_manage());
end;
$function$;

create or replace function public.quotation_my_access()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $function$
declare a record;
begin
  if public.module_entry_open('quotations') and not public.module_section_open('quotations', 'use_quotations') then
    return jsonb_build_object('create', false, 'edit', false, 'view_all', false, 'admin', false);
  end if;
  select * into a from public.quotation_actor();
  return jsonb_build_object('create', a.p_create, 'edit', a.p_edit, 'view_all', a.p_view_all, 'admin', a.p_admin);
end $function$;

-- ── 4. The row rules ─────────────────────────────────────────────────────────────────────────────────────────
-- `(select …)` asks once per query, not once per row.
alter policy inventory_items_module_entry_gate on public.inventory_items
  using ((select public.module_section_open('inventory', 'use_stock')))
  with check ((select public.module_section_open('inventory', 'use_stock')));
alter policy inventory_images_module_entry_gate on public.inventory_images
  using ((select public.module_section_open('inventory', 'use_stock')))
  with check ((select public.module_section_open('inventory', 'use_stock')));
alter policy inventory_bookings_module_entry_gate on public.inventory_bookings
  using ((select public.module_section_open('inventory', 'use_stock')))
  with check ((select public.module_section_open('inventory', 'use_stock')));
alter policy inventory_events_module_entry_gate on public.inventory_events
  using ((select public.module_section_open('inventory', 'use_stock')))
  with check ((select public.module_section_open('inventory', 'use_stock')));

-- Fabric Stock prints the library's rate beside a roll, and the quotation builder picks from both, so those three
-- sections read the library too. Shades follow their catalog.
alter policy fabric_catalogs_select on public.fabric_catalogs
  using (deleted_at is null
    and ((select public.module_section_open('inventory', 'use_fabric_library'))
      or (select public.module_section_open('inventory', 'use_fabric_stock'))
      or (select public.module_section_open('quotations', 'use_quotations'))
      or (select public.module_section_open('quotations', 'use_fabric_stock')))
    and (shown_to_sales or (select public.fabric_can_manage())));
alter policy fabric_stock_items_select on public.fabric_stock_items
  using ((select public.module_section_open('inventory', 'use_fabric_stock'))
    or (select public.module_section_open('quotations', 'use_quotations'))
    or (select public.module_section_open('quotations', 'use_fabric_stock')));
alter policy fabric_stock_syncs_select on public.fabric_stock_syncs
  using ((select public.module_section_open('inventory', 'use_fabric_stock')));
alter policy quotation_originals_select on storage.objects
  using (bucket_id = 'quotation-originals' and (select public.module_section_open('quotations', 'use_quotations')));

-- ── 5. Proof that it landed as written (runs on apply; a failure aborts the migration) ───────────────────────
do $$
declare
  n integer;
begin
  select count(*) into n
    from section_links l
    join public.permission_modules pm on pm.module_key = l.module_key
    join public.permission_actions pa on pa.action_key = l.action_key
    join public.module_permission_actions mpa on mpa.module_id = pm.id and mpa.action_id = pa.id and mpa.default_allowed = false;
  if n <> 6 then raise exception 'sections: six actions must be registered, denied by default (found %)', n; end if;

  -- Nobody gained or lost: for every person, each section answers exactly what `view` answers.
  select count(*) into n
    from public.users u cross join section_links l
    where public.resolve_permission(u.id, l.module_key, 'view')
      is distinct from public.resolve_permission(u.id, l.module_key, l.action_key);
  if n <> 0 then raise exception 'sections: % answers differ from what people hold today', n; end if;

  if has_function_privilege('anon', 'public.module_section_open(text, text)', 'execute') then
    raise exception 'sections: a signed-out visitor must not be able to ask';
  end if;
end $$;

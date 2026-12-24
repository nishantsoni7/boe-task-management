-- Order Management: one switch per section (owner, 24 Dec 2026, piece 3 of the Access page).
--
-- WHY
--   `view` opened everything in the module. It stays the module's door, and each section now has its own action:
--     use_orders              Dashboard, Confirmed Orders, PI Drafts, My pod (every other Orders action sits under it)
--     view_dispatch_plan      the Dispatch plan (exists; plan_dispatch sits under it)
--     view_sales_performance  Sales performance (exists)
--     use_bdpi                the old orders kept as BDPI; edit_bdpi adds and changes them
--     train_customize_image   Customize image training (exists)
--   The BDPI pages used to follow the Payment plan's two actions.
--
-- KIND: new rows (three actions, links, a copy of what people hold today, so nobody gains or loses anything) and rules
--   made narrower. No table or column changes, no existing row changes.
--
-- WHERE THE RULE LIVES: every function and row rule of "Orders and PIs" asked module_entry_open('orders'). They now ask
--   module_section_open('orders', 'use_orders') (20271062000000). The other four sections keep the module's door plus
--   their own action, which they already asked. Everything is changed from its LIVE text, and the migration aborts unless
--   that text is what it was written against. In the row rules the question sits in (select ...), so it is asked once per
--   query instead of once per row.
--
-- ROLLBACK: revert the pull request first (the app before it ignores the new rows). Then run blocks 2 and 3 the other way
--   round, and:
--   delete from public.permission_actions where action_key in ('use_orders', 'use_bdpi', 'edit_bdpi');

-- ── 1. The actions, and a copy of what people hold today ─────────────────────────────────────────────────────
insert into public.permission_actions (action_key, display_name, is_system)
values
  ('use_orders', 'Use Orders and PIs', false),
  ('use_bdpi',   'View Sample BDPI',   false),
  ('edit_bdpi',  'Edit Sample BDPI',   false)
on conflict (action_key) do nothing;

create temporary table section_links (action_key text, copied_from text) on commit drop;
insert into section_links values
  ('use_orders', 'view'), ('use_bdpi', 'view_payment_plan'), ('edit_bdpi', 'edit_payment_plan');

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from section_links l
join public.permission_modules pm on pm.module_key = 'orders'
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from section_links l
join public.permission_modules pm on pm.module_key = 'orders'
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (role, module_id, action_id) do nothing;

-- Same answer, same granter, same date as the action it is copied from.
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select o.user_id, o.module_id, added.id, o.allowed, o.granted_by, o.granted_at
from public.employee_permission_overrides o
join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'orders'
join public.permission_actions old on old.id = o.action_id
join section_links l on l.copied_from = old.action_key
join public.permission_actions added on added.action_key = l.action_key
where o.revoked_at is null
on conflict (user_id, module_id, action_id) do nothing;

insert into public.department_permissions (department_id, module_id, action_id, allowed)
select d.department_id, d.module_id, added.id, d.allowed
from public.department_permissions d
join public.permission_modules pm on pm.id = d.module_id and pm.module_key = 'orders'
join public.permission_actions old on old.id = d.action_id
join section_links l on l.copied_from = old.action_key
join public.permission_actions added on added.action_key = l.action_key
on conflict (department_id, module_id, action_id) do nothing;

-- ── 2. The functions ─────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  c record;
  v_def text;
begin
  for c in
    select fn, $q$module_entry_open('orders')$q$ as was, $q$module_section_open('orders', 'use_orders')$q$ as now_is
    from unnest(array[
      'can_read_payment_as_participant', 'my_flagged_pis', 'my_returned_pis', 'operations_orders_dashboard',
      'order_payment_plan_assert', 'orders_dashboard_summary', 'can_read_order_detail',
      'can_edit_order_submission_fabric_finish', 'can_view_order_submission_fabric_finish', 'can_view_order_unscoped',
      'order_pod_juniors', 'order_pod_peers', 'order_pod_context', 'salesperson_orders_dashboard',
      'order_dispatch_assert']) fn
    union all
    -- These two answer for a named person, not for the caller.
    select fn, $q$public.resolve_permission(u.id, 'orders', 'view'))$q$,
      $q$(public.resolve_permission(u.id, 'orders', 'view') and public.resolve_permission(u.id, 'orders', 'use_orders')))$q$
    from unnest(array['operations_reviewer_can_open_order', 'operations_reviewer_covers_all_orders']) fn
    union all
    select 'bdpi_payment_plan_assert', $q$'view_payment_plan'$q$, $q$'use_bdpi'$q$
    union all
    select 'bdpi_payment_plan_assert', $q$'edit_payment_plan'$q$, $q$'edit_bdpi'$q$
  loop
    -- `strict` also refuses a missing or an overloaded name.
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if (length(v_def) - length(replace(v_def, c.was, ''))) / length(c.was) <> 1 then
      raise exception 'orders sections: % no longer reads as expected; nothing was changed', c.fn;
    end if;
    execute replace(v_def, c.was, c.now_is);
  end loop;
end $$;

-- ── 3. The row rules ─────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  p record;
  n integer := 0;
  c_was constant text := $q$module_entry_open('orders'::text)$q$;
  c_now constant text := $q$(select public.module_section_open('orders', 'use_orders'))$q$;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where position(c_was in coalesce(qual, '') || coalesce(with_check, '')) > 0
  loop
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
      || coalesce(' using (' || replace(p.qual, c_was, c_now) || ')', '')
      || coalesce(' with check (' || replace(p.with_check, c_was, c_now) || ')', '');
    n := n + 1;
  end loop;
  if n <> 39 then
    raise exception 'orders sections: % row rules asked for the module, 39 expected; nothing was changed', n;
  end if;
end $$;

-- ── 4. Proof that it landed as written (runs on apply; a failure aborts the migration) ───────────────────────
do $$
declare
  n integer;
begin
  select count(*) into n
    from section_links l
    join public.permission_modules pm on pm.module_key = 'orders'
    join public.permission_actions pa on pa.action_key = l.action_key
    join public.module_permission_actions mpa on mpa.module_id = pm.id and mpa.action_id = pa.id and mpa.default_allowed = false;
  if n <> 3 then raise exception 'orders sections: three actions must be registered, denied by default (found %)', n; end if;

  -- Nobody gained or lost: for every person, each new action answers exactly what it was copied from. Administrators
  -- are left out: every door opens for the role itself, and the Payment plan never had a stored answer for them.
  select count(*) into n
    from public.users u cross join section_links l
    where u.role <> 'admin' and public.resolve_permission(u.id, 'orders', l.action_key)
      is distinct from public.resolve_permission(u.id, 'orders', l.copied_from);
  if n <> 0 then raise exception 'orders sections: % answers differ from what people hold today', n; end if;
end $$;

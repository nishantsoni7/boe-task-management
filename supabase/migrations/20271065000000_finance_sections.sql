-- Finance: one switch per section (owner, 24 Dec 2026, the last piece of the Access page).
--
-- WHY
--   `view` opened everything in the module. It stays the module's door, and each section now has its own action:
--     use_payments       Payment Requests and Confirmed Payments (create, approve, view_all, allocate, allocate_correct,
--                        verify_own_payment, manage and delete sit under it)
--     use_expenses       Expenses: add_expense, view_all_expenses (exists) and manage_expenses sit under it
--     reconcile          Bank statements (exists; still needs view_all, because matching shows the payments)
--     reimburse          Reimbursements (exists; now needs view_all_expenses instead of view_all)
--     use_cash_journeys  Cash journeys; view_all_cash sits under it. Replaces hide_cash_journeys, which nothing reads now
--     founder_payouts    Founders' payouts (exists; still no administrator branch)
--   `create` and `manage` covered payments AND expenses, `view_all` covered payments, expenses and cash. They now mean
--   payments only.
--
-- KIND: new rows (six actions, links, a copy of what people hold today, so nobody gains or loses anything) and rules
--   made narrower. No table or column changes, no existing row changes.
--
-- WHERE THE RULE LIVES: functions and row rules ask module_section_open('finance', <section>) (20271062000000). Bank
--   statements and Founders' payouts keep the module's door plus their own action. Everything is changed from its LIVE
--   text, and the migration aborts unless that text is what it was written against.
--   Unfinished expense captures and reimbursement batches of other people are read with `reimburse`: with
--   view_all_expenses a person who only reads expenses would have gained them.
--   Untouched on purpose: accepting, disputing and handing over cash ask for no module, so somebody handed cash can always
--   answer; and a payment on an Order or PI stays readable through that Order or PI.
--
-- ROLLBACK: revert the pull request first (the app before it ignores the new rows). Then run blocks 2 and 3 the other way
--   round, recreate the dropped policy:
--     create policy expenses_view_all_select on public.expenses for select to authenticated
--       using (public.actor_has_permission('finance', 'view_all'));
--   and: delete from public.permission_actions where action_key in
--     ('use_payments', 'use_expenses', 'use_cash_journeys', 'add_expense', 'manage_expenses', 'view_all_cash');
--   and the view_all_expenses overrides of people who hold view_all.

-- ── 1. The actions, and a copy of what people hold today ─────────────────────────────────────────────────────
create temporary table section_links (action_key text, display_name text, copied_from text) on commit drop;
insert into section_links values
  ('use_payments',      'Use Payments',              'view'),
  ('use_expenses',      'Use Expenses',              'view'),
  ('use_cash_journeys', 'Use Cash Journeys',         'view'),
  ('add_expense',       'Add Expenses',              'create'),
  ('manage_expenses',   'Manage All Expenses',       'manage'),
  ('view_all_cash',     'View All Cash',             'view_all'),
  ('view_all_expenses', 'View All Expenses',         'view_all');

-- What every person must answer afterwards, taken before anything changes.
create temporary table answers_before on commit drop as
select u.id as user_id, l.action_key,
  case l.action_key
    when 'use_cash_journeys' then public.resolve_permission(u.id, 'finance', 'view')
      and not public.resolve_permission(u.id, 'finance', 'hide_cash_journeys')
    when 'view_all_expenses' then public.resolve_permission(u.id, 'finance', 'view_all')
      or public.resolve_permission(u.id, 'finance', 'view_all_expenses')
    else public.resolve_permission(u.id, 'finance', l.copied_from)
  end as allowed
from public.users u cross join section_links l
where u.role <> 'admin';

insert into public.permission_actions (action_key, display_name, is_system)
select action_key, display_name, false from section_links
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from section_links l
join public.permission_modules pm on pm.module_key = 'finance'
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (module_id, action_id) do nothing;

insert into public.role_permissions (role, module_id, action_id, allowed)
select 'admin', pm.id, pa.id, true
from section_links l
join public.permission_modules pm on pm.module_key = 'finance'
join public.permission_actions pa on pa.action_key = l.action_key
on conflict (role, module_id, action_id) do nothing;

-- Same answer, same granter, same date as the action it is copied from. Finance is granted per person only (no
-- department or role row); block 4 aborts if that ever stops being true.
insert into public.employee_permission_overrides (user_id, module_id, action_id, allowed, granted_by, granted_at)
select o.user_id, o.module_id, added.id,
  o.allowed and not (l.action_key = 'use_cash_journeys' and public.resolve_permission(o.user_id, 'finance', 'hide_cash_journeys')),
  o.granted_by, o.granted_at
from public.employee_permission_overrides o
join public.permission_modules pm on pm.id = o.module_id and pm.module_key = 'finance'
join public.permission_actions old on old.id = o.action_id
join section_links l on l.copied_from = old.action_key
join public.permission_actions added on added.action_key = l.action_key
where o.revoked_at is null
on conflict (user_id, module_id, action_id) do nothing;

-- ── 2. The functions ─────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  c record;
  v_def text;
  c_entry constant text := $q$module_entry_open('finance')$q$;
begin
  for c in
    select fn, c_entry as was, $q$module_section_open('finance', 'use_payments')$q$ as now_is,
      case when fn = 'assert_finance_payment_door' then 2 else 1 end as times
    from unnest(array[
      'append_payment_custody_events', 'assert_finance_payment_door', 'can_open_payment_proof', 'can_verify_pi_finance',
      'complete_allocation_status', 'correct_legacy_order_client', 'edit_payment_request_base',
      'finance_cash_payment_readable', 'finance_order_confirmed_totals', 'finance_payment_cash_locks', 'order_search_text',
      'payment_allocation_ledger_for_correction', 'received_payment_allocation_targets',
      'record_payment_with_allocations_base', 'submit_payment_request_core', 'verify_payment_bank_check_pending']) fn
    union all
    select fn, c_entry, $q$module_section_open('finance', 'use_expenses')$q$, 1
    from unnest(array['can_add_expense_bill', 'can_attach_expense_bill', 'can_view_expense', 'finalize_expense_draft',
      'can_record_expense_reimbursement']) fn
    union all
    select fn, c_entry, $q$module_section_open('finance', 'use_cash_journeys')$q$, 1
    from unnest(array['finance_cash_balances', 'finance_cash_sees_all', 'finance_handover_list']) fn
    union all
    select fn, $q$'finance', 'view_all')$q$, $q$'finance', 'view_all_cash')$q$, 1
    from unnest(array['finance_cash_balances', 'finance_cash_sees_all', 'finance_handover_list']) fn
    union all
    select fn, $q$'finance', 'view_all')$q$, $q$'finance', 'view_all_expenses')$q$, 1
    from unnest(array['can_view_expense', 'can_record_expense_reimbursement']) fn
    union all
    select fn, $q$'finance', 'manage')$q$, $q$'finance', 'manage_expenses')$q$, 1
    from unnest(array['can_attach_expense_bill', 'expenses_guard_reimbursement', 'finalize_expense_draft']) fn
    union all
    select 'finalize_expense_draft', $q$'finance', 'create')$q$, $q$'finance', 'add_expense')$q$, 1
  loop
    -- `strict` also refuses a missing or an overloaded name.
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = c.fn;
    if (length(v_def) - length(replace(v_def, c.was, ''))) / length(c.was) <> c.times then
      raise exception 'finance sections: % no longer reads as expected (%); nothing was changed', c.fn, c.was;
    end if;
    execute replace(v_def, c.was, c.now_is);
  end loop;
end $$;

-- ── 3. The row rules ─────────────────────────────────────────────────────────────────────────────────────────
-- Two rules now ask the same question of an expense; the one written for view_all_expenses stays.
drop policy expenses_view_all_select on public.expenses;

do $$
declare
  p record;
  c record;
  v_using text;
  v_check text;
  n integer := 0;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check,
      case
        when tablename in ('finance_payment_requests', 'finance_payment_request_activity_log', 'payment_proof_attachments') then 'use_payments'
        when tablename in ('finance_cash_handovers', 'finance_cash_balance_entries') then 'use_cash_journeys'
        else 'use_expenses'
      end as section
    from pg_policies
    where schemaname = 'public'
      and tablename in ('finance_payment_requests', 'finance_payment_request_activity_log', 'payment_proof_attachments',
        'finance_cash_handovers', 'finance_cash_balance_entries', 'expenses', 'expense_drafts', 'expense_categories',
        'expense_bill_attachments', 'expense_reimbursements', 'expense_reimbursement_items')
  loop
    v_using := p.qual;
    v_check := p.with_check;
    for c in
      -- Asked once per query, not once per row.
      select $q$module_entry_open('finance'::text)$q$ as was,
        format($q$(select public.module_section_open('finance', %L))$q$, p.section) as now_is
      union all
      select format($q$'finance'::text, %L::text$q$, x.was), format($q$'finance'::text, %L::text$q$, x.now_is)
      from (values ('use_expenses', 'create', 'add_expense'), ('use_expenses', 'manage', 'manage_expenses'),
        ('use_expenses', 'view_all', 'reimburse'), ('use_cash_journeys', 'view_all', 'view_all_cash')) x(section, was, now_is)
      where x.section = p.section
    loop
      v_using := replace(v_using, c.was, c.now_is);
      v_check := replace(v_check, c.was, c.now_is);
    end loop;
    if v_using is distinct from p.qual or v_check is distinct from p.with_check then
      execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
        || coalesce(' using (' || v_using || ')', '') || coalesce(' with check (' || v_check || ')', '');
      n := n + 1;
    end if;
  end loop;
  if n <> 19 then
    raise exception 'finance sections: % row rules changed, 19 expected; nothing was changed', n;
  end if;
end $$;

-- ── 4. Proof that it landed as written (runs on apply; a failure aborts the migration) ───────────────────────
do $$
declare
  n integer;
begin
  select count(*) into n
    from section_links l
    join public.permission_modules pm on pm.module_key = 'finance'
    join public.permission_actions pa on pa.action_key = l.action_key
    join public.module_permission_actions mpa on mpa.module_id = pm.id and mpa.action_id = pa.id and mpa.default_allowed = false;
  if n <> 7 then raise exception 'finance sections: seven actions must be registered, denied by default (found %)', n; end if;

  -- Nobody gained or lost. Administrators are left out: every door opens for the role itself.
  select count(*) into n from answers_before b
    where public.resolve_permission(b.user_id, 'finance', b.action_key) is distinct from b.allowed;
  if n <> 0 then raise exception 'finance sections: % answers differ from what people hold today', n; end if;

  -- Reading other people's captures and reimbursement batches moved from view_all to reimburse.
  select count(*) into n from public.users u
    where u.role <> 'admin' and public.resolve_permission(u.id, 'finance', 'view_all')
      is distinct from public.resolve_permission(u.id, 'finance', 'reimburse');
  if n <> 0 then raise exception 'finance sections: % people hold only one of view_all and reimburse', n; end if;
end $$;

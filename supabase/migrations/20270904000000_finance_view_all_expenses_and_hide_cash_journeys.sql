-- Finance: two per-person options, both deny-by-default.
--
-- WHY (owner, 1 Dec 2026)
--   1. One person must be able to READ every expense in the company, and view and
--      download each bill, without also seeing every payment. The only company-wide
--      read that existed was finance.view_all, which opens every payment, request
--      and cash total as well.
--   2. Cash journeys is drawn for everybody who can open Finance. One person has
--      nothing to do with company cash and must not see it.
--
-- WHAT THIS DOES
--   1. Registers finance.view_all_expenses ("View All Expenses") and
--      finance.hide_cash_journeys ("Hide Cash Journeys"). Both default_allowed =
--      false, so nobody holds either until Control Center ticks it for a named
--      person. Nothing is granted here.
--   2. view_all_expenses: ONE new SELECT policy on public.expenses, and
--      can_view_expense() re-emitted with one more OR. That function is what the
--      private expense-bills bucket asks, so a holder can also View and Download
--      every bill. Bill rows, reimbursement items and the per-expense reimbursement
--      receipts already follow the expenses policies / can_view_expense(), so they
--      widen by themselves and by exactly the same set.
--   3. hide_cash_journeys is a RESTRICTION read only by the app (it hides the
--      sidebar entry, the page and the Hand over cash button). No database function
--      asks for it, and none needs to: a person without view_all, a cash custodian
--      role or a handover can only ever read their own cash rows.
--
-- WHAT THIS DELIBERATELY DOES NOT DO
--   * No UPDATE, INSERT or DELETE policy names view_all_expenses (asserted below),
--     so a holder can edit or delete only what they wrote themselves, exactly as
--     before. finance.manage still alone corrects or deletes other people's.
--   * Payments, allocations, bank lines, cash totals and reimbursement BATCHES stay
--     behind view_all / reimburse. Expense drafts (the "Needs Details" inbox) stay
--     with their author, view_all and admin.
--   * It does not change what any existing holder of view_all sees.
--
-- ROLLBACK
--   Drop policy expenses_view_all_expenses_select, and re-run the body of
--   can_view_expense() from 20270205120000 (author, payer, view_all). The two
--   permission rows may stay; a stored grant then reads nothing.

do $dep$
begin
  if to_regprocedure('public.actor_has_permission(text, text)') is null then
    raise exception 'DEPENDENCY MISSING: public.actor_has_permission(text, text)';
  end if;
  if to_regprocedure('public.actor_has_module_permission(text, text)') is null then
    raise exception 'DEPENDENCY MISSING: public.actor_has_module_permission(text, text)';
  end if;
  if to_regprocedure('public.module_entry_open(text)') is null then
    raise exception 'DEPENDENCY MISSING: public.module_entry_open(text)';
  end if;
  if to_regprocedure('public.can_view_expense(uuid)') is null then
    raise exception 'DEPENDENCY MISSING: public.can_view_expense(uuid) (20270205120000)';
  end if;
  if to_regclass('public.expenses') is null then
    raise exception 'DEPENDENCY MISSING: public.expenses (20261220000000)';
  end if;
  if not exists (select 1 from public.permission_modules where module_key = 'finance') then
    raise exception 'DEPENDENCY MISSING: permission module finance';
  end if;
end $dep$;


-- ═══ §1. The two actions ════════════════════════════════════════════════════

insert into public.permission_actions (action_key, display_name, is_system)
values
  ('view_all_expenses',   'View All Expenses',   false),
  ('hide_cash_journeys',  'Hide Cash Journeys',  false)
on conflict (action_key) do nothing;

insert into public.module_permission_actions (module_id, action_id, default_allowed)
select pm.id, pa.id, false
from public.permission_modules pm
join public.permission_actions pa on pa.action_key in ('view_all_expenses', 'hide_cash_journeys')
where pm.module_key = 'finance'
on conflict (module_id, action_id) do nothing;


-- ═══ §2. Read every expense (and so every bill) ════════════════════════════

drop policy if exists expenses_view_all_expenses_select on public.expenses;
create policy expenses_view_all_expenses_select
  on public.expenses
  for select to authenticated
  using (public.actor_has_permission('finance', 'view_all_expenses'));

-- Who may see an expense, as one function the bills bucket can ask. Identical to
-- 20270205120000 except for the last OR.
create or replace function public.can_view_expense(p_expense_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select auth.uid() is not null
     and public.module_entry_open('finance')
     and exists (
       select 1 from public.expenses e
        where e.id = p_expense_id
          and (e.created_by = auth.uid()
               or e.paid_by = auth.uid()
               or public.actor_has_module_permission('finance', 'view_all')
               or public.actor_has_permission('finance', 'view_all_expenses'))
     );
$fn$;
revoke all on function public.can_view_expense(uuid) from public, anon;
grant execute on function public.can_view_expense(uuid) to authenticated;


-- ═══ §3. Self-assertion (runs on apply) ═════════════════════════════════════

do $assert$
declare
  v_body text := pg_get_functiondef('public.can_view_expense(uuid)'::regprocedure);
begin
  if v_body not like '%''view_all_expenses''%' or v_body not like '%''view_all''%'
     or v_body not like '%created_by%' or v_body not like '%paid_by%' then
    raise exception 'ASSERT: can_view_expense() must still allow author, payer and view_all, and now view_all_expenses';
  end if;
  if has_function_privilege('anon', 'public.can_view_expense(uuid)', 'execute') then
    raise exception 'ASSERT: anon must not execute can_view_expense()';
  end if;

  if (
    select count(*)
      from public.module_permission_actions mpa
      join public.permission_actions pa on pa.id = mpa.action_id
      join public.permission_modules pm on pm.id = mpa.module_id
     where pm.module_key = 'finance'
       and pa.action_key in ('view_all_expenses', 'hide_cash_journeys')
       and mpa.default_allowed = false
  ) <> 2 then
    raise exception 'ASSERT: both new Finance actions must be registered and deny-by-default';
  end if;

  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'expenses'
       and policyname = 'expenses_view_all_expenses_select' and cmd = 'SELECT'
  ) then
    raise exception 'ASSERT: expenses_view_all_expenses_select must exist and be a SELECT policy';
  end if;

  -- Read only, by construction: no write policy anywhere may name the new action.
  if exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
       and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) like '%view_all_expenses%'
  ) then
    raise exception 'ASSERT: no write policy may depend on view_all_expenses';
  end if;
end $assert$;

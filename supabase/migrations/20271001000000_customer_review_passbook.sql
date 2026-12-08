-- Review Workflow: the review passbook and the month report (2026-12-08).
--
-- ONE READ-ONLY FUNCTION. No table, column, row, policy, trigger or grant on any table changes.
--
--   customer_review_passbook(p_employee uuid default null)   authenticated
--
-- It answers, for every custom review, the dates that decide it (posted on Google, sent, approved,
-- rejected), its status (on hold included), and the BOE Credits ledger rows of the same people, so the
-- screen can show where each review's credit went: which salary, still in the wallet, or taken back.
--
-- WHO SEES WHAT
--   * An active user with customer_review_requests.verify: everyone, or one person with p_employee.
--   * Any other active user: themselves only. p_employee naming somebody else is refused.
--   Credits only; no rupee amount is returned.
--
-- Salary use is stored as one lump per person per payroll month (boe_credit_payroll_applications), not
-- per review, so the screen works out which review's credits a salary used, oldest credits first
-- (src/lib/customerReviews/passbook.ts). The function returns the ledger as it is and decides nothing.
--
-- ROLLBACK
--   drop function if exists public.customer_review_passbook(uuid);

create or replace function public.customer_review_passbook(p_employee uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := auth.uid();
  v_verify boolean;
  v_scope  uuid[];
begin
  if v_uid is null or not exists (
    select 1 from public.users u where u.id = v_uid and u.is_active and coalesce(u.is_deleted, false) = false
  ) then
    raise exception 'CUSTOMER_REVIEW_PASSBOOK_UNAUTHORIZED: Sign in to continue' using errcode = '42501';
  end if;

  v_verify := public.resolve_permission(v_uid, 'customer_review_requests', 'verify');
  if not v_verify and p_employee is not null and p_employee <> v_uid then
    raise exception 'CUSTOMER_REVIEW_PASSBOOK_UNAUTHORIZED: You can see only your own reviews' using errcode = '42501';
  end if;

  -- The people in scope: one person, or (a reviewer, no filter) everyone with a review or a credit row.
  if not v_verify then
    v_scope := array[v_uid];
  elsif p_employee is not null then
    v_scope := array[p_employee];
  else
    select coalesce(array_agg(distinct x.id), '{}') into v_scope
      from (
        select s.submitted_by as id from public.customer_review_custom_submissions s
        union
        select t.employee_id from public.boe_credit_transactions t
      ) x;
  end if;

  return jsonb_build_object(
    'scope', case when v_verify then 'all' else 'self' end,
    'today', (now() at time zone 'Asia/Kolkata')::date,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(trim(u.full_name), ''), 'Unnamed')) order by u.full_name)
        from public.users u where u.id = any(v_scope)
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id,
               'ref', s.submission_ref,
               'employee_id', s.submitted_by,
               'review_type', s.review_type,
               'published_on', s.published_on,
               'submitted_at', s.submitted_at,
               'status', s.status,
               'deleted_at', s.deleted_at,
               'hold_started_at', s.hold_started_at,
               'hold_check_count', s.hold_check_count,
               'hold_next_check_at', s.hold_next_check_at,
               'credits_awarded', s.credits_awarded,
               'rejection_reason', s.rejection_reason,
               'approved_at', (select max(e.created_at) from public.customer_review_custom_submission_events e
                                where e.submission_id = s.id and e.event_type = 'approved'),
               'rejected_at', (select max(e.created_at) from public.customer_review_custom_submission_events e
                                where e.submission_id = s.id and e.event_type = 'rejected')
             ) order by s.submitted_at)
        from public.customer_review_custom_submissions s
       where s.submitted_by = any(v_scope)
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id,
               'employee_id', t.employee_id,
               'transaction_type', t.transaction_type,
               'credits', t.credits,
               'source_type', t.source_type,
               'source_id', t.source_id,
               'payroll_period_id', t.payroll_period_id,
               'created_at', t.created_at
             ) order by t.created_at, t.credits desc, t.id)
        from public.boe_credit_transactions t
       where t.employee_id = any(v_scope)
    ), '[]'::jsonb),
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'month', p.payroll_month, 'year', p.payroll_year))
        from public.payroll_periods p
       where p.id in (select t.payroll_period_id from public.boe_credit_transactions t
                       where t.employee_id = any(v_scope) and t.payroll_period_id is not null)
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.customer_review_passbook(uuid) from public, anon;
grant  execute on function public.customer_review_passbook(uuid) to authenticated;

comment on function public.customer_review_passbook(uuid) is
  'Review passbook: reviews with their dates and status, plus the BOE Credits ledger of the same people. Verify: everyone; others: themselves. Read only. 20271001000000.';

-- Assertions
do $$
begin
  if not has_function_privilege('authenticated', 'public.customer_review_passbook(uuid)', 'EXECUTE') then
    raise exception 'CUSTOMER_REVIEW_PASSBOOK: authenticated must be able to call it';
  end if;
  if has_function_privilege('anon', 'public.customer_review_passbook(uuid)', 'EXECUTE') then
    raise exception 'CUSTOMER_REVIEW_PASSBOOK: anon must not call it';
  end if;
  if (select provolatile from pg_proc where oid = 'public.customer_review_passbook(uuid)'::regprocedure) <> 's' then
    raise exception 'CUSTOMER_REVIEW_PASSBOOK: it must be STABLE (read only)';
  end if;
end $$;

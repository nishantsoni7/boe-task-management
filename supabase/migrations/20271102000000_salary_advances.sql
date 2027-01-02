-- 20271102000000_salary_advances.sql
--
-- Salary advances recovered in monthly EMIs (owner, 2 Jan 2027, "Yes, build it").
--
-- An EMI is an ordinary salary adjustment: a payroll_pending_adjustments row (deduction, advance_recovery) for one salary month,
-- with advance_id saying which advance it repays. The engine, the payslip and the salary report read those rows already, so no
-- calculation changes. Recovered and balance are worked out from the EMI rows and never stored.
--
-- Three functions, because each writes several rows that must land together. Server only: the routes check the admin first.
-- A message raised here (P0001) is written for the admin and shown as it is.
--
-- No existing row is changed. APPLY BEFORE the code: the payslip selects advance_id.
--
-- ROLLBACK (loses the record of the advances; EMIs already deducted stay as plain advance recoveries):
--   drop function public.create_salary_advance(uuid, numeric, integer, integer, integer, date, text, uuid);
--   drop function public.skip_salary_advance_emi(uuid);
--   drop function public.cancel_salary_advance(uuid, uuid);
--   alter table public.payroll_pending_adjustments drop column advance_id;
--   drop table public.salary_advances;

create table public.salary_advances (
  id           uuid          primary key default gen_random_uuid(),
  employee_id  uuid          not null references public.users(id),
  amount       numeric(10,2) not null check (amount >= 1 and amount = trunc(amount)),
  given_on     date          not null,
  reason       text          not null check (reason ~ '\S'),
  created_by   uuid          not null references public.users(id),
  created_at   timestamptz   not null default now()
);

create index salary_advances_employee_idx on public.salary_advances (employee_id);

-- Read and written only by the admin routes, on the service role. No policy: nobody reaches it from a browser.
alter table public.salary_advances enable row level security;
revoke all on public.salary_advances from public, anon, authenticated;
grant select, insert, update, delete on public.salary_advances to service_role;

alter table public.payroll_pending_adjustments
  add column advance_id uuid references public.salary_advances(id);

alter table public.payroll_pending_adjustments
  add constraint payroll_pending_adjustments_advance_check check (
    advance_id is null
    or (adjustment_type = 'deduction'
        and adjustment_category is not distinct from 'advance_recovery'
        and payroll_month is not null
        and payroll_year is not null)
  );

-- One EMI of an advance per salary month.
create unique index payroll_pending_adjustments_advance_month_key
  on public.payroll_pending_adjustments (advance_id, payroll_year, payroll_month)
  where advance_id is not null and status <> 'cancelled';


-- Months are compared as year * 12 + month - 1.
create function public.create_salary_advance(
  p_employee_id uuid, p_amount numeric, p_emi_count integer, p_first_year integer, p_first_month integer,
  p_given_on date, p_reason text, p_actor uuid
) returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_id    uuid;
  v_first integer := p_first_year * 12 + p_first_month - 1;
  v_emi   numeric;
begin
  if p_amount is null or p_amount < 1 or p_amount <> trunc(p_amount) then
    raise exception 'Enter the amount in whole rupees.';
  end if;
  if p_emi_count is null or p_emi_count < 1 or p_emi_count > 24 or p_emi_count > p_amount then
    raise exception 'The number of EMIs must be between 1 and 24.';
  end if;
  if v_first is null or p_first_month not between 1 and 12 then
    raise exception 'Choose the first salary month.';
  end if;
  if exists (
    select 1 from payroll_periods
     where status in ('generated', 'locked') and payroll_year * 12 + payroll_month - 1 >= v_first
  ) then
    raise exception 'Salary for that month is already generated. Choose a later first month.';
  end if;

  insert into salary_advances (employee_id, amount, given_on, reason, created_by)
  values (p_employee_id, p_amount, p_given_on, btrim(p_reason), p_actor)
  returning id into v_id;

  -- Equal EMIs in whole rupees; the last one takes the difference.
  v_emi := floor(p_amount / p_emi_count);
  insert into payroll_pending_adjustments
    (employee_id, payroll_year, payroll_month, adjustment_type, adjustment_category, amount, description, status, created_by, advance_id)
  select p_employee_id, (v_first + n) / 12, (v_first + n) % 12 + 1, 'deduction', 'advance_recovery',
         case when n = p_emi_count - 1 then p_amount - v_emi * n else v_emi end,
         'Advance EMI, advance of ' || to_char(p_given_on, 'FMDD Mon YYYY'), 'pending', p_actor, v_id
    from generate_series(0, p_emi_count - 1) n;

  return v_id;
end $$;


-- Moves one EMI to the month after the last one, and past every month whose salary is already generated.
create function public.skip_salary_advance_emi(p_emi_id uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_advance uuid;
  v_status  text;
  v_to      integer;
begin
  select advance_id into v_advance from payroll_pending_adjustments where id = p_emi_id;
  if v_advance is null then raise exception 'That EMI was not found.'; end if;

  perform 1 from salary_advances where id = v_advance for update;
  select status into v_status from payroll_pending_adjustments where id = p_emi_id for update;
  if v_status = 'applied' then
    raise exception 'This EMI is already deducted from a generated salary, so it cannot be skipped.';
  elsif v_status <> 'pending' then
    raise exception 'This advance was cancelled.';
  end if;

  select greatest(
    (select max(payroll_year * 12 + payroll_month - 1) from payroll_pending_adjustments
      where advance_id = v_advance and status <> 'cancelled'),
    (select max(payroll_year * 12 + payroll_month - 1) from payroll_periods where status in ('generated', 'locked'))
  ) + 1 into v_to;

  update payroll_pending_adjustments
     set payroll_year = v_to / 12, payroll_month = v_to % 12 + 1
   where id = p_emi_id;
end $$;


-- For an advance entered by mistake. Refused once any EMI is deducted.
create function public.cancel_salary_advance(p_advance_id uuid, p_actor uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  perform 1 from salary_advances where id = p_advance_id for update;
  if not found then raise exception 'That advance was not found.'; end if;

  perform 1 from payroll_pending_adjustments where advance_id = p_advance_id for update;
  if exists (select 1 from payroll_pending_adjustments where advance_id = p_advance_id and status = 'applied') then
    raise exception 'An EMI of this advance is already deducted, so it cannot be cancelled.';
  end if;

  update payroll_pending_adjustments
     set status = 'cancelled', voided_by = p_actor, voided_at = now(), void_reason = 'Advance cancelled'
   where advance_id = p_advance_id and status = 'pending';
  if not found then raise exception 'This advance is already cancelled.'; end if;
end $$;

revoke all on function public.create_salary_advance(uuid, numeric, integer, integer, integer, date, text, uuid) from public, anon, authenticated;
revoke all on function public.skip_salary_advance_emi(uuid) from public, anon, authenticated;
revoke all on function public.cancel_salary_advance(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_salary_advance(uuid, numeric, integer, integer, integer, date, text, uuid) to service_role;
grant execute on function public.skip_salary_advance_emi(uuid) to service_role;
grant execute on function public.cancel_salary_advance(uuid, uuid) to service_role;

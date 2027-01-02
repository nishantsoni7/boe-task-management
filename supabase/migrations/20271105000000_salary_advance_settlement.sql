-- 20271105000000_salary_advance_settlement.sql
--
-- Salary advances, step 3 (owner, 2 Jan 2027, "Yes, build it"): settle a balance, and remember who skipped or settled.
--
-- salary_advance_events is the history. Two of its kinds also carry money that never passes through a salary:
-- 'paid_back' and 'written_off' lower the balance, so balance = amount - EMIs deducted - those two.
-- 'settle_salary' moves the whole balance into one EMI and 'skip' moves one EMI, so the EMI rows already say it.
--
-- No existing row is changed. APPLY BEFORE the code: the ledger and the payslip read the new table.
-- The code live until then loses only Skip, which calls the old one-argument function.
--
-- ROLLBACK (loses the history; an advance settled outside salary would show its balance as due again):
--   drop function public.settle_salary_advance(uuid, text, integer, integer, text, uuid);
--   drop function public.skip_salary_advance_emi(uuid, uuid);
--   drop table public.salary_advance_events;
--   and create skip_salary_advance_emi(uuid) again from 20271102000000.

create table public.salary_advance_events (
  id          uuid          primary key default gen_random_uuid(),
  advance_id  uuid          not null references public.salary_advances(id),
  kind        text          not null check (kind in ('skip', 'settle_salary', 'paid_back', 'written_off')),
  amount      numeric(10,2) not null check (amount > 0),
  from_year   smallint,
  from_month  smallint,
  to_year     smallint,
  to_month    smallint,
  note        text,
  created_by  uuid          not null references public.users(id),
  created_at  timestamptz   not null default now()
);

create index salary_advance_events_advance_idx on public.salary_advance_events (advance_id);

-- Same access as salary_advances: the admin routes, on the service role. A history is added to, never edited.
alter table public.salary_advance_events enable row level security;
revoke all on public.salary_advance_events from public, anon, authenticated, service_role;
grant select, insert on public.salary_advance_events to service_role;


-- As in 20271102000000, and it now records who moved the EMI and where to.
drop function public.skip_salary_advance_emi(uuid);

create function public.skip_salary_advance_emi(p_emi_id uuid, p_actor uuid) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_advance uuid;
  v_emi     payroll_pending_adjustments%rowtype;
  v_to      integer;
begin
  select advance_id into v_advance from payroll_pending_adjustments where id = p_emi_id;
  if v_advance is null then raise exception 'That EMI was not found.'; end if;

  perform 1 from salary_advances where id = v_advance for update;
  select * into v_emi from payroll_pending_adjustments where id = p_emi_id for update;
  if v_emi.status = 'applied' then
    raise exception 'This EMI is already deducted from a generated salary, so it cannot be skipped.';
  elsif v_emi.status <> 'pending' then
    raise exception 'This EMI is no longer due.';
  end if;

  select greatest(
    (select max(payroll_year * 12 + payroll_month - 1) from payroll_pending_adjustments
      where advance_id = v_advance and status <> 'cancelled'),
    (select max(payroll_year * 12 + payroll_month - 1) from payroll_periods where status in ('generated', 'locked'))
  ) + 1 into v_to;

  update payroll_pending_adjustments
     set payroll_year = v_to / 12, payroll_month = v_to % 12 + 1
   where id = p_emi_id;

  insert into salary_advance_events (advance_id, kind, amount, from_year, from_month, to_year, to_month, created_by)
  values (v_advance, 'skip', v_emi.amount, v_emi.payroll_year, v_emi.payroll_month, v_to / 12, v_to % 12 + 1, p_actor);
end $$;


-- Settles the whole balance. 'settle_salary' puts it in one EMI in the month given; the other two cancel every EMI still due.
create function public.settle_salary_advance(
  p_advance_id uuid, p_kind text, p_year integer, p_month integer, p_note text, p_actor uuid
) returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_employee uuid;
  v_balance  numeric;
  v_keep     uuid;
  v_to       integer;
begin
  if p_kind is null or p_kind not in ('settle_salary', 'paid_back', 'written_off') then
    raise exception 'Choose how the balance is settled.';
  end if;
  if p_note is null or p_note !~ '\S' then raise exception 'Enter a note.'; end if;

  select employee_id into v_employee from salary_advances where id = p_advance_id for update;
  if not found then raise exception 'That advance was not found.'; end if;
  perform 1 from payroll_pending_adjustments where advance_id = p_advance_id for update;

  -- EMIs still due always add up to the balance.
  select sum(amount) into v_balance from payroll_pending_adjustments where advance_id = p_advance_id and status = 'pending';
  if v_balance is null then raise exception 'This advance has no balance left to settle.'; end if;

  if p_kind = 'settle_salary' then
    if p_year is null or p_month is null or p_month not between 1 and 12 then raise exception 'Choose the salary month.'; end if;
    v_to := p_year * 12 + p_month - 1;
    if not exists (select 1 from users where id = v_employee and payroll_active and not coalesce(is_deleted, false)) then
      raise exception 'This employee is no longer on payroll, so the balance cannot be deducted from a salary.';
    end if;
    if exists (
      select 1 from payroll_periods
       where status in ('generated', 'locked') and payroll_year * 12 + payroll_month - 1 >= v_to
    ) then
      raise exception 'Salary for that month is already generated. Refresh the page and try again.';
    end if;
    select id into v_keep from payroll_pending_adjustments
     where advance_id = p_advance_id and status = 'pending' order by payroll_year, payroll_month limit 1;
  end if;

  update payroll_pending_adjustments
     set status = 'cancelled', voided_by = p_actor, voided_at = now(), void_reason = 'Advance settled'
   where advance_id = p_advance_id and status = 'pending' and id is distinct from v_keep;

  update payroll_pending_adjustments
     set payroll_year = v_to / 12, payroll_month = v_to % 12 + 1, amount = v_balance
   where id = v_keep;

  insert into salary_advance_events (advance_id, kind, amount, to_year, to_month, note, created_by)
  values (p_advance_id, p_kind, v_balance, v_to / 12, v_to % 12 + 1, btrim(p_note), p_actor);
end $$;

revoke all on function public.skip_salary_advance_emi(uuid, uuid) from public, anon, authenticated;
revoke all on function public.settle_salary_advance(uuid, text, integer, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.skip_salary_advance_emi(uuid, uuid) to service_role;
grant execute on function public.settle_salary_advance(uuid, text, integer, integer, text, uuid) to service_role;

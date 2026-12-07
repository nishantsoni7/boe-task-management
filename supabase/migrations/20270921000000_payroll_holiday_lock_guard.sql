-- Payroll holidays: a locked payroll month cannot be changed from the database either (owner, 7 Dec 2026: "add the database
-- rule for locked months too").
--
-- The Holidays route (src/app/api/attendance/holidays) already refuses to add, change or delete a holiday in a month whose
-- payroll period is locked. That check lives in the app. The row policy on payroll_holidays ("Admins can manage holidays",
-- FOR ALL) and a service-role client do not go through it, so this is the backstop that makes "a locked payroll does not
-- change" true for every caller. The same construction as payroll_settlement_lock_guard (20260826000000).
--
--   payroll_holiday_lock_guard()   before insert, update or delete on payroll_holidays, one row at a time.
--     * insert: the month of the new date
--     * delete: the month of the old date
--     * update: the month of the old date AND of the new date (a moved holiday touches both)
--     * an update that leaves the date, the type and the half session as they were (a change of NAME) touches no month and
--       is allowed: the name does not change pay.
--     A touched month whose payroll_periods.status is 'locked' stops the write with check_violation and the same words the
--     route uses. A month with no payroll period, or a draft or generated one, is allowed (generated: the page warns).
--
-- Production safety: no table, column, row or policy is changed; one function and one trigger are added. Existing holidays are
-- not read or rewritten. A locked month's holidays simply cannot move from now on. A backup restore is not affected: pg_dump
-- creates triggers after the data.
--
-- Rollback (nothing else is touched):
--   drop trigger payroll_holidays_lock_guard on public.payroll_holidays;
--   drop function public.payroll_holiday_lock_guard();

begin;

create or replace function public.payroll_holiday_lock_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old   date;
  v_new   date;
  v_names text;
begin
  if tg_op = 'UPDATE' then
    if new.holiday_date = old.holiday_date
       and new.holiday_type = old.holiday_type
       and new.half_session is not distinct from old.half_session then
      return new;
    end if;
  end if;

  if tg_op <> 'INSERT' then v_old := old.holiday_date; end if;
  if tg_op <> 'DELETE' then v_new := new.holiday_date; end if;

  select string_agg(
           (array['January','February','March','April','May','June','July','August','September','October','November','December'])[p.payroll_month]
             || ' ' || p.payroll_year,
           ' and ' order by p.payroll_year, p.payroll_month)
    into v_names
    from public.payroll_periods p
   where p.status = 'locked'
     and (   (p.payroll_year = extract(year from v_old)::int and p.payroll_month = extract(month from v_old)::int)
          or (p.payroll_year = extract(year from v_new)::int and p.payroll_month = extract(month from v_new)::int));

  if v_names is not null then
    raise exception 'Payroll for % is locked, so this holiday cannot be added, changed or deleted. Unlock that payroll in Payroll Runs first.', v_names
      using errcode = 'check_violation';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.payroll_holiday_lock_guard() from public, anon, authenticated;

drop trigger if exists payroll_holidays_lock_guard on public.payroll_holidays;
create trigger payroll_holidays_lock_guard
  before insert or update or delete on public.payroll_holidays
  for each row execute function public.payroll_holiday_lock_guard();

-- ── self-assertion ──
do $$
begin
  if not (select prosecdef from pg_proc where oid = 'public.payroll_holiday_lock_guard()'::regprocedure) then
    raise exception 'payroll_holiday_lock_guard: must be security definer';
  end if;
  if not (select coalesce(proconfig, '{}') @> array['search_path=public, pg_temp']
            from pg_proc where oid = 'public.payroll_holiday_lock_guard()'::regprocedure) then
    raise exception 'payroll_holiday_lock_guard: search_path must be pinned to public, pg_temp';
  end if;
  if has_function_privilege('anon', 'public.payroll_holiday_lock_guard()', 'execute')
     or has_function_privilege('authenticated', 'public.payroll_holiday_lock_guard()', 'execute') then
    raise exception 'payroll_holiday_lock_guard: not callable by the browser roles';
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.payroll_holidays'::regclass
       and tgname = 'payroll_holidays_lock_guard'
       and tgenabled = 'O'
       and not tgisinternal
  ) then
    raise exception 'payroll_holidays_lock_guard: the trigger must exist and be enabled';
  end if;
end $$;

commit;

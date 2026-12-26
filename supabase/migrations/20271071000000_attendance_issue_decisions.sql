-- Attendance issues that change salary (owner, 2026-12-26).
--
-- Until now approving a reported attendance issue only closed it: the late
-- minutes were still deducted. This migration lets an approval carry its salary
-- effect, through the correction layer that already exists.
--
--   employee_record_objections   what happened, whose reason it was, what was
--                                asked, and what the admin allowed
--   attendance_day_corrections   minutes excused (a part approval), and a
--                                correction that keeps reading the machine's
--                                punches instead of freezing a copy of them
--   attendance_requests          the same salary effect on an advance request
--
-- ADDITIVE: every new column is nullable or has a default that means "as
-- before", so the code already running keeps working after this is applied.
-- Apply this BEFORE deploying the code that reads the columns.
--
-- Rollback (loses recorded salary effects; corrections already applied to a
-- generated payslip stay in payroll_results until it is generated again):
--   drop function public.decide_attendance_issue(uuid, text, text, text, text, text, integer, time, time, uuid);
--   alter table ... drop column ... for the columns added below, after
--   recreating "employee_record_objections_insert_own" from 20260823000000.

begin;

-- ─── 1. Corrections ──────────────────────────────────────────────────────────

alter table public.attendance_day_corrections
  add column if not exists excused_late_minutes  smallint not null default 0
    check (excused_late_minutes between 0 and 720),
  add column if not exists excused_early_minutes smallint not null default 0
    check (excused_early_minutes between 0 and 720),
  -- true: payroll keeps reading attendance_records for this day and only the
  -- waivers / excused minutes / treatment come from here. A later upload from
  -- the second machine therefore still counts.
  add column if not exists uses_machine_punches  boolean  not null default false,
  -- Which approval wrote it. NULL = the correction form or the month review.
  add column if not exists decision_source       text
    check (decision_source is null or decision_source in ('issue', 'request'));

-- ─── 2. Reported issues ──────────────────────────────────────────────────────

alter table public.employee_record_objections
  -- What the employee says. NULL on issues raised before this migration.
  add column if not exists issue_kind    text check (issue_kind is null or issue_kind in (
                                           'late_arrival', 'early_departure', 'missed_punch', 'marked_absent', 'other')),
  add column if not exists reason_code   text check (reason_code is null or reason_code in (
                                           'company_vehicle', 'punch_machine', 'power_cut', 'company_work', 'company_other',
                                           'personal', 'medical', 'family_emergency', 'traffic', 'other')),
  add column if not exists asked_minutes smallint check (asked_minutes is null or asked_minutes between 1 and 720),
  add column if not exists claimed_in    time,
  add column if not exists claimed_out   time,
  -- What the admin allowed. Written only by decide_attendance_issue().
  add column if not exists decision_effect  text check (decision_effect is null or decision_effect in (
                                              'full', 'part', 'times', 'full_day', 'none')),
  add column if not exists approved_minutes smallint check (approved_minutes is null or approved_minutes between 1 and 720),
  add column if not exists approved_in      time,
  add column if not exists approved_out     time,
  add column if not exists applied_correction_id uuid
    references public.attendance_day_corrections(id) on delete set null;

-- An employee files the report, never the decision: the columns above that say
-- what was allowed must be empty on insert.
drop policy if exists "employee_record_objections_insert_own" on public.employee_record_objections;
create policy "employee_record_objections_insert_own" on public.employee_record_objections
  for insert to authenticated
  with check (
    employee_id = auth.uid()
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and review_note is null
    and decision_effect is null
    and approved_minutes is null
    and approved_in is null
    and approved_out is null
    and applied_correction_id is null
    and exists (
      select 1 from public.users
       where users.id = auth.uid() and users.is_active
    )
    and (
      payroll_result_id is null
      or exists (
        select 1 from public.payroll_results r
         where r.id = payroll_result_id
           and r.employee_id = auth.uid()
      )
    )
  );

-- ─── 3. The decision ─────────────────────────────────────────────────────────
--
-- The only writer of a decision on an attendance issue. It records; the salary
-- change itself is the correction the route saved first, and an approval that
-- claims a salary effect is refused without that correction, for that person
-- and that day.
--
-- A pending issue can be approved or rejected. An approved one can be approved
-- again with different terms: that is how an issue resolved before this
-- migration gets its salary effect, and how a wrong figure is put right. Every
-- earlier version stays in attendance_day_corrections. A rejected one is final;
-- the employee raises it again.

create or replace function public.decide_attendance_issue(
  p_objection_id  uuid,
  p_status        text,
  p_note          text,
  p_issue_kind    text,
  p_reason_code   text,
  p_effect        text,
  p_minutes       integer,
  p_in            time,
  p_out           time,
  p_correction_id uuid
)
returns public.employee_record_objections
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.employee_record_objections;
begin
  if v_uid is null then
    raise exception 'Authentication required to decide an issue' using errcode = '28000';
  end if;
  if not exists (select 1 from public.users where id = v_uid and is_active and role = 'admin') then
    raise exception 'OBJECTION_FORBIDDEN: Only an administrator can decide an issue' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('approved', 'rejected') then
    raise exception 'OBJECTION_INVALID_STATUS: status must be approved or rejected' using errcode = '22023';
  end if;

  select * into v_row from public.employee_record_objections where id = p_objection_id for update;
  if not found or v_row.attendance_date is null then
    raise exception 'OBJECTION_NOT_FOUND: No such attendance issue' using errcode = 'P0002';
  end if;
  if v_row.status = 'rejected' or (v_row.status = 'approved' and p_status = 'rejected') then
    raise exception 'OBJECTION_ALREADY_REVIEWED: This issue was already %', v_row.status using errcode = '55000';
  end if;

  if p_status = 'rejected' then
    if coalesce(p_note, '') !~ '\S' then
      raise exception 'OBJECTION_NOTE_REQUIRED: a rejection needs a reason' using errcode = '22023';
    end if;
  else
    if p_effect is null or p_issue_kind is null or p_reason_code is null then
      raise exception 'OBJECTION_INVALID_DECISION: an approval names what happened, the reason and the salary effect' using errcode = '22023';
    end if;
    if (p_effect = 'part') <> (p_minutes is not null) then
      raise exception 'OBJECTION_INVALID_DECISION: minutes belong to a part approval' using errcode = '22023';
    end if;
    if p_effect = 'none' then
      if v_row.applied_correction_id is not null then
        raise exception 'OBJECTION_INVALID_DECISION: this approval already changed salary' using errcode = '22023';
      end if;
    elsif not exists (
      select 1 from public.attendance_day_corrections c
       where c.id = p_correction_id
         and c.user_id = v_row.employee_id
         and c.attendance_date = v_row.attendance_date
         and c.is_current
    ) then
      raise exception 'OBJECTION_NOT_APPLIED: the salary change for this day was not saved' using errcode = '22023';
    end if;
  end if;

  update public.employee_record_objections
     set status                = p_status,
         reviewed_by           = v_uid,
         reviewed_at           = now(),
         review_note           = nullif(btrim(coalesce(p_note, '')), ''),
         issue_kind            = coalesce(p_issue_kind, issue_kind),
         reason_code           = coalesce(p_reason_code, reason_code),
         decision_effect       = case when p_status = 'approved' then p_effect end,
         approved_minutes      = case when p_effect = 'part' and p_status = 'approved' then p_minutes end,
         approved_in           = case when p_effect = 'times' and p_status = 'approved' then p_in end,
         approved_out          = case when p_effect = 'times' and p_status = 'approved' then p_out end,
         applied_correction_id = case when p_status = 'approved' and p_effect <> 'none' then p_correction_id end
   where id = p_objection_id
   returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.decide_attendance_issue(uuid, text, text, text, text, text, integer, time, time, uuid) from public, anon;
grant execute on function public.decide_attendance_issue(uuid, text, text, text, text, text, integer, time, time, uuid) to authenticated;

-- ─── 4. Advance requests ─────────────────────────────────────────────────────
-- NULL = approved as permission only, deducted as normal (every request so far).

alter table public.attendance_requests
  add column if not exists pay_effect  text check (pay_effect is null or pay_effect in ('full', 'part')),
  add column if not exists pay_minutes smallint check (pay_minutes is null or pay_minutes between 1 and 720);

alter table public.attendance_requests
  drop constraint if exists attendance_requests_pay_shape;
alter table public.attendance_requests
  add constraint attendance_requests_pay_shape check (
    (coalesce(pay_effect, '') = 'part') = (pay_minutes is not null)
    and (pay_effect is null or request_type in ('late_arrival', 'early_departure'))
  );

commit;

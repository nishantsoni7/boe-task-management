// Server half of ./issueDecision.ts: read the day, save the correction a
// decision becomes, and recalculate the salary when it was already generated.
//
//   locked month      refused, the admin unlocks it first
//   salary generated  applyAttendanceCorrection: that person is recalculated now
//   not generated     the correction is saved and used when salary is generated
//
// The caller has checked that this is an admin and not the employee themself.

import type { ServiceClient } from '@/lib/security/attendancePayrollApiAuth'
import {
  fetchAttendanceForPeriod, fetchCurrentCorrections, fetchEmployee, fetchHolidaysForPeriod,
} from '@/lib/payroll/store'
import { fetchActiveSettings, settingsForPeriod, type PeriodSettingsContext } from '@/lib/payroll/settingsStore'
import { applyAttendanceCorrection, saveCorrectionBeforePayroll } from '@/lib/payroll/attendanceCorrectionService'
import { actualMinutes, dayCharges, planDecision, type DecisionDay } from './issueDecision'
import {
  approvalText, issueAskText, validateIssueDecision,
  type AttendanceDecisionLine, type DecisionEffect, type IssueDecision, type IssueKind,
} from './issues'
import { issueSubjectLabel, type ObjectionRow } from '../objections'

export type MonthState = 'not_generated' | 'generated' | 'locked'

type LoadedDay = DecisionDay & {
  previousId: string | null
  periodId: string | null
  monthState: MonthState
  /** Why nothing is deducted for this date at all, or null on a working day. */
  dayOff: string | null
}

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

async function loadDay(svc: ServiceClient, employeeId: string, date: string): Promise<LoadedDay | Fail> {
  const [year, month] = date.split('-').map(Number)
  const [periodRead, employee, attendance, corrections, holidays, active] = await Promise.all([
    svc.from('payroll_periods').select('id, status, settings_snapshot')
      .eq('payroll_year', year).eq('payroll_month', month).maybeSingle(),
    fetchEmployee(svc, employeeId),
    fetchAttendanceForPeriod(svc, employeeId, month, year),
    fetchCurrentCorrections(svc, employeeId, month, year),
    fetchHolidaysForPeriod(svc, month, year),
    fetchActiveSettings(svc),
  ])
  if (periodRead.error) throw new Error(periodRead.error.message)
  if (!employee) return fail(404, 'Employee not found.')

  const period = periodRead.data as (PeriodSettingsContext & { id: string }) | null
  let monthState: MonthState = 'not_generated'
  if (period?.status === 'locked') monthState = 'locked'
  else if (period) {
    // Whether THIS person has a result, not what the period calls itself: a
    // month can be generated for some people and not for others.
    const result = await svc.from('payroll_results').select('id')
      .eq('payroll_period_id', period.id).eq('employee_id', employeeId).maybeSingle()
    if (result.error) throw new Error(result.error.message)
    if (result.data) monthState = 'generated'
  }

  const settings = period ? settingsForPeriod(period, active.settings) : active.settings
  const holiday = holidays.find(h => h.holiday_date === date)
  const current = corrections.find(c => c.attendance_date === date)
  return {
    date,
    record: attendance.find(a => a.attendance_date === date),
    current,
    monthlySalary: Number(employee.monthly_salary ?? 0),
    settings,
    halfDaySession: holiday?.holiday_type === 'half_day' ? holiday.half_session ?? undefined : undefined,
    previousId: current?.id ?? null,
    periodId: period?.id ?? null,
    monthState,
    dayOff: holiday?.holiday_type === 'full_day' ? 'a holiday'
      : new Date(`${date}T00:00:00Z`).getUTCDay() === settings.weekly_off_day ? 'the weekly off'
      : employee.joining_date != null && date < employee.joining_date ? 'before the joining date'
      : null,
  }
}

const LOCKED = 'Salary for this month is locked. Unlock the month first, then approve.'

type DecideInput = {
  employeeId: string
  date: string
  decision: Pick<IssueDecision, 'kind' | 'effect' | 'minutes' | 'in_time' | 'out_time'>
  source: 'issue' | 'request'
  previousKind?: IssueKind | null
  advance?: boolean
  remark: string
  actorId: string
  today: string
}

export type Decided = {
  ok: true
  correction_id: string
  effect: DecisionEffect
  minutes: number | null
  charge_now: number
  charge_after: number
  month_state: MonthState
}

/** Save what a decision does to one day, and recalculate when salary exists. */
export async function applyDayDecision(svc: ServiceClient, input: DecideInput): Promise<Decided | Fail> {
  const day = await loadDay(svc, input.employeeId, input.date)
  if ('ok' in day) return day
  if (day.monthState === 'locked') return fail(422, LOCKED)
  const undoing = input.decision.effect === 'none'
  if (day.dayOff && !undoing) return fail(422, `${issueDate(input.date)} is ${day.dayOff}, so nothing is deducted for it.`)
  // Taking an approval back from a day an admin has since set by hand: theirs stands.
  if (undoing && day.current && day.current.day_treatment !== 'auto' && !day.current.decision_source) {
    const { counted } = dayCharges(day)
    return { ok: true, correction_id: day.previousId!, effect: 'none', minutes: null, charge_now: counted, charge_after: counted, month_state: day.monthState }
  }

  const plan = planDecision(day, input.decision, input)
  if (!plan.ok) return fail(422, plan.error)
  const { correction, charge_now, charge_after, effect, minutes } = plan.value

  const saved = day.monthState === 'generated'
    ? await applyAttendanceCorrection(svc, {
        periodId: day.periodId!, employeeId: input.employeeId, correction, actorId: input.actorId, today: input.today,
      })
    : await saveCorrectionBeforePayroll(svc, {
        employeeId: input.employeeId, actorId: input.actorId, correction,
        previousId: day.previousId, chargeBefore: charge_now, chargeAfter: charge_after,
      })
  if (!saved.ok) return fail(saved.status, saved.error)
  return {
    ok: true,
    correction_id: 'correction_id' in saved ? saved.correction_id : saved.id,
    effect, minutes, charge_now, charge_after, month_state: day.monthState,
  }
}

const issueDate = (date: string) =>
  issueSubjectLabel({ attendance_date: date, payroll_result_id: null, subject_snapshot: '' })

// ─── A reported issue ────────────────────────────────────────────────────────

type Handled = { status: number; body: Record<string, unknown> }
const refuse = (f: { status?: number; error: string }): Handled => ({ status: f.status ?? 400, body: { error: f.error } })

/** The punches and the deduction as they stand, for the decision screen to open with. */
export async function describeIssueDay(svc: ServiceClient, issue: ObjectionRow): Promise<Handled> {
  const day = await loadDay(svc, issue.employee_id, issue.attendance_date!)
  if ('ok' in day) return refuse(day)
  return {
    status: 200,
    body: {
      day: {
        check_in_at:  day.record?.check_in_at  ?? null,
        check_out_at: day.record?.check_out_at ?? null,
        late_minutes:  actualMinutes(day, 'late_arrival'),
        early_minutes: actualMinutes(day, 'early_departure'),
        charge_now: day.dayOff ? 0 : dayCharges(day).counted,
        month_state: day.monthState,
        day_off: day.dayOff,
      },
    },
  }
}

/**
 * Approve or reject one reported attendance issue.
 *
 * `record` calls decide_attendance_issue() AS THE ADMIN (the function takes the
 * reviewer from auth.uid()), so it is passed in by the route that holds the
 * token. The salary is changed first: an issue must never read "approved" while
 * the deduction still stands. If recording then fails, approving again saves
 * the same correction and closes it.
 */
export async function decideAttendanceIssue(
  svc: ServiceClient,
  input: {
    issue: ObjectionRow
    body: Record<string, unknown>
    actorId: string
    today: string
    record: (args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>
  },
): Promise<Handled & { decided?: ObjectionRow }> {
  const { issue, body, actorId, today } = input
  const date = issue.attendance_date!
  const note = typeof body.review_note === 'string' ? body.review_note.trim() : ''
  const preview = body.preview === true

  if (issue.employee_id === actorId)
    return refuse({ status: 403, error: 'Another admin must decide this. You cannot decide your own issue.' })
  if (issue.status === 'rejected' || (issue.status === 'approved' && body.status === 'rejected'))
    return refuse({ status: 409, error: 'This issue has already been reviewed.' })

  let args: Record<string, unknown> = {
    p_issue_kind: issue.issue_kind ?? null, p_reason_code: issue.reason_code ?? null,
    p_effect: null, p_minutes: null, p_in: null, p_out: null, p_correction_id: null,
  }

  if (body.status === 'rejected') {
    if (!note) return refuse({ error: 'Give a reason for the rejection. The employee sees it.' })
  } else {
    const v = validateIssueDecision(body)
    if (!v.ok) return refuse(v)
    const d = v.value
    // Today's punch-out has not happened yet, so the day cannot be worked out.
    if (date >= today) return refuse({ status: 422, error: 'You can approve this from tomorrow, once the day’s punches are complete. You can reject it now.' })
    if (d.effect === 'none' && issue.applied_correction_id)
      return refuse({ status: 422, error: 'This approval already changed the salary. Choose full or part instead.' })

    const previousKind = issue.applied_correction_id ? (issue.issue_kind as IssueKind | null) : null

    if (preview) {
      const day = await loadDay(svc, issue.employee_id, date)
      if ('ok' in day) return refuse(day)
      if (d.effect === 'none') {
        const now = day.dayOff ? 0 : dayCharges(day).counted
        return { status: 200, body: { charge_now: now, charge_after: now, month_state: day.monthState } }
      }
      if (day.monthState === 'locked') return refuse({ status: 422, error: LOCKED })
      if (day.dayOff) return refuse({ status: 422, error: `${issueDate(date)} is ${day.dayOff}, so nothing is deducted for it.` })
      const plan = planDecision(day, d, { remark: '', source: 'issue', previousKind })
      if (!plan.ok) return refuse({ status: 422, error: plan.error })
      return { status: 200, body: { charge_now: plan.value.charge_now, charge_after: plan.value.charge_after, month_state: day.monthState } }
    }

    args = { ...args, p_issue_kind: d.kind, p_reason_code: d.reason, p_effect: d.effect, p_minutes: d.minutes, p_in: d.in_time, p_out: d.out_time }
    if (d.effect !== 'none') {
      const applied = await applyDayDecision(svc, {
        employeeId: issue.employee_id, date, decision: d, source: 'issue', previousKind, actorId, today,
        remark: `Approved issue: ${issueAskText({ status: 'approved', issue_kind: d.kind, reason_code: d.reason })}${note ? `. ${note}` : ''}`,
      })
      if (!applied.ok) return refuse(applied)
      args = { ...args, p_effect: applied.effect, p_minutes: applied.minutes, p_correction_id: applied.correction_id }
    }
  }

  if (preview) return refuse({ error: 'Nothing to preview for a rejection.' })

  const { data, error } = await input.record({
    p_objection_id: issue.id, p_status: body.status, p_note: note || null, ...args,
  })
  if (error) {
    if (error.message.includes('OBJECTION_ALREADY_REVIEWED')) return refuse({ status: 409, error: 'This issue has already been reviewed.' })
    if (error.message.includes('OBJECTION_NOT_FOUND')) return refuse({ status: 404, error: 'That issue no longer exists.' })
    return refuse({
      status: 500,
      error: args.p_correction_id
        ? `The salary change was saved, but the issue could not be closed. Press Approve again. (${error.message})`
        : error.message,
    })
  }
  return { status: 200, body: { objection: data }, decided: data as ObjectionRow }
}

/** The sentence the employee's notification carries. */
export function decisionMessage(row: ObjectionRow): string {
  return [approvalText(row), row.review_note?.trim()].filter(Boolean).join(' ') || 'Open the issue to read the full history.'
}

// ─── The payslip: what was asked and what was considered ─────────────────────


/** Every issue reported for one month, with what it did to the salary. Read-only. */
export async function monthAttendanceDecisions(
  svc: ServiceClient,
  employeeId: string,
  from: string,
  to: string,
  /** Null for a date that is not a working day of this person: it costs nothing. */
  dayOf: (date: string) => DecisionDay | null,
): Promise<AttendanceDecisionLine[]> {
  const [issues, requests] = await Promise.all([
    svc.from('employee_record_objections').select('*')
      .eq('employee_id', employeeId).gte('attendance_date', from).lte('attendance_date', to)
      .order('attendance_date', { ascending: true }).order('created_at', { ascending: true }),
    svc.from('attendance_requests')
      .select('id, request_type, start_date, reason_code, status, pay_effect, pay_minutes, decision_note')
      .eq('employee_id', employeeId).eq('status', 'approved')
      .gte('start_date', from).lte('start_date', to),
  ])
  if (issues.error) throw new Error(issues.error.message)
  if (requests.error) throw new Error(requests.error.message)

  const line = (id: string, date: string, status: AttendanceDecisionLine['status'], what: string, outcome: string, note: string | null) => {
    const day = dayOf(date)
    const c = day ? dayCharges(day) : { by_machine: 0, counted: 0 }
    return { id, date, status, what, outcome, note, charge_by_machine: c.by_machine, charge_counted: c.counted }
  }
  const fromIssues = ((issues.data ?? []) as ObjectionRow[]).map(o => line(
    o.id, o.attendance_date!, o.status,
    issueAskText(o) ?? o.reason,
    o.status === 'pending' ? 'Waiting for a decision. Nothing has changed yet.'
      : o.status === 'rejected' ? 'Rejected. Deducted as normal.'
      : approvalText(o) ?? 'Resolved. The salary was not changed by this.',
    o.review_note,
  ))
  type PaidRequest = { id: string; request_type: string; start_date: string; reason_code: string; pay_effect: string; pay_minutes: number | null; decision_note: string | null }
  const fromRequests = ((requests.data ?? []) as PaidRequest[]).filter(r => r.pay_effect).map(r => {
    const o = {
      status: 'approved', reason_code: r.reason_code, issue_kind: r.request_type,
      decision_effect: 'part', approved_minutes: r.pay_minutes,
    }
    return line(r.id, r.start_date, 'approved', `Asked in advance · ${issueAskText(o)}`,
      r.pay_effect === 'full' ? 'Approved for the time asked. That time is not deducted.' : approvalText(o)!, r.decision_note)
  })
  return [...fromIssues, ...fromRequests].sort((a, b) => a.date.localeCompare(b.date))
}

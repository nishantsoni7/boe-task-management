// An approved attendance issue changes the salary, by exactly what was approved
// (owner, 2026-12-26). The payroll engine, the correction service and the store
// run for real; only the database is the in-memory stand-in.
//
//   npm run test:file -- src/lib/attendance/issueDecision.test.ts

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { MemorySupabase } from './testing/memorySupabase'
import { planDecision, dayCharges, type DecisionDay } from './issueDecision'
import { validateIssueDetails, validateIssueDecision, approvalText, reasonsOf } from './issues'
import { decideAttendanceIssue, monthAttendanceDecisions } from './issueDecisionService'
import { decideRequest, cancelRequest } from './requestHandlers'
import { applyAttendanceCorrection } from '@/lib/payroll/attendanceCorrectionService'
import { DEFAULT_PAYROLL_SETTINGS } from '@/lib/payroll/settings'
import { explainLine } from '@/lib/payroll/deductionExplanation'
import { generatePayrollForEmployee } from '@/lib/payroll/engine'
import { isSkip } from '@/lib/payroll/types'
import { istClockToUtc } from '@/lib/istDate'
import type { Caller } from '@/lib/security/attendancePayrollApiAuth'
import type { ObjectionRow } from '@/lib/objections'

const DATE = '2026-10-06'
const at = (clock: string) => istClockToUtc(DATE, clock)

const day = (inAt: string | null, outAt: string | null, over: Partial<DecisionDay> = {}): DecisionDay => ({
  date: DATE,
  record: { id: 'r', attendance_date: DATE, check_in_at: inAt && at(inAt), check_out_at: outAt && at(outAt), direction_source: 'confirmed' },
  current: undefined, monthlySalary: 26000, settings: DEFAULT_PAYROLL_SETTINGS, halfDaySession: undefined, ...over,
})
const opts = { remark: 'x', source: 'issue' as const }
const plan = (d: DecisionDay, x: Partial<Parameters<typeof planDecision>[1]>, o: Partial<Parameters<typeof planDecision>[2]> = {}) =>
  planDecision(d, { kind: 'late_arrival', effect: 'full', minutes: null, in_time: null, out_time: null, ...x }, { ...opts, ...o })
const charges = (r: ReturnType<typeof plan>) => {
  assert.ok(r.ok, r.ok ? '' : r.error)
  return [r.value.charge_now, r.value.charge_after]
}

describe('what one decision costs (Rs 26,000 a month)', () => {
  test('30 minutes late: all approved 0, 15 approved Rs 29, none Rs 59', () => {
    const d = day('10:30', '18:35')
    assert.deepEqual(charges(plan(d, { effect: 'full' })), [59, 0])
    assert.deepEqual(charges(plan(d, { effect: 'part', minutes: 15 })), [59, 29])
    assert.deepEqual(charges(plan(d, { effect: 'none' })), [59, 59])
  })

  test('approving as many minutes as they were late is approving all of it', () => {
    const r = plan(day('10:30', '18:35'), { effect: 'part', minutes: 30 })
    assert.ok(r.ok && r.value.effect === 'full' && r.value.charge_after === 0)
  })

  test('part of an early exit', () => {
    assert.deepEqual(charges(plan(day('09:55', '18:00'), { kind: 'early_departure', effect: 'part', minutes: 15 })), [59, 29])
  })

  test('approving part never costs more than approving none', () => {
    for (let late = 16; late <= 240; late += 7) {
      const h = 10 + Math.floor(late / 60), m = late % 60
      const d = day(`${h}:${String(m).padStart(2, '0')}`, '18:35')
      let last = dayCharges(d).counted
      for (let ok = 1; ok <= late; ok += 9) {
        const [now, after] = charges(plan(d, { effect: 'part', minutes: ok }))
        assert.ok(after <= now && after <= last, `${late} late, ${ok} approved: ${after} after ${last}`)
        last = after
      }
    }
  })

  test('the real time of a missed punch, and a missed punch let off', () => {
    const d = day('10:00', null)
    const [now, after] = charges(plan(d, { kind: 'missed_punch', effect: 'times', out_time: '18:30' }))
    assert.ok(now > 0); assert.equal(after, 0)
    assert.equal(charges(plan(d, { kind: 'missed_punch', effect: 'full' }))[1], 0)
  })

  test('present but marked absent, paid as a full day', () => {
    const [now, after] = charges(plan({ ...day(null, null), record: undefined }, { kind: 'marked_absent', effect: 'full_day' }))
    assert.ok(now >= 1000); assert.equal(after, 0)
  })

  test('refused: not late, set by hand, and a time that would cost more', () => {
    assert.equal(plan(day('09:55', '18:35'), {}).ok, false)
    const byHand = { day_treatment: 'half_day', attendance_date: DATE, corrected_check_in_at: null, corrected_check_out_at: null, waive_late_arrival: false, waive_early_checkout: false, waive_missing_punch: false } as const
    assert.equal(plan(day('10:30', '18:35', { current: byHand }), {}).ok, false)
    assert.equal(plan(day('10:00', null), { kind: 'missed_punch', effect: 'times', out_time: '11:00' }).ok, false)
  })

  test('a second approval keeps the first', () => {
    const d = day('10:30', '18:00')
    const first = plan(d, { effect: 'full' })
    assert.ok(first.ok)
    const second = plan({ ...d, current: { ...first.value.correction, decision_source: 'issue' } }, { kind: 'early_departure', effect: 'full' })
    assert.deepEqual(charges(second), [59, 0])
  })

  test('the payslip line says what was approved and what was not', () => {
    const p = plan(day('10:30', '18:35'), { effect: 'part', minutes: 15 })
    assert.ok(p.ok)
    const out = generatePayrollForEmployee(
      { id: 'e', monthly_salary: 26000, payroll_active: true, joining_date: null, employment_type: 'permanent' } as never,
      { id: 'p', payroll_month: 10, payroll_year: 2026, status: 'draft' } as never,
      [day('10:30', '18:35').record!], [], [], [p.value.correction], DEFAULT_PAYROLL_SETTINGS,
    )
    assert.ok(!isSkip(out))
    const line = out.day_results.find(d => d.date === DATE)!.deduction_lines[0]
    assert.equal(line.explain?.approved_minutes, 15)
    assert.match(JSON.stringify(explainLine(line as never)), /15 min approved and not deducted; the remaining 15 min is deducted/)
  })
})

describe('the forms', () => {
  test('company and personal reasons are separate lists', () => {
    assert.ok(reasonsOf('company').includes('company_vehicle') && reasonsOf('company').includes('punch_machine'))
    assert.ok(!reasonsOf('personal').some(r => reasonsOf('company').includes(r)))
  })
  test('the report needs a kind, a reason and the minutes or the time', () => {
    const base = { issue_kind: 'late_arrival', reason_code: 'company_vehicle' }
    assert.equal(validateIssueDetails({ ...base, asked_minutes: '30' }).ok, true)
    for (const bad of [{}, base, { ...base, asked_minutes: '0' }, { ...base, asked_minutes: '1.5' }, { ...base, reason_code: 'toString', asked_minutes: '5' }, { ...base, issue_kind: 'missed_punch' }])
      assert.equal(validateIssueDetails(bad).ok, false, JSON.stringify(bad))
  })
  test('a decision only takes the effects its kind allows', () => {
    assert.equal(validateIssueDecision({ issue_kind: 'late_arrival', reason_code: 'traffic', effect: 'full_day' }).ok, false)
    assert.equal(validateIssueDecision({ issue_kind: 'late_arrival', reason_code: 'traffic', effect: 'part' }).ok, false)
  })
})

// ─── Through the database ────────────────────────────────────────────────────

const ADMIN = 'aaaaaaaa-0000-0000-0000-00000000000a'
const EMP = 'eeeeeeee-0000-0000-0000-00000000000e'
const PERIOD = '99999999-0000-0000-0000-000000000099'
const TODAY = '2026-11-02'
let db: MemorySupabase
const svc = () => db as unknown as Caller['svc']

function seed(status: 'none' | 'generated' | 'locked') {
  const records = []
  for (let d = 1; d <= 31; d++) {
    const date = `2026-10-${String(d).padStart(2, '0')}`
    // 1 Oct is absent, so the month's paid leave is spent before the late arrival.
    if (d === 1 || new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue
    records.push({
      id: date, user_id: EMP, attendance_date: date, punch_direction_source: 'confirmed', status: 'present',
      check_in_at: istClockToUtc(date, date === DATE ? '10:30' : '09:55'), check_out_at: istClockToUtc(date, '18:35'),
    })
  }
  const user = (id: string, role: string) => ({ id, role, full_name: id.slice(0, 3), is_active: true, is_deleted: false, monthly_salary: 26000, payroll_active: true, joining_date: null, employment_type: 'permanent' })
  db = new MemorySupabase({
    users: [user(ADMIN, 'admin'), user(EMP, 'member')],
    payroll_periods: status === 'none' ? [] : [{ id: PERIOD, payroll_month: 10, payroll_year: 2026, status, settings_snapshot: DEFAULT_PAYROLL_SETTINGS }],
    payroll_results: status === 'none' ? [] : [{ id: 'old', payroll_period_id: PERIOD, employee_id: EMP, total_deductions: 59, net_salary: 25941 }],
    attendance_records: records,
    employee_record_objections: [{
      id: 'issue', employee_id: EMP, attendance_date: DATE, payroll_result_id: null, reason: 'Vehicle came late', subject_snapshot: 's', status: 'pending',
      issue_kind: 'late_arrival', reason_code: 'company_vehicle', asked_minutes: 30, created_at: '2026-10-06T06:00:00Z', review_note: null,
    }],
    payroll_holidays: [], payroll_pending_adjustments: [], attendance_day_corrections: [], boe_credit_attendance_redemptions: [],
    payroll_settings: [], attendance_requests: [], notifications: [], payroll_deduction_lines: [], payroll_generation: [], attendance_day_reviews: [],
  })
}
const issue = () => db.rows('employee_record_objections')[0] as unknown as ObjectionRow
/** What decide_attendance_issue() writes; the SQL itself is tested in supabase/tests. */
const record = async (a: Record<string, unknown>) => {
  Object.assign(db.rows('employee_record_objections')[0], {
    status: a.p_status, review_note: a.p_note, decision_effect: a.p_effect, approved_minutes: a.p_minutes, applied_correction_id: a.p_correction_id,
  })
  return { data: { ...issue() }, error: null }
}
const decide = (body: Record<string, unknown>, over: { actorId?: string; today?: string } = {}) =>
  decideAttendanceIssue(svc(), { issue: issue(), body, actorId: ADMIN, today: TODAY, record, ...over })
const APPROVE_15 = { status: 'approved', issue_kind: 'late_arrival', reason_code: 'company_vehicle', effect: 'part', minutes: '15' }
const current = () => db.rows('attendance_day_corrections').filter(c => c.is_current)
const deducted = () => Number(db.rows('payroll_results').find(r => r.employee_id === EMP)!.total_deductions)

describe('approving an issue', () => {
  beforeEach(() => seed('generated'))

  test('salary already generated: recalculated at once, and changing it recalculates again', async () => {
    const r = await decide(APPROVE_15)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(deducted(), 29)
    assert.equal(r.decided?.approved_minutes, 15)
    assert.equal(approvalText(r.decided!), '15 minutes approved and not deducted. The rest is deducted.')
    assert.equal((await decide({ ...APPROVE_15, effect: 'full' })).status, 200)
    assert.equal(deducted(), 0)
    assert.equal(current().length, 1)
  })

  test('a preview shows the figures and saves nothing', async () => {
    const r = await decide({ ...APPROVE_15, preview: true })
    assert.deepEqual([r.body.charge_now, r.body.charge_after], [59, 29])
    assert.equal(current().length, 0)
    assert.equal(issue().status, 'pending')
  })

  test('rejecting needs a reason and changes no salary', async () => {
    assert.equal((await decide({ status: 'rejected' })).status, 400)
    assert.equal((await decide({ status: 'rejected', review_note: 'The vehicle was on time' })).status, 200)
    assert.equal(current().length, 0)
    assert.equal(deducted(), 59)
  })

  test('refused: your own issue, a day that is not over, a rejected issue', async () => {
    assert.equal((await decide(APPROVE_15, { actorId: EMP })).status, 403)
    assert.equal((await decide(APPROVE_15, { today: DATE })).status, 422)
    db.rows('employee_record_objections')[0].status = 'rejected'
    assert.equal((await decide(APPROVE_15)).status, 409)
    assert.equal(current().length, 0)
  })

  test('a later correction on the payslip does not silently take the approval away', async () => {
    await decide(APPROVE_15)
    const c = current()[0]
    const r = await applyAttendanceCorrection(svc(), {
      periodId: PERIOD, employeeId: EMP, actorId: ADMIN, today: TODAY,
      correction: {
        attendance_date: DATE, corrected_check_in_at: c.corrected_check_in_at as string, corrected_check_out_at: c.corrected_check_out_at as string,
        day_treatment: 'auto', waive_late_arrival: false, waive_early_checkout: false, waive_missing_punch: false, remark: 'checked',
      },
    })
    assert.ok(r.ok)
    assert.equal(deducted(), 29)
  })

  test('the payslip lists it with both figures', async () => {
    await decide(APPROVE_15)
    const correction = current()[0] as never
    const [line] = await monthAttendanceDecisions(svc(), EMP, '2026-10-01', '2026-10-31', () => day('10:30', '18:35', { current: correction }))
    assert.equal(line.what, 'Came late · Company vehicle was late · asked 30 min')
    assert.deepEqual([line.charge_by_machine, line.charge_counted], [59, 29])
  })
})

test('salary not generated yet: saved now, used later', async () => {
  seed('none')
  assert.equal((await decide(APPROVE_15)).status, 200)
  const [c] = current()
  assert.equal(c.payroll_period_id, null)
  assert.equal(c.excused_late_minutes, 15)
  assert.equal(c.uses_machine_punches, true)
})

test('a locked month is refused, except to accept without a salary change', async () => {
  seed('locked')
  const r = await decide(APPROVE_15)
  assert.equal(r.status, 422)
  assert.match(String(r.body.error), /locked/)
  assert.equal(issue().status, 'pending')
  assert.equal((await decide({ ...APPROVE_15, effect: 'none' })).status, 200)
  assert.equal(current().length, 0)
})

describe('a request made in advance', () => {
  const admin = (): Caller => ({ svc: svc(), id: ADMIN, role: 'admin', team: null, isAdmin: true })
  const NOW = '2026-10-05T06:00:00Z'
  beforeEach(() => {
    seed('none')
    db.tables.attendance_requests = [{
      id: 'req', employee_id: EMP, request_type: 'late_arrival', start_date: DATE, end_date: DATE, expected_arrival_time: '10:30:00',
      reason_code: 'company_vehicle', status: 'pending', shift_start_at: istClockToUtc(DATE, '10:00'), submitted_at: NOW, original_submitted_at: NOW,
    }]
  })

  test('approved for the time asked: that time is excused, never a full waiver', async () => {
    const r = await decideRequest(admin(), 'req', { status: 'approved', pay_effect: 'full' }, NOW)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(current()[0].excused_late_minutes, 30)
    assert.equal(current()[0].waive_late_arrival, false)
    // An hour late after being allowed 30 minutes: the other 30 are charged.
    assert.equal(dayCharges(day('11:00', '18:35', { current: current()[0] as never })).counted, 59)
  })

  test('without a salary choice it stays permission only', async () => {
    assert.equal((await decideRequest(admin(), 'req', { status: 'approved' }, NOW)).status, 200)
    assert.equal(current().length, 0)
  })

  test('cancelled afterwards: the minutes are taken back', async () => {
    await decideRequest(admin(), 'req', { status: 'approved', pay_effect: 'part', pay_minutes: 20 }, NOW)
    assert.equal(current()[0].excused_late_minutes, 20)
    const r = await cancelRequest({ ...admin(), id: EMP, role: 'member', isAdmin: false }, 'req', {}, NOW)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(current()[0].excused_late_minutes, 0)
  })
})

/**
 * Three payroll rules decided by the owner on 2026-12-07 (one employee's November):
 *
 *   1. A waived early exit / late arrival means the day is judged as if the person
 *      was on time — not only that the charge line disappears.
 *   2. On a half-day holiday the presence limits come from the hours the working
 *      half owes: a half day only when there for less than half of it.
 *   3. The month's paid leave covers up to one leave's hours of late / early /
 *      missing-punch lines, earliest first, and part of the line that straddles the
 *      end of the allowance — instead of all or nothing.
 *
 * July 2026: Sundays fall on 5, 12, 19, 26. Salary 26,000 → ₹1,000 a day,
 * ₹117.647 an hour: 0.5 h = ₹59, 1 h = ₹118, 1.5 h = ₹176, 2 h = ₹235.
 *
 * Run:
 *   npx tsx --test src/lib/payroll/engine.leaveCoversHours.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { generatePayrollForEmployee } from './engine'
import { isSkip } from './types'
import type { EngineEmployee, EnginePeriod, EngineAttendanceRecord, EngineHoliday, EngineResult } from './types'
import type { AttendanceDayCorrection } from '../attendance/corrections'
import { DEFAULT_PAYROLL_SETTINGS, type PayrollSettings } from './settings'
import { explainLine } from './deductionExplanation'

const EMPLOYEE: EngineEmployee = {
  id: 'e1', monthly_salary: 26_000, payroll_active: true, joining_date: null, employment_type: 'permanent',
}
const PERIOD: EnginePeriod = { id: 'p1', payroll_month: 7, payroll_year: 2026, status: 'draft' }

const iso = (d: number) => `2026-07-${String(d).padStart(2, '0')}`
/** IST wall-clock on a July 2026 day → the UTC instant the import would have stored. */
const at = (d: number, hh: number, mm: number) => new Date(Date.UTC(2026, 6, d, hh, mm - 330)).toISOString()
const rec = (d: number, inH: number, inM: number, outH: number, outM: number): EngineAttendanceRecord => ({
  id: `r${d}`, attendance_date: iso(d), check_in_at: at(d, inH, inM), check_out_at: at(d, outH, outM),
})
const SUNDAYS = new Set([5, 12, 19, 26])
const WORKING = Array.from({ length: 31 }, (_, i) => i + 1).filter(d => !SUNDAYS.has(d))

/** A whole month of clean 10:00–18:30 days, with `special` days replacing theirs. */
function month(special: Record<number, EngineAttendanceRecord | null> = {}): EngineAttendanceRecord[] {
  return WORKING.flatMap(d => {
    if (d in special) return special[d] ? [special[d]!] : []
    return [rec(d, 10, 0, 18, 30)]
  })
}

function correction(d: number, o: Partial<AttendanceDayCorrection> = {}): AttendanceDayCorrection {
  return {
    attendance_date: iso(d), corrected_check_in_at: at(d, 10, 0), corrected_check_out_at: at(d, 18, 30),
    day_treatment: 'auto', waive_late_arrival: false, waive_early_checkout: false, waive_missing_punch: false, ...o,
  }
}

function run(
  attendance: EngineAttendanceRecord[],
  opts: { corrections?: AttendanceDayCorrection[]; holidays?: EngineHoliday[]; settings?: PayrollSettings } = {},
): EngineResult {
  const o = generatePayrollForEmployee(
    EMPLOYEE, PERIOD, attendance, opts.holidays ?? [], [], opts.corrections ?? [], opts.settings ?? DEFAULT_PAYROLL_SETTINGS,
  )
  assert.ok(!isSkip(o))
  return o as EngineResult
}
const day = (r: EngineResult, d: number) => r.day_results.find(x => x.date === iso(d))!
const linesOn = (r: EngineResult, d: number) => r.deduction_lines.filter(l => l.line_date === iso(d))
/** A month whose one leave is already spent on an absence, so it cannot cover hourly lines. */
const SPENT = { 8: null }
const half = (d: number, half_session: 'first_half' | 'second_half'): EngineHoliday =>
  ({ holiday_date: iso(d), holiday_type: 'half_day', half_session })

// ─── 1. A waiver means "on time" ──────────────────────────────────────────────

describe('a waived early exit counts the person as staying till office end', () => {
  // 10:19 → 16:06 is 4h47 after lunch: under the 5 h a present day needs, so a half day.
  const SHORT = rec(21, 10, 19, 16, 6)

  test('without the waiver the day is a half day', () => {
    const r = run(month({ ...SPENT, 21: SHORT }), { corrections: [correction(21, { corrected_check_in_at: at(21, 10, 19), corrected_check_out_at: at(21, 16, 6) })] })
    assert.equal(day(r, 21).classification, 'half_day')
  })

  test('with the waiver the day is present and only the late arrival is charged', () => {
    const r = run(month({ ...SPENT, 21: SHORT }), {
      corrections: [correction(21, { corrected_check_in_at: at(21, 10, 19), corrected_check_out_at: at(21, 16, 6), waive_early_checkout: true })],
    })
    assert.equal(day(r, 21).classification, 'present_with_shortfall')
    const lines = linesOn(r, 21)
    assert.deepEqual(lines.map(l => l.deduction_type), ['late_arrival'])
    assert.equal(lines[0].hours_deducted, 0.5, '19 minutes past 10:00 rounds up to half an hour')
    assert.equal(lines[0].amount_deducted, 59)
  })

  test('the day still shows the real punches, not the adjusted ones', () => {
    const r = run(month({ ...SPENT, 21: SHORT }), {
      corrections: [correction(21, { corrected_check_in_at: at(21, 10, 19), corrected_check_out_at: at(21, 16, 6), waive_early_checkout: true })],
    })
    assert.equal(day(r, 21).check_out_at, at(21, 16, 6))
    assert.equal(day(r, 21).check_in_at, at(21, 10, 19))
  })

  test('an early exit after office end is untouched, and a missing punch is not adjusted', () => {
    const r = run(month({ ...SPENT, 21: rec(21, 10, 0, 19, 0) }), { corrections: [correction(21, { corrected_check_out_at: at(21, 19, 0), waive_early_checkout: true })] })
    assert.equal(day(r, 21).classification, 'full_present')
    const lone = run(month({ ...SPENT, 21: null }), {
      corrections: [correction(21, { corrected_check_in_at: at(21, 10, 0), corrected_check_out_at: null, waive_early_checkout: true })],
    })
    assert.equal(day(lone, 21).classification, 'missing_punch')
  })
})

describe('a waived late arrival counts the person as arriving at the start of the day', () => {
  const LATE = rec(21, 11, 30, 18, 30)
  const corr = (o: Partial<AttendanceDayCorrection>) => correction(21, { corrected_check_in_at: at(21, 11, 30), ...o })

  test('charged when not waived', () => {
    const lines = linesOn(run(month({ ...SPENT, 21: LATE }), { corrections: [corr({})] }), 21)
    assert.deepEqual(lines.map(l => [l.deduction_type, l.hours_deducted]), [['late_arrival', 1.5]])
  })

  test('judged as on time when waived: a full day, no line', () => {
    const r = run(month({ ...SPENT, 21: LATE }), { corrections: [corr({ waive_late_arrival: true })] })
    assert.equal(day(r, 21).classification, 'full_present')
    assert.deepEqual(linesOn(r, 21), [])
  })

  test('a day treatment other than auto still settles the day on its own', () => {
    const r = run(month({ ...SPENT, 21: LATE }), { corrections: [corr({ day_treatment: 'half_day', waive_late_arrival: true })] })
    assert.equal(day(r, 21).classification, 'half_day')
  })
})

describe('on a half-day holiday a waiver is judged against the working half', () => {
  test('an early exit waived in the morning means staying till 13:00', () => {
    const holidays = [half(21, 'second_half')]
    const corr = correction(21, { corrected_check_in_at: at(21, 10, 0), corrected_check_out_at: at(21, 11, 15) })
    assert.equal(day(run(month({ ...SPENT, 21: rec(21, 10, 0, 11, 15) }), { holidays, corrections: [corr] }), 21).classification, 'half_day')
    const r = run(month({ ...SPENT, 21: rec(21, 10, 0, 11, 15) }), { holidays, corrections: [{ ...corr, waive_early_checkout: true }] })
    assert.equal(day(r, 21).classification, 'full_present')
    assert.deepEqual(linesOn(r, 21), [])
  })
})

// ─── 2. Half-day holiday limits come from the owed window ────────────────────

describe('half-day holiday, afternoon off: the morning (10:00–13:00, 3 h) is owed', () => {
  const holidays = [half(21, 'second_half')]

  test('arriving at 11:07 and staying to lunch is present, 1.5 h late — not a half day', () => {
    const r = run(month({ ...SPENT, 21: rec(21, 11, 7, 13, 47) }), { holidays })
    assert.equal(day(r, 21).classification, 'present_with_shortfall')
    const lines = linesOn(r, 21)
    assert.deepEqual(lines.map(l => [l.deduction_type, l.hours_deducted, l.amount_deducted]), [['late_arrival', 1.5, 176]])
  })

  test('being there for less than half the window (arriving after 11:30) is a half day', () => {
    const r = run(month({ ...SPENT, 21: rec(21, 11, 31, 13, 0) }), { holidays })
    assert.equal(day(r, 21).classification, 'half_day')
    assert.equal(linesOn(r, 21).map(l => l.amount_deducted).join(), '500')
  })

  test('exactly half the window is present', () => {
    assert.equal(day(run(month({ ...SPENT, 21: rec(21, 11, 30, 13, 0) }), { holidays }), 21).classification, 'present_with_shortfall')
  })

  test('the half-day charge itself is unchanged: half a day', () => {
    assert.equal(linesOn(run(month({ ...SPENT, 21: null }), { holidays }), 21)[0].amount_deducted, 500)
  })
})

describe('half-day holiday, morning off: the afternoon (14:00–18:30, 4.5 h) is owed', () => {
  const holidays = [half(21, 'first_half')]
  test('2.25 h is the line between present and a half day', () => {
    assert.equal(day(run(month({ ...SPENT, 21: rec(21, 16, 15, 18, 30) }), { holidays }), 21).classification, 'present_with_shortfall')
    assert.equal(day(run(month({ ...SPENT, 21: rec(21, 16, 16, 18, 30) }), { holidays }), 21).classification, 'half_day')
  })
})

// ─── 3. The leave covers part of the hourly lines ────────────────────────────

/** Five days late by 2 h each (in at 12:00): 10 h of lateness, one leave covers 8.5 h. */
const FIVE_LATE = { 1: rec(1, 12, 0, 18, 30), 2: rec(2, 12, 0, 18, 30), 3: rec(3, 12, 0, 18, 30), 4: rec(4, 12, 0, 18, 30), 6: rec(6, 12, 0, 18, 30) }

describe('the leave covers the earliest hours first, and part of the line that straddles the end', () => {
  const r = run(month(FIVE_LATE))

  test('the leave is spent, and says it covered hourly lines', () => {
    assert.equal(r.paid_leave_available, 1)
    assert.equal(r.paid_leave_used, 1)
    assert.equal(r.leave_absorbed_deductions, true)
  })

  test('the first four lines (8 h) are company paid at ₹0', () => {
    for (const d of [1, 2, 3, 4]) {
      const [l] = linesOn(r, d)
      assert.equal(l.waived_by, 'paid_leave')
      assert.equal(l.amount_deducted, 0)
    }
  })

  test('the fifth line (2 h) is covered for 0.5 h and charged for the 1.5 h left', () => {
    const [l] = linesOn(r, 6)
    assert.equal(l.waived_by, 'paid_leave')
    assert.equal(l.hours_deducted, 1.5)
    assert.equal(l.amount_deducted, 176)
    assert.equal(l.explain?.gross_amount, 235, 'the popup keeps what the rule found')
  })

  test('the total is the sum of the lines, and nothing else is charged', () => {
    assert.equal(r.total_deductions, 176)
    assert.equal(r.deduction_lines.reduce((s, l) => s + l.amount_deducted, 0), r.total_deductions)
  })

  test('lines are spent by date even when the attendance arrives out of order', () => {
    const shuffled = month(FIVE_LATE).reverse()
    const rr = run(shuffled)
    assert.equal(rr.total_deductions, 176)
    assert.equal(linesOn(rr, 6)[0].amount_deducted, 176)
    assert.equal(linesOn(rr, 1)[0].amount_deducted, 0)
  })

  test('the part-covered line explains itself as part covered', () => {
    const e = explainLine(linesOn(r, 6)[0])
    assert.equal(e.partlyCovered, true)
    assert.equal(e.companyPaid, false)
    assert.equal(e.coverageNote, 'Part covered by company paid leave')
    assert.equal(e.title, 'Late Arrival')
    assert.equal(e.amount, 176)
    assert.match(e.rule, /earliest late, early-exit and missing-punch time/)
    assert.match(e.rule, /rounds up to 2h/, 'the rule sentence is read from the whole line, not the part left')
  })
})

describe('when the hourly lines fit inside one leave, all of them are covered as before', () => {
  test('three 2 h lines (6 h) cost nothing', () => {
    const r = run(month({ 1: rec(1, 12, 0, 18, 30), 2: rec(2, 12, 0, 18, 30), 3: rec(3, 12, 0, 18, 30) }))
    assert.equal(r.total_deductions, 0)
    assert.ok(r.deduction_lines.every(l => l.waived_by === 'paid_leave' && l.amount_deducted === 0))
  })
})

describe('the allowance in hours is the setting, not a constant', () => {
  test('with 4.25 h per leave, 10 h of lateness leaves 5.75 h charged', () => {
    const settings = { ...DEFAULT_PAYROLL_SETTINGS, hours_per_paid_leave: 4.25 }
    const r = run(month(FIVE_LATE), { settings })
    // 2 h + 2 h covered, the third line covered for 0.25 h (1.75 h left), the rest in full.
    assert.equal(linesOn(r, 3)[0].hours_deducted, 1.75)
    assert.equal(r.total_deductions, 206 + 235 + 235)
  })
})

describe('the earlier stages still come first', () => {
  test('a leave that covers an absent day is not also spent on hours', () => {
    const r = run(month({ ...FIVE_LATE, 8: null }))
    assert.equal(r.paid_leave_used, 1)
    assert.equal(r.leave_absorbed_deductions, false)
    // every late line is charged in full: 5 × ₹235; the absent day is the company's.
    assert.equal(r.deduction_lines.filter(l => l.deduction_type === 'late_arrival').reduce((s, l) => s + l.amount_deducted, 0), 5 * 235)
    assert.equal(linesOn(r, 8)[0].amount_deducted, 0)
  })

  test('two half days are covered instead of hours, as before', () => {
    const r = run(month({ ...FIVE_LATE, 8: rec(8, 10, 0, 13, 0), 9: rec(9, 10, 0, 13, 0) }))
    assert.equal(r.leave_absorbed_deductions, false)
    assert.equal(r.deduction_lines.filter(l => l.deduction_type === 'half_day').every(l => l.amount_deducted === 0), true)
  })

  test('no leave earned, nothing is covered', () => {
    // 10 days present is below the 11-day line for the half leave.
    const few = WORKING.slice(0, 10).map(d => rec(d, 12, 0, 18, 30))
    const r = run(few)
    assert.equal(r.paid_leave_available, 0)
    assert.equal(r.leave_absorbed_deductions, false)
  })
})

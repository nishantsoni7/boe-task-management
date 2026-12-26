// Apply one attendance correction and recalculate that employee's payroll.
//
// THE ONE PATH THAT CHANGES WHAT PAYROLL CHARGES FOR A DAY. It was the body of
// POST /api/payroll/attendance-correction; it lives here so the Payroll review
// (src/app/api/attendance-requests/reconciliation) can apply a reviewed
// decision through exactly the same steps instead of a second implementation:
//
//   lock refusal → before/after engine runs → supersede + insert correction
//   (history kept) → BOE Credits coverage reconciled → result regenerated
//
// The raw biometric row in attendance_records is never touched. The caller is
// responsible for WHO may do this (admin) and for validating the input; this
// module refuses a locked period itself, so no caller can forget to.
//
// One deliberate change from the route it came from: recalculation now uses the
// settings pinned to the period (settingsForPeriod), the same rule full
// generation uses. The route passed nothing, so it recalculated a corrected
// employee under DEFAULT_PAYROLL_SETTINGS while everyone else in the month was
// calculated under the period's snapshot — and the next full regeneration would
// then move that employee's figures again. See ATTENDANCE_REQUESTS.md §5.

import { generatePayrollForEmployee } from './engine'
import { isSkip } from './types'
import type { EngineEmployee, EngineDay } from './types'
import {
  fetchPeriod,
  fetchEmployee,
  fetchAttendanceForPeriod,
  fetchHolidaysForPeriod,
  fetchPendingAdjustments,
  fetchCurrentCorrections,
  fetchActiveAttendanceRedemptions,
  createGenerationRow,
  writeEngineResult,
  markAdjustmentsApplied,
  finalizeGenerationRow,
} from './store'
import { toEngineCorrection, buildCorrectionAudit, type DaySnapshot, type ValidatedCorrection } from './correctionRules'
import { excusedMinutes, type AttendanceDayCorrection } from '../attendance/corrections'
import { reconcileAttendanceCoverage } from './creditCoverage'
import { fetchActiveSettings, fetchPeriodSettingsContext, settingsForPeriod } from './settingsStore'
import { isPayrollMonthComplete, monthInProgressMessage } from './periodCompletion'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Svc = any

export type CorrectionApplied = {
  ok: true
  correction_id: string
  attendance_date: string
  before: DaySnapshot
  after: DaySnapshot
  net_salary: number
  total_deductions: number
}
export type CorrectionRefused = { ok: false; status: number; error: string }

export async function applyAttendanceCorrection(
  svc: Svc,
  input: { periodId: string; employeeId: string; correction: ValidatedCorrection; actorId: string; /** IST date; defaults to now. */ today?: string },
): Promise<CorrectionApplied | CorrectionRefused> {
  const { periodId, employeeId, actorId } = input
  let { correction } = input

  let period: Awaited<ReturnType<typeof fetchPeriod>>
  try { period = await fetchPeriod(svc, periodId) }
  catch { return { ok: false, status: 404, error: 'Payroll period not found' } }

  // A locked month is final here, whatever the caller checked.
  if ((period.status as string) === 'locked') {
    return { ok: false, status: 422, error: 'Payroll for this period is locked. Attendance can no longer be corrected.' }
  }

  // A correction recalculates and WRITES the month's result, so it obeys the
  // same month-end rule as generation.
  if (!isPayrollMonthComplete(period.payroll_year, period.payroll_month, input.today)) {
    return { ok: false, status: 422, error: monthInProgressMessage(period.payroll_year, period.payroll_month, 'corrected') }
  }

  // The date must belong to the period being corrected, or the recalculation
  // would write a result that does not contain the change.
  const [dYear, dMonth] = correction.attendance_date.split('-').map(Number)
  if (dYear !== period.payroll_year || dMonth !== period.payroll_month) {
    return { ok: false, status: 400, error: 'The attendance date is not inside this payroll period.' }
  }

  const employee = await fetchEmployee(svc, employeeId)
  if (!employee) return { ok: false, status: 404, error: 'Employee not found' }

  let attendance:  Awaited<ReturnType<typeof fetchAttendanceForPeriod>>
  let holidays:    Awaited<ReturnType<typeof fetchHolidaysForPeriod>>
  let adjustments: Awaited<ReturnType<typeof fetchPendingAdjustments>>
  let existing:    Awaited<ReturnType<typeof fetchCurrentCorrections>>
  let redemptions: Awaited<ReturnType<typeof fetchActiveAttendanceRedemptions>>
  let settings:    ReturnType<typeof settingsForPeriod>
  try {
    let active: Awaited<ReturnType<typeof fetchActiveSettings>>
    let periodCtx: Awaited<ReturnType<typeof fetchPeriodSettingsContext>>
    ;[attendance, holidays, adjustments, existing, redemptions, active, periodCtx] = await Promise.all([
      fetchAttendanceForPeriod(svc, employeeId, period.payroll_month, period.payroll_year),
      fetchHolidaysForPeriod(svc, period.payroll_month, period.payroll_year),
      fetchPendingAdjustments(svc, employeeId, periodId, period.payroll_month, period.payroll_year),
      fetchCurrentCorrections(svc, employeeId, period.payroll_month, period.payroll_year),
      // Days the employee covered with BOE Credits stay covered through a
      // correction; the recalculation below must not charge them again.
      fetchActiveAttendanceRedemptions(svc, employeeId, period.payroll_month, period.payroll_year),
      fetchActiveSettings(svc),
      fetchPeriodSettingsContext(svc, periodId),
    ])
    settings = settingsForPeriod(periodCtx, active.settings)
  } catch (e) {
    return { ok: false, status: 500, error: String(e) }
  }

  const run = (
    corrections: Parameters<typeof generatePayrollForEmployee>[5],
    coverage: Parameters<typeof generatePayrollForEmployee>[7] = redemptions,
  ) =>
    generatePayrollForEmployee(employee as EngineEmployee, period, attendance, holidays, adjustments, corrections, settings, coverage)

  const before = run(existing)
  if (isSkip(before)) {
    return { ok: false, status: 422, error: `Payroll cannot be calculated for this employee (${before.reason}).` }
  }
  const beforeSnapshot = snapshotDay(before.day_results, correction.attendance_date, before.net_salary)

  const previous = existing.find(c => c.attendance_date === correction.attendance_date) ?? null
  correction = keepApprovedMinutes(correction, previous)

  const nextCorrections = [
    ...existing.filter(c => c.attendance_date !== correction.attendance_date),
    toEngineCorrection(correction),
  ]
  const after = run(nextCorrections)
  if (isSkip(after)) {
    return { ok: false, status: 422, error: `Payroll cannot be calculated for this employee (${after.reason}).` }
  }
  const afterSnapshot = snapshotDay(after.day_results, correction.attendance_date, after.net_salary)

  // ── Write ─────────────────────────────────────────────────────────────────
  const saved = await writeCorrection(svc, {
    employeeId, actorId, periodId, correction,
    previousId: previous?.id ?? null,
    audit: buildCorrectionAudit(beforeSnapshot, afterSnapshot),
  })
  if (!saved.ok) return saved
  const correctionId = saved.id

  // ── BOE Credits coverage follows the corrected attendance ─────────────────
  let settled = after
  try {
    const reconciled = await reconcileAttendanceCoverage(svc, {
      employeeId,
      periodId,
      month: period.payroll_month,
      year:  period.payroll_year,
      actorId: actorId,
      run: coverage => run(nextCorrections, coverage),
    })
    if (!isSkip(reconciled.outcome)) settled = reconciled.outcome
    for (const f of reconciled.failures) {
      console.error('[payroll/attendance-correction] credit coverage:', f.action.action, f.error)
    }
  } catch (e) {
    await rollback(svc, correctionId, previous?.id)
    return {
      ok: false,
      status: 500,
      error: 'The correction was not saved: the BOE Credits coverage for this month could not be reconciled. ' +
        `Nothing was changed. (${String(e)})`,
    }
  }

  // ── Recalculate ───────────────────────────────────────────────────────────
  try {
    const generationId = await createGenerationRow(svc, periodId, actorId)
    const resultId     = await writeEngineResult(svc, generationId, settled)
    await markAdjustmentsApplied(svc, settled.applied_adjustment_ids, resultId, periodId)
    await finalizeGenerationRow(svc, generationId, {
      status: 'done',
      employee_count: 1,
      skipped_count: 0,
      failed_employee_ids: [],
    }).catch(err => console.error('[payroll/attendance-correction] finalizeGenerationRow:', err))
  } catch (e) {
    await rollback(svc, correctionId, previous?.id)
    return {
      ok: false,
      status: 500,
      error: 'The correction was not saved: payroll could not be recalculated. ' +
        `Nothing was changed. (${String(e)})`,
    }
  }

  return {
    ok: true,
    correction_id: correctionId,
    attendance_date: correction.attendance_date,
    before: beforeSnapshot,
    after:  afterSnapshot,
    net_salary: settled.net_salary,
    total_deductions: settled.total_deductions,
  }
}

/**
 * Retire the day's current correction and insert the new version.
 *
 * Order is forced by the partial unique index on (user_id, attendance_date)
 * WHERE is_current: retire the previous version BEFORE inserting the new one.
 * There is no transaction spanning the two, so a failed insert puts the
 * previous correction back by hand.
 */
async function writeCorrection(
  svc: Svc,
  { employeeId, actorId, periodId, correction, previousId, audit }: {
    employeeId: string
    actorId: string
    periodId: string | null
    correction: ValidatedCorrection
    previousId: string | null
    audit: Record<string, unknown>
  },
): Promise<{ ok: true; id: string } | CorrectionRefused> {
  if (previousId) {
    const { error: supersedeErr } = await svc
      .from('attendance_day_corrections')
      .update({ is_current: false, superseded_at: new Date().toISOString() })
      .eq('id', previousId)
      .eq('is_current', true)
    if (supersedeErr) {
      return { ok: false, status: 500, error: `Failed to retire the previous correction: ${supersedeErr.message}` }
    }
  }

  const { data: inserted, error: insertErr } = await svc
    .from('attendance_day_corrections')
    .insert({
      user_id:                employeeId,
      attendance_date:        correction.attendance_date,
      corrected_check_in_at:  correction.corrected_check_in_at,
      corrected_check_out_at: correction.corrected_check_out_at,
      day_treatment:          correction.day_treatment,
      waive_late_arrival:     correction.waive_late_arrival,
      waive_early_checkout:   correction.waive_early_checkout,
      waive_missing_punch:    correction.waive_missing_punch,
      remark:                 correction.remark,
      payroll_period_id:      periodId,
      corrected_by:           actorId,
      // Named only when an approval set them, so the correction form keeps
      // working on a database that does not have the columns yet.
      ...(hasApprovalFields(correction) ? {
        excused_late_minutes:  correction.excused_late_minutes  ?? 0,
        excused_early_minutes: correction.excused_early_minutes ?? 0,
        uses_machine_punches:  correction.uses_machine_punches  ?? false,
        decision_source:       correction.decision_source ?? null,
      } : {}),
      ...audit,
    })
    .select('id')
    .single()

  if (insertErr || !inserted) {
    if (previousId) await restorePrevious(svc, previousId)
    const duplicate = (insertErr?.code === '23505')
    return {
      ok: false,
      status: duplicate ? 409 : 500,
      error: duplicate
        ? 'This date was corrected by someone else a moment ago. Reload and try again.'
        : `Failed to save the correction: ${insertErr?.message ?? 'unknown error'}`,
    }
  }

  const correctionId = (inserted as { id: string }).id

  if (previousId) {
    const { error: linkErr } = await svc
      .from('attendance_day_corrections')
      .update({ superseded_by: correctionId })
      .eq('id', previousId)
    if (linkErr) console.error('[payroll/attendance-correction] superseded_by link:', linkErr.message)
  }

  return { ok: true, id: correctionId }
}

function hasApprovalFields(c: ValidatedCorrection): boolean {
  return !!(c.excused_late_minutes || c.excused_early_minutes || c.uses_machine_punches || c.decision_source)
}

/**
 * The correction form and the month review know nothing about approved minutes,
 * so saving one of them must not silently take an approval away. A waiver of
 * the same side, or a day treatment, replaces it.
 */
function keepApprovedMinutes(next: ValidatedCorrection, previous: AttendanceDayCorrection | null): ValidatedCorrection {
  if (!previous || next.day_treatment !== 'auto' || next.excused_late_minutes !== undefined || next.excused_early_minutes !== undefined) return next
  const late  = next.waive_late_arrival   ? 0 : excusedMinutes(previous, 'late')
  const early = next.waive_early_checkout ? 0 : excusedMinutes(previous, 'early')
  return late || early ? { ...next, excused_late_minutes: late, excused_early_minutes: early } : next
}

/**
 * Save a correction for a month whose salary has NOT been generated yet. There
 * is no result to recalculate: generation reads the day's current correction
 * (fetchCurrentCorrections), so the change is counted when it runs.
 *
 * The caller has checked the month: a generated one must go through
 * applyAttendanceCorrection above, and a locked one is refused.
 */
export async function saveCorrectionBeforePayroll(
  svc: Svc,
  input: {
    employeeId: string
    actorId: string
    correction: ValidatedCorrection
    previousId: string | null
    /** The day's charge before and after, for the audit columns. */
    chargeBefore: number
    chargeAfter: number
  },
): Promise<{ ok: true; id: string } | CorrectionRefused> {
  return writeCorrection(svc, {
    employeeId: input.employeeId,
    actorId: input.actorId,
    periodId: null,
    correction: input.correction,
    previousId: input.previousId,
    audit: { original_deduction_amount: input.chargeBefore, revised_deduction_amount: input.chargeAfter },
  })
}

function snapshotDay(days: EngineDay[], date: string, netSalary: number): DaySnapshot {
  const day = days.find(d => d.date === date)
  return {
    check_in_at:      day?.check_in_at  ?? null,
    check_out_at:     day?.check_out_at ?? null,
    classification:   day?.classification ?? null,
    deduction_amount: day?.total_deduction_amount ?? 0,
    net_salary:       netSalary,
  }
}

/**
 * Undo the correction write after a failed recalculation. Deleting the new row
 * is sound: it never took effect, so keeping it would misrepresent payroll as
 * corrected when it is not.
 */
async function rollback(svc: Svc, correctionId: string, previousId?: string): Promise<void> {
  try {
    await svc.from('attendance_day_corrections').delete().eq('id', correctionId)
    if (previousId) await restorePrevious(svc, previousId)
  } catch (e) {
    console.error('[payroll/attendance-correction] rollback failed:', e)
  }
}

async function restorePrevious(svc: Svc, previousId: string): Promise<void> {
  const { error } = await svc
    .from('attendance_day_corrections')
    .update({ is_current: true, superseded_at: null, superseded_by: null })
    .eq('id', previousId)
  if (error) console.error('[payroll/attendance-correction] restorePrevious failed:', error.message)
}

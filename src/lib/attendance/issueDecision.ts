// The attendance correction an admin's decision becomes, and what the day costs
// before and after it.
//
// Owner, 2026-12-26: the admin approves all of it, part of it, or rejects it, and
// an approval changes the salary by itself. "30 minutes late, 15 approved"
// deducts exactly the other 15.
//
// Pure: no Supabase, no React. The server half is ./issueDecisionService.ts.

import type { AttendanceDayCorrection } from './corrections'
import type { ValidatedCorrection } from '../payroll/correctionRules'
import type { EngineAttendanceRecord, HolidayHalfSession } from '../payroll/types'
import type { PayrollSettings } from '../payroll/settings'
import { dayChargeBeforeLeave } from '../payroll/engine'
import { buildHalfWindowSettings } from '../payroll/halfDayHoliday'
import { formatRupees } from '../payroll/money'
import { istClockToUtc, istMinutesOfDay } from '../istDate'
import type { DecisionEffect, IssueDecision, IssueKind } from './issues'

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

// ─── The day it is decided on ────────────────────────────────────────────────

export type DecisionDay = {
  date: string
  record: EngineAttendanceRecord | undefined
  current: (AttendanceDayCorrection & { decision_source?: string | null }) | undefined
  monthlySalary: number
  settings: PayrollSettings
  halfDaySession: HolidayHalfSession | undefined
}

const charge = (day: DecisionDay, correction: AttendanceDayCorrection | undefined): number =>
  dayChargeBeforeLeave(day.date, day.record, day.monthlySalary, day.settings, correction, day.halfDaySession)

/** Minutes late / early by the punches payroll reads. 0 when on time, null when that punch is missing. */
export function actualMinutes(day: DecisionDay, kind: 'late_arrival' | 'early_departure'): number | null {
  const s = day.halfDaySession ? buildHalfWindowSettings(day.halfDaySession, day.settings) : day.settings
  const stated = day.current && !day.current.uses_machine_punches ? day.current : null
  const inAt  = stated ? stated.corrected_check_in_at  : day.record?.check_in_at  ?? null
  const outAt = stated ? stated.corrected_check_out_at : day.record?.check_out_at ?? null
  if (kind === 'late_arrival') return inAt == null ? null : Math.max(0, istMinutesOfDay(inAt) - s.scheduled_in_minutes)
  return outAt == null ? null : Math.max(0, s.scheduled_out_minutes - istMinutesOfDay(outAt))
}

export type PlannedCorrection = {
  correction: ValidatedCorrection
  /** The effect after "15 of 15 minutes" is read as all of it. */
  effect: DecisionEffect
  minutes: number | null
  charge_now: number
  charge_after: number
}

/**
 * The correction one decision becomes, and what the day costs before and after.
 *
 * It starts from what already stands for the day, so approving the late arrival
 * does not undo an earlier approval of the early exit. It refuses to overwrite a
 * day an admin set by hand, and never leaves the employee worse off than the
 * machine's record would.
 */
export function planDecision(
  day: DecisionDay,
  decision: Pick<IssueDecision, 'kind' | 'effect' | 'minutes' | 'in_time' | 'out_time'>,
  opts: {
    remark: string
    source: 'issue' | 'request'
    /** The kind this same issue was approved as before, when it is being changed. */
    previousKind?: IssueKind | null
    /** Decided before the day happened: there is no punch to measure against yet. */
    advance?: boolean
  },
): Parsed<PlannedCorrection> {
  const { current, record } = day
  const { kind } = decision
  let { effect, minutes } = decision

  if (current && current.day_treatment !== 'auto' && !current.decision_source)
    return { ok: false, error: 'This day was already set by hand in an attendance correction. Change it there first.' }

  const keep = current?.day_treatment === 'auto' ? current : undefined
  const stated = !!keep && !keep.uses_machine_punches
  const next: ValidatedCorrection = {
    attendance_date: day.date,
    corrected_check_in_at:  stated ? keep!.corrected_check_in_at  : record?.check_in_at  ?? null,
    corrected_check_out_at: stated ? keep!.corrected_check_out_at : record?.check_out_at ?? null,
    day_treatment: 'auto',
    waive_late_arrival:    keep?.waive_late_arrival   ?? false,
    waive_early_checkout:  keep?.waive_early_checkout ?? false,
    waive_missing_punch:   keep?.waive_missing_punch  ?? false,
    excused_late_minutes:  keep?.excused_late_minutes  ?? 0,
    excused_early_minutes: keep?.excused_early_minutes ?? 0,
    uses_machine_punches:  !stated,
    decision_source: opts.source,
    remark: opts.remark,
  }
  const clear = (k: IssueKind | null | undefined) => {
    if (k === 'late_arrival')    { next.waive_late_arrival = false;   next.excused_late_minutes = 0 }
    if (k === 'early_departure') { next.waive_early_checkout = false; next.excused_early_minutes = 0 }
    if (k === 'missed_punch')    next.waive_missing_punch = false
  }
  clear(opts.previousKind)
  clear(kind)

  if ((kind === 'late_arrival' || kind === 'early_departure') && (effect === 'full' || effect === 'part')) {
    if (!opts.advance) {
      const actual = actualMinutes(day, kind)
      const word = kind === 'late_arrival' ? 'late' : 'early'
      if (actual === null) return { ok: false, error: `There is no punch on record to show how ${word} this was. Choose "Missed a punch" and give the actual time.` }
      if (actual === 0) return { ok: false, error: `The record does not show them ${word} that day, so there is nothing to approve.` }
      if (effect === 'part' && minutes! >= actual) { effect = 'full'; minutes = null }
    }
    if (kind === 'late_arrival') {
      if (effect === 'full') next.waive_late_arrival = true
      else next.excused_late_minutes = minutes!
    } else {
      if (effect === 'full') next.waive_early_checkout = true
      else next.excused_early_minutes = minutes!
    }
  } else if (kind === 'missed_punch' && effect === 'full') {
    next.waive_missing_punch = true
  } else if (effect === 'full_day') {
    next.day_treatment = 'full_day'
  } else if (effect === 'times') {
    if (decision.in_time)  next.corrected_check_in_at  = istClockToUtc(day.date, decision.in_time)
    if (decision.out_time) next.corrected_check_out_at = istClockToUtc(day.date, decision.out_time)
    next.uses_machine_punches = false
    const { corrected_check_in_at: a, corrected_check_out_at: b } = next
    if (a && b && new Date(b).getTime() <= new Date(a).getTime())
      return { ok: false, error: 'The time out must be later than the time in.' }
  }

  const now = charge(day, current)
  const after = charge(day, next)
  const byMachine = charge(day, undefined)
  if (!opts.advance && after > Math.max(now, byMachine))
    return { ok: false, error: `This would deduct more than now (${formatRupees(after)} instead of ${formatRupees(now)}). Check the time.` }

  return { ok: true, value: { correction: next, effect, minutes, charge_now: now, charge_after: after } }
}

/** What a day costs by the machine's record alone, and as payroll counts it now. */
export function dayCharges(day: DecisionDay): { by_machine: number; counted: number } {
  return { by_machine: charge(day, undefined), counted: charge(day, day.current) }
}

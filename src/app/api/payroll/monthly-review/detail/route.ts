// GET /api/payroll/monthly-review/detail?year=&month=&employee_id=
//
// Runs the payroll engine in preview mode for one employee and returns
// day-level classification results alongside the monthly summary.
// Payroll module access required — admin, or a member named in Control Center →
// Module Visibility → Custom. Same decision the launcher and PayrollGuard use.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { generatePayrollForEmployee } from '@/lib/payroll/engine'
import { calendarThroughFor } from '@/lib/payroll/periodCompletion'
import {
  adjustmentScope,
  fetchAttendanceForPeriod,
  fetchHolidaysForPeriod,
  fetchCurrentCorrections,
  fetchActiveAttendanceRedemptions,
} from '@/lib/payroll/store'
import { toSignedAdjustments, type StoredAdjustment } from '@/lib/payroll/adjustments'
import { isSkip } from '@/lib/payroll/types'
import type { EngineEmployee } from '@/lib/payroll/types'
import { fetchPreviewContext } from '@/lib/payroll/settingsStore'
import { previewSettlement } from '@/lib/payroll/settlementStore'

type EmployeeRow = EngineEmployee & {
  full_name: string
  employee_code: string | null
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth
  const svc = auth.svc

  const yearParam       = req.nextUrl.searchParams.get('year')
  const monthParam      = req.nextUrl.searchParams.get('month')
  const employeeIdParam = req.nextUrl.searchParams.get('employee_id')

  if (!yearParam || !monthParam || !employeeIdParam)
    return NextResponse.json({ error: 'year, month, and employee_id are required' }, { status: 400 })

  const year  = parseInt(yearParam,  10)
  const month = parseInt(monthParam, 10)
  if (isNaN(year) || isNaN(month) || month < 1 || month > 12)
    return NextResponse.json({ error: 'Invalid year or month' }, { status: 400 })

  // Fetch the employee
  const { data: emp, error: empErr } = await svc
    .from('users')
    .select('id, full_name, employee_code, monthly_salary, payroll_active, joining_date, employment_type')
    .eq('id', employeeIdParam)
    .single()

  if (empErr || !emp)
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 })

  const employee = emp as EmployeeRow

  const previewPeriod = {
    id: 'preview',
    payroll_month: month,
    payroll_year: year,
    status: 'draft' as const,
  }

  let attendance:   Awaited<ReturnType<typeof fetchAttendanceForPeriod>>
  let holidays:     Awaited<ReturnType<typeof fetchHolidaysForPeriod>>
  let corrections:  Awaited<ReturnType<typeof fetchCurrentCorrections>> = []
  let redemptions:  Awaited<ReturnType<typeof fetchActiveAttendanceRedemptions>> = []
  let adjustments:  (StoredAdjustment & { status: string; advance_id: string | null })[] = []
  let context:      Awaited<ReturnType<typeof fetchPreviewContext>>
  let settle:       Awaited<ReturnType<typeof previewSettlement>>
  // Same rule as the month preview: an in-progress month stops at yesterday (IST).
  const calendarThrough = calendarThroughFor(year, month)
  try {
    // First, because which adjustments and which settings both depend on it.
    context = await fetchPreviewContext(svc, month, year)
    const [att, hols, corr, redeemed, settlement, adjResult] = await Promise.all([
      fetchAttendanceForPeriod(svc, employee.id, month, year),
      fetchHolidaysForPeriod(svc, month, year),
      fetchCurrentCorrections(svc, employee.id, month, year),
      fetchActiveAttendanceRedemptions(svc, employee.id, month, year),
      previewSettlement(svc, { periodId: context.periodId, month, year, monthEnded: calendarThrough == null }),
      svc
        .from('payroll_pending_adjustments')
        .select('id, adjustment_type, amount, description, status, advance_id')
        .eq('employee_id', employee.id)
        .or(adjustmentScope(context.periodId, month, year))
        .order('created_at', { ascending: false }),
    ])
    attendance  = att
    holidays    = hols
    corrections = corr
    redemptions = redeemed
    settle      = settlement
    if (adjResult.error) throw new Error(adjResult.error.message)
    adjustments = (adjResult.data ?? []) as typeof adjustments
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }

  // The preview must show the same figures the generated payroll will, so it
  // applies the same settings, manual corrections and BOE Credits coverage, and
  // reads an adjustment through the same conversion.
  const outcome = generatePayrollForEmployee(employee, previewPeriod, attendance, holidays, toSignedAdjustments(adjustments), corrections, context.settings, redemptions, { calendarThrough })

  if (isSkip(outcome)) {
    return NextResponse.json({
      employee: {
        id:            employee.id,
        full_name:     employee.full_name,
        employee_code: employee.employee_code,
        monthly_salary: employee.monthly_salary,
      },
      skipped:     true,
      skip_reason: outcome.reason,
    })
  }

  const figures = settle(employee.id, outcome)

  return NextResponse.json({
    /** Null while the month has no payroll period. */
    period_status: context.status,
    /** True while the month is running: last month's balance is not known yet. */
    in_progress: calendarThrough != null,
    employee: {
      id:             employee.id,
      full_name:      employee.full_name,
      employee_code:  employee.employee_code,
      monthly_salary: employee.monthly_salary,
    },
    skipped: false,
    summary: {
      monthly_salary:            outcome.monthly_salary,
      gross_salary:              outcome.gross_salary,
      working_days_in_month:     outcome.working_days_in_month,
      days_present:              outcome.days_present,
      days_absent:               outcome.days_absent,
      half_day_count:            outcome.half_day_count,
      paid_leave_available:      outcome.paid_leave_available,
      paid_leave_used:           outcome.paid_leave_used,
      leave_absorbed_deductions: outcome.leave_absorbed_deductions,
      late_deduction_hours:      outcome.late_deduction_hours,
      short_hours_deduction:     outcome.short_hours_deduction,
      missing_punch_hours:       outcome.missing_punch_hours,
      total_deductions:          outcome.total_deductions,
      previous_balance:          figures.carry_forward,
      net_adjustments:           figures.net_adjustments,
      boe_credit_addition:       figures.boe_credit_addition,
      salary_payable:            figures.salary_payable,
    },
    deduction_lines: (() => {
      // Effective punches, not raw ones: a corrected day must read the way
      // payroll counted it.
      const dayByDate = new Map(outcome.day_results.map(d => [d.date, d]))
      return outcome.deduction_lines.map(line => ({
        ...line,
        check_in_at:  dayByDate.get(line.line_date)?.check_in_at  ?? null,
        check_out_at: dayByDate.get(line.line_date)?.check_out_at ?? null,
      }))
    })(),
    adjustments: adjustments.map(a => ({
      id:              a.id,
      adjustment_type: a.adjustment_type === 'deduction' ? 'deduction' : 'addition',
      amount:          Math.abs(a.amount),
      description:     a.description ?? '',
      // Only a pending, hand-entered row can be deleted here: an applied one
      // needs a regeneration and an EMI is skipped from Advances.
      is_emi:          a.advance_id != null,
      can_delete:      a.status === 'pending' && a.advance_id == null,
    })),
  })
}

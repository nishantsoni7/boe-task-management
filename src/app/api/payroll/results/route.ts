// GET /api/payroll/results?period_id=...
// Returns payroll results with employee names for a given period.
// Payroll module access required — admin, or a member named in Control Center →
// Module Visibility → Custom. Same decision the launcher and PayrollGuard use.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { computeSettlement, listFigures, type SettlementResultInput } from '@/lib/payroll/settlement'
import { fetchSettlementInputs } from '@/lib/payroll/settlementStore'
import { nextMonthOf } from '@/lib/payroll/payAndClose'

export async function GET(req: NextRequest) {
  const periodId = req.nextUrl.searchParams.get('period_id')
  if (!periodId) return NextResponse.json({ error: 'period_id is required' }, { status: 400 })

  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth
  const svc = auth.svc

  // Fetch period metadata for the Lock button and lock display.
  //
  // A missing period is a 404, not an empty results list. Since a payroll period
  // can be permanently deleted (POST /api/payroll/delete), a stale bookmark or a
  // tab left open on a deleted month must land on "not found" rather than on a
  // screen that looks like a real payroll with no employees in it.
  const { data: period } = await svc
    .from('payroll_periods')
    .select('payroll_month, payroll_year, status, locked_at')
    .eq('id', periodId)
    .maybeSingle()

  if (!period) return NextResponse.json({ error: 'Payroll period not found' }, { status: 404 })

  const { data: results, error: resultsErr } = await svc
    .from('payroll_results')
    .select(`
      id,
      employee_id,
      working_days_in_month,
      days_present,
      gross_salary,
      total_deductions,
      pending_adjustment_total,
      status,
      employee_reviewed_at,
      users!payroll_results_employee_id_fkey (
        full_name,
        employee_code
      )
    `)
    .eq('payroll_period_id', periodId)
    .order('created_at', { ascending: true })

  if (resultsErr) return NextResponse.json({ error: resultsErr.message }, { status: 500 })

  // Where this month's unpaid balances go, for the Pay and close screen.
  const { data: periods, error: periodsErr } = await svc.from('payroll_periods').select('payroll_month, payroll_year, status')
  if (periodsErr) return NextResponse.json({ error: periodsErr.message }, { status: 500 })

  // The list ends at the payslip's own Salary Payable, from the same arithmetic.
  let inputs: Awaited<ReturnType<typeof fetchSettlementInputs>>
  try {
    inputs = await fetchSettlementInputs(svc, 'payroll_period_id', periodId)
  } catch (e) {
    console.error('[payroll/results] settlements:', e)
    return NextResponse.json({ error: 'Could not load the salary balances. Please try again.' }, { status: 500 })
  }

  const rows = (results ?? []).map((r: Record<string, unknown>) => {
    const s = inputs.get(r.employee_id as string)
    const u = r.users as { full_name: string; employee_code: string | null } | null
    return {
      id: r.id,
      employee_id: r.employee_id,
      employee_name: u?.full_name ?? 'Unknown',
      employee_code: u?.employee_code ?? null,
      working_days_in_month: r.working_days_in_month,
      gross_salary: r.gross_salary,
      total_deductions: r.total_deductions,
      ...listFigures(computeSettlement(r as SettlementResultInput, s?.settlement ?? null, s?.credits ?? null)),
      amount_paid:          s?.settlement?.amount_paid ?? null,
      payment_date:         s?.settlement?.payment_date ?? null,
      status:               r.status,
      employee_reviewed_at: r.employee_reviewed_at ?? null,
    }
  })

  return NextResponse.json({
    period: {
      payroll_month: period.payroll_month,
      payroll_year:  period.payroll_year,
      status:        period.status,
      locked_at:     period.locked_at ?? null,
    },
    next_month: nextMonthOf(periods ?? [], period.payroll_month, period.payroll_year),
    results: rows,
  })
}

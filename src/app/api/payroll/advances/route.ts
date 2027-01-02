// GET  /api/payroll/advances   every salary advance with its EMIs, and who one can be given to
// POST /api/payroll/advances   record an advance and schedule its EMIs
// Admin only.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { splitEmis } from '@/lib/payroll/advances'
import { advanceFailure, listAdvances, listPayrollPeople } from '@/lib/payroll/advancesStore'
import { fetchEmployeesForGeneration } from '@/lib/payroll/store'

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth

  try {
    const [ledger, employees] = await Promise.all([
      listAdvances(auth.svc),
      listPayrollPeople(auth.svc),
    ])
    return NextResponse.json({ ...ledger, employees })
  } catch (e) {
    console.error('[payroll/advances] list:', e)
    return NextResponse.json({ error: 'Advances could not be loaded. Please try again.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth

  const body = await req.json().catch(() => null)
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  const problem =
    typeof body?.employee_id !== 'string' || !body.employee_id ? 'Choose an employee.'
    : !splitEmis(body.amount, body.emi_count) ? 'Enter the amount in whole rupees, and 1 to 24 EMIs.'
    : !Number.isInteger(body.first_year) || !Number.isInteger(body.first_month) ? 'Choose the first salary month.'
    : typeof body.given_on !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.given_on) ? 'Choose the date the advance was given.'
    : !reason ? 'Enter a reason.'
    : null
  if (problem) return NextResponse.json({ error: problem }, { status: 400 })

  // Payroll never runs for an excluded employee, so their EMIs would never be deducted.
  try {
    const { included } = await fetchEmployeesForGeneration(auth.svc, [body.employee_id])
    if (included.length === 0) {
      return NextResponse.json({ error: 'This employee is not part of payroll, so EMIs cannot be deducted.' }, { status: 422 })
    }
  } catch (e) {
    return advanceFailure('employee lookup', e)
  }

  const { data, error } = await auth.svc.rpc('create_salary_advance', {
    p_employee_id: body.employee_id,
    p_amount:      body.amount,
    p_emi_count:   body.emi_count,
    p_first_year:  body.first_year,
    p_first_month: body.first_month,
    p_given_on:    body.given_on,
    p_reason:      reason,
    p_actor:       auth.id,
  })
  if (error) return advanceFailure('create', error)
  return NextResponse.json({ id: data }, { status: 201 })
}

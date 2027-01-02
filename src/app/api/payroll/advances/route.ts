// GET  /api/payroll/advances   every salary advance with its EMIs, and who one can be given to
// POST /api/payroll/advances   record an advance and schedule its EMIs; 409 { duplicate: true } when the same
//                              person, amount and date is already there, unless allow_duplicate is sent
// Admin only.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { duplicateWarning, splitEmis } from '@/lib/payroll/advances'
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

  // A slow save looks like one that failed, and is entered again. Asked of the database, because the page may not know it was saved.
  if (body.allow_duplicate !== true) {
    try {
      const { advances } = await listAdvances(auth.svc, body.employee_id)
      const warning = duplicateWarning(advances[0]?.employee_name ?? '', advances, body.amount, body.given_on)
      if (warning) return NextResponse.json({ error: warning, duplicate: true }, { status: 409 })
    } catch (e) {
      return advanceFailure('duplicate check', e)
    }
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

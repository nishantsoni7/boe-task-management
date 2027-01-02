// PATCH /api/payroll/advances/[id]
//   { action: 'skip', emi_id }  moves that EMI to the month after the last one
//   { action: 'settle', kind, note, year, month }  settles the whole balance; the month is for 'settle_salary' only
//   { action: 'cancel' }        for an advance entered by mistake, before any EMI is deducted
// Admin only. The rules are in migrations 20271102000000 and 20271105000000.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { SETTLEMENT_KINDS } from '@/lib/payroll/advances'
import { advanceFailure } from '@/lib/payroll/advancesStore'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth
  const { id } = await params

  const body = await req.json().catch(() => null)

  if (body?.action === 'skip' && typeof body.emi_id === 'string') {
    const { error } = await auth.svc.rpc('skip_salary_advance_emi', { p_emi_id: body.emi_id, p_actor: auth.id })
    return error ? advanceFailure('skip', error) : NextResponse.json({ ok: true })
  }
  if (body?.action === 'settle') {
    const note = typeof body.note === 'string' ? body.note.trim() : ''
    const fromSalary = body.kind === 'settle_salary'
    const problem =
      !SETTLEMENT_KINDS.includes(body.kind) ? 'Choose how the balance is settled.'
      : !note ? 'Enter a note.'
      : fromSalary && (!Number.isInteger(body.year) || !Number.isInteger(body.month)) ? 'Choose the salary month.'
      : null
    if (problem) return NextResponse.json({ error: problem }, { status: 400 })

    const { error } = await auth.svc.rpc('settle_salary_advance', {
      p_advance_id: id,
      p_kind:       body.kind,
      p_year:       fromSalary ? body.year : null,
      p_month:      fromSalary ? body.month : null,
      p_note:       note,
      p_actor:      auth.id,
    })
    return error ? advanceFailure('settle', error) : NextResponse.json({ ok: true })
  }
  if (body?.action === 'cancel') {
    const { error } = await auth.svc.rpc('cancel_salary_advance', { p_advance_id: id, p_actor: auth.id })
    return error ? advanceFailure('cancel', error) : NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: "action must be 'skip' (with emi_id), 'settle' or 'cancel'" }, { status: 400 })
}

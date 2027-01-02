// PATCH /api/payroll/advances/[id]
//   { action: 'skip', emi_id }  moves that EMI to the month after the last one
//   { action: 'cancel' }        for an advance entered by mistake, before any EMI is deducted
// Admin only. The rules are in migration 20271102000000.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { advanceFailure } from '@/lib/payroll/advancesStore'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth
  const { id } = await params

  const body = await req.json().catch(() => null)

  if (body?.action === 'skip' && typeof body.emi_id === 'string') {
    const { error } = await auth.svc.rpc('skip_salary_advance_emi', { p_emi_id: body.emi_id })
    return error ? advanceFailure('skip', error) : NextResponse.json({ ok: true })
  }
  if (body?.action === 'cancel') {
    const { error } = await auth.svc.rpc('cancel_salary_advance', { p_advance_id: id, p_actor: auth.id })
    return error ? advanceFailure('cancel', error) : NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: "action must be 'skip' (with emi_id) or 'cancel'" }, { status: 400 })
}

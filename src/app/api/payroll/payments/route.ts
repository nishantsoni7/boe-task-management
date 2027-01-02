// POST /api/payroll/payments
//
// Admin only. Records a month's payments together; the rules are in
// src/lib/payroll/recordPayments.ts. It records; it does not send money.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { recordPayments } from '@/lib/payroll/recordPayments'

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth
  const r = await recordPayments(auth.svc, auth.id, await req.json().catch(() => null))
  return NextResponse.json(r.body, { status: r.status })
}

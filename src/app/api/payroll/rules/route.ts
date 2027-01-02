// GET /api/payroll/rules
//
// The numbers How Payroll Works states, from the saved payroll settings. Open to
// every signed-in employee, unlike /api/payroll/settings: it returns the rule
// numbers alone — no history, no author, and nothing about anybody's pay.

import { NextRequest, NextResponse } from 'next/server'
import { resolveCaller, UNAUTHORIZED } from '@/lib/security/attendancePayrollApiAuth'
import { fetchActiveSettings } from '@/lib/payroll/settingsStore'
import { ruleNumbers } from '@/lib/payroll/rules'

export async function GET(req: NextRequest) {
  const caller = await resolveCaller(req)
  if (!caller) return UNAUTHORIZED()

  const { settings } = await fetchActiveSettings(caller.svc)
  return NextResponse.json(ruleNumbers(settings))
}

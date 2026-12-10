// GET /api/impersonation/members
//
// Every member an administrator may sign in as — no filter on role, team or
// status (inactive members are listed and flagged). Admin-only, verified from
// the bearer token. Explicit field list: a column added to public.users later
// cannot leak through here.

import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse, serviceClient, UNAUTHORIZED } from '@/lib/security/attendancePayrollApiAuth'

export async function GET(req: NextRequest) {
  if (!req.headers.get('authorization')) return UNAUTHORIZED()
  // The list read runs beside the admin check instead of after it (owner, 2026-12-10: the list was
  // slow to appear). Nothing from it is sent until requireAdmin has passed.
  const [auth, list] = await Promise.all([
    requireAdmin(req),
    serviceClient()
      .from('users')
      .select('id, full_name, email, role, team, position, designation_level, is_active, employee_code')
      .neq('is_deleted', true)
      .order('full_name'),
  ])
  if (isResponse(auth)) return auth

  const { data, error } = list
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ members: data ?? [] })
}

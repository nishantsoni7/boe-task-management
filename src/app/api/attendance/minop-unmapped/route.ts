import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, isResponse } from '@/lib/security/attendancePayrollApiAuth'
import { readUnmappedMinopIds } from '@/lib/minop/unmapped'
import { readNonSalesStaff } from '@/lib/minop/nonSalesStaff'

/**
 * Admin-only, read-only: the machine IDs that are not a BOE One employee's.
 * `nonSales` are the ones with a name in the Non Sales list; `unmapped` have
 * punched and have no name anywhere. Never touches attendance or payroll.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (isResponse(auth)) return auth

  try {
    const [unmapped, nonSales] = await Promise.all([readUnmappedMinopIds(auth.svc), readNonSalesStaff(auth.svc)])
    const named = new Set(nonSales.map(s => s.minop_user_id))
    return NextResponse.json({ unmapped: unmapped.filter(u => !named.has(u.minopUserId)), nonSales })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not read Minop punches' }, { status: 500 })
  }
}

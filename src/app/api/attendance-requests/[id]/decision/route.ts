// POST /api/attendance-requests/[id]/decision     admin approves or rejects
//
// Approving a late arrival or early exit may also say how many minutes are not
// deducted (pay_effect, pay_minutes); without that, and for every other type, it
// records PERMISSION only. An admin cannot decide their own request. Rules:
// src/lib/attendance/requestHandlers.ts.

import { NextRequest, NextResponse } from 'next/server'
import { resolveCaller, UNAUTHORIZED } from '@/lib/security/attendancePayrollApiAuth'
import { decideRequest } from '@/lib/attendance/requestHandlers'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await resolveCaller(req)
  if (!caller) return UNAUTHORIZED()
  const { id } = await params
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const r = await decideRequest(caller, id, body, new Date().toISOString())
  return NextResponse.json(r.body, { status: r.status })
}

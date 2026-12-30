// POST /api/attendance-requests/[id]/approve-from-alert   the Approve button on a phone alert.
//
// The alert is answered by the service worker (public/sw.js), which has no access token, so this route alone reads
// the sign-in COOKIE. It can only approve, and only as permission: the salary stays on the normal rule (owner,
// 2026-12-30). Every rule of the decision itself is decideRequest's, the same as from the app.
//
// A cookie travels by itself, so another site must not be able to press this: the cookie is SameSite=Lax, and the
// custom header below cannot be sent across sites without a CORS permission this app never gives.

import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { callerById, UNAUTHORIZED, FORBIDDEN } from '@/lib/security/attendancePayrollApiAuth'
import { decideRequest } from '@/lib/attendance/requestHandlers'
import { isValidUUID } from '@/lib/ui'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (req.headers.get('x-boe-alert') !== '1') return FORBIDDEN()
  const { id } = await params
  if (!isValidUUID(id)) return NextResponse.json({ error: 'Request not found.' }, { status: 404 })

  const { data: { user } } = await (await createClient()).auth.getUser()
  const caller = user ? await callerById(user.id) : null
  if (!caller) return UNAUTHORIZED()

  const r = await decideRequest(caller, id, { status: 'approved' }, new Date().toISOString())
  return NextResponse.json(r.status === 200 ? { ok: true } : r.body, { status: r.status })
}

// GET /api/phone/[screen]   everything one phone screen shows, in one request.
//
// Identity comes from the bearer token. What may be seen is decided in src/lib/phone/phoneServer.ts, which reads
// as the signed-in person wherever a page does.

import { NextRequest, NextResponse } from 'next/server'
import { resolveCaller, UNAUTHORIZED } from '@/lib/security/attendancePayrollApiAuth'
import { PhoneRefusal, clientForToken, readPhoneScreen } from '@/lib/phone/phoneServer'
import { PHONE_SCREENS, type PhoneScreen } from '@/lib/phone/types'

export async function GET(req: NextRequest, { params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params
  if (!(PHONE_SCREENS as readonly string[]).includes(screen)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const caller = await resolveCaller(req)
  if (!caller) return UNAUTHORIZED()
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  const query = req.nextUrl.searchParams

  try {
    const body = await readPhoneScreen(screen as PhoneScreen, caller, clientForToken(token), { date: query.get('date'), request: query.get('request') })
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof PhoneRefusal) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error(`[phone/${screen}]`, error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'This could not be loaded. Try again.' }, { status: 500 })
  }
}

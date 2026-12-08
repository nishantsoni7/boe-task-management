// GET /api/customer-reviews/reminders
//
// The daily nudge to the review approvers (09:30 IST, `crons` in vercel.json; Vercel calls with GET and
// `Authorization: Bearer $CRON_SECRET`). All of the logic is in the database function
// customer_review_send_hold_reminders (20270930000000), service role only: one notice per approver per IST day
// naming the reviews on hold due for a Google check, the holds 10+ days old, and the reviews waiting over 3 days.
// This route only authenticates the scheduler and calls it. If it never runs, nothing is lost but the nudge.
//
// With CRON_SECRET unset the route answers 503 and does nothing.

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    console.error('[customer-reviews/reminders] CRON_SECRET is not set - refusing to run')
    return NextResponse.json({ error: 'Reminders are not configured.' }, { status: 503 })
  }

  const provided = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!provided || !secretMatches(provided, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const svc = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  )

  const { data, error } = await svc.rpc('customer_review_send_hold_reminders')
  if (error) {
    console.error('[customer-reviews/reminders] sweep failed:', error.message)
    return NextResponse.json({ error: 'Reminders could not be sent.' }, { status: 500 })
  }

  return NextResponse.json({ reminded: typeof data === 'number' ? data : 0 })
}

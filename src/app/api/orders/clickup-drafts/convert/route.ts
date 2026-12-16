// Draft Orders (ClickUp): save the products of every order that is still waiting (owner, 16 Dec 2026: "without any of
// my intervention"; migration 20271026000000).
//
//   GET  Vercel Cron, every 10 minutes (see `crons` in vercel.json), with `Authorization: Bearer $CRON_SECRET`. It
//        reads orders until none is waiting or four minutes are up; the next run carries on. With nothing waiting it is
//        one small query. A later ClickUp import is picked up the same way.

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { adminClient } from '@/lib/supabase/admin'
import { convertWaiting } from '@/lib/orders/clickupSheetStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const WORK_MS = 240_000

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    console.error('[clickup-drafts/convert] CRON_SECRET is not set - refusing to run')
    return NextResponse.json({ error: 'The job is not configured.' }, { status: 503 })
  }
  const provided = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!provided || !secretMatches(provided, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const admin = adminClient()
  if (!admin.ok) return NextResponse.json({ error: 'The job is not configured.' }, { status: 500 })
  try {
    const run = await convertWaiting(admin.client, Date.now() + WORK_MS)
    if (run.read > 0) console.log('[clickup-drafts/convert]', JSON.stringify(run))
    return NextResponse.json(run)
  } catch (error) {
    console.error('[clickup-drafts/convert] the run stopped', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'The run did not finish.' }, { status: 500 })
  }
}

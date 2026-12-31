// Pricing: read new product photos by itself (owner, 31 Dec 2026; migration 20271099000000).
//
//   GET  Vercel Cron, every 10 minutes (see `crons` in vercel.json), with `Authorization: Bearer $CRON_SECRET`. It reads
//        up to 20 photos, five at a time; the next run carries on. The database hands them out (photos behind learned
//        prices first, three tries each, at most Rs 100 a day and Rs 3,000 a month), copies a repeated picture's facts
//        for free, and keeps the readings. With nothing waiting it is one small query. When the reading service itself fails, the run stops, says why on Price learning, and waits an hour.

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { adminClient } from '@/lib/supabase/admin'
import { readStoredPhoto, TOO_LONG } from '@/lib/pricing/readPhoto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

const BATCHES = 4
const PER_BATCH = 5
const WORK_MS = 180_000 // a batch takes about a minute at most, so the one in hand can still finish

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    console.error('[pricing/photo-facts/auto] CRON_SECRET is not set - refusing to run')
    return NextResponse.json({ error: 'The job is not configured.' }, { status: 503 })
  }
  const provided = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!provided || !secretMatches(provided, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const apiKey = process.env.ANTHROPIC_API_KEY
  const admin = adminClient()
  if (!apiKey || !admin.ok) return NextResponse.json({ error: 'The job is not configured.' }, { status: 503 })

  const run = { read: 0, failed: 0, inr: 0, stopped: null as string | null }
  const until = Date.now() + WORK_MS
  try {
    for (let i = 0; i < BATCHES && Date.now() < until && !run.stopped; i++) {
      const claim = await admin.client.rpc('pricing_photo_auto_claim', { p_limit: PER_BATCH })
      if (claim.error) throw new Error(claim.error.message)
      const photos = (claim.data ?? []) as { key: string }[]
      if (photos.length === 0) break
      const results = await Promise.all(photos.map(async ({ key }) => ({ key, ...await readStoredPhoto(admin.client, apiKey, key) })))
      const inr = results.reduce((sum, r) => sum + r.inr, 0)
      run.inr += inr
      const spent = await admin.client.rpc('pricing_photo_spend', { p_inr: inr }) // before anything else can fail
      if (spent.error) throw new Error(spent.error.message)
      // The service failed: it said so, or not one photo of the batch came back in time.
      const down = results.length > 1 && results.every(r => !r.facts && r.error === TOO_LONG)
      const isFault = (r: (typeof results)[number]) => !r.facts && (r.service || down)
      const fault = results.find(isFault)
      run.stopped = fault && !fault.facts ? fault.error : null
      run.read += results.filter(r => r.facts).length
      run.failed += results.filter(r => !r.facts).length
      const done = await admin.client.rpc('pricing_photo_auto_done', {
        p_results: results.map(r => r.facts ? { key: r.key, facts: r.facts, model: r.model } : isFault(r) ? { key: r.key, service: true } : { key: r.key, error: r.error }),
        p_stop: run.stopped,
      })
      if (done.error) throw new Error(done.error.message)
    }
    if (run.read + run.failed > 0) console.log('[pricing/photo-facts/auto]', JSON.stringify(run))
    return NextResponse.json(run)
  } catch (error) {
    console.error('[pricing/photo-facts/auto] the run stopped', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'The run did not finish.' }, { status: 500 })
  }
}

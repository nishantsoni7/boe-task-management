// Sales: AI reads new and changed leads by itself (owner, 2 Jan 2027; migration 20271107000000).
//
//   GET  Vercel Cron, every 2 minutes (see `crons` in vercel.json), with `Authorization: Bearer $CRON_SECRET`. It reads up to 20
//        leads, five at a time; the next run carries on. The database queues a lead when it arrives, when its facts change and when
//        an update is written, and hands each one out once. With nothing waiting it is one small query. When the AI service itself
//        fails, the run stops and the leads are tried again later; no lead is held up by it.

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { adminClient } from '@/lib/supabase/admin'
import { type LeadToRead, readLead } from '@/lib/salesLeads/readLead'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

const BATCHES = 4
const PER_BATCH = 5

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    console.error('[sales/leads/read] CRON_SECRET is not set - refusing to run')
    return NextResponse.json({ error: 'The job is not configured.' }, { status: 503 })
  }
  const provided = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!provided || !secretMatches(provided, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const apiKey = process.env.ANTHROPIC_API_KEY
  const admin = adminClient()
  if (!apiKey || !admin.ok) return NextResponse.json({ error: 'The job is not configured.' }, { status: 503 })

  const run = { read: 0, failed: 0, stopped: null as string | null }
  try {
    for (let i = 0; i < BATCHES && !run.stopped; i++) {
      const claim = await admin.client.rpc('sales_lead_reads_claim', { p_limit: PER_BATCH })
      if (claim.error) throw new Error(claim.error.message)
      const leads = (claim.data ?? []) as LeadToRead[]
      if (leads.length === 0) break
      const results = await Promise.all(leads.map(async lead => ({ lead, r: await readLead(lead, apiKey) })))
      const done = await admin.client.rpc('sales_lead_reads_done', {
        p_results: results.map(({ lead, r }) => r.read
          ? { id: lead.id, version: lead.version, read: r.read, model: r.model }
          : { id: lead.id, service: r.service }),
      })
      if (done.error) throw new Error(done.error.message)
      run.read += results.filter(({ r }) => r.read).length
      run.failed += results.filter(({ r }) => !r.read).length
      for (const { r } of results) if (!r.read && r.service) run.stopped = r.why
    }
    if (run.stopped) console.error('[sales/leads/read] the AI service failed', JSON.stringify(run))
    else if (run.read + run.failed > 0) console.log('[sales/leads/read]', JSON.stringify(run))
    return NextResponse.json(run)
  } catch (error) {
    console.error('[sales/leads/read] the run stopped', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ error: 'The run did not finish.' }, { status: 500 })
  }
}

// Fabric Stock (owner, 16 Dec 2026; migration 20271024000000): pull the stock fabric rolls from Nitish's ERP feed.
//
//   GET   the nightly run. Vercel Cron (see `crons` in vercel.json) calls with `Authorization: Bearer $CRON_SECRET`.
//         With CRON_SECRET unset it answers 503 and does nothing.
//   POST  "Sync now" from Inventory › Fabric Stock. Only someone allowed to manage fabrics (fabric_can_manage()).
//
// Until ERP_STOCK_FEED_URL and ERP_STOCK_FEED_KEY are set in Vercel, both answer not_set_up and write
// nothing. See src/lib/inventory/fabricStockSync.ts.

import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { syncFabricStock } from '@/lib/inventory/fabricStockSync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// 30 s per ERP call, plus one wait of up to 60 s when the ERP is busy (Nitish's guide, section 6).
export const maxDuration = 150

function secretMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const service = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function run(trigger: 'nightly' | 'manual', who: string | null) {
  try {
    const result = await syncFabricStock(service(), trigger, who)
    return NextResponse.json(result, { status: result.status === 'failed' ? 502 : 200 })
  } catch (error) {
    console.error('[inventory/fabric-stock/sync] sync failed:', error instanceof Error ? error.message : 'unknown error')
    return NextResponse.json({ status: 'failed', error: 'The sync did not finish.' }, { status: 500 })
  }
}

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    console.error('[inventory/fabric-stock/sync] CRON_SECRET is not set - refusing to run')
    return NextResponse.json({ error: 'The sync is not configured.' }, { status: 503 })
  }
  const provided = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!provided || !secretMatches(provided, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return run('nightly', null)
}

export async function POST(req: Request) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anon) return NextResponse.json({ status: 'failed', error: 'Sign in again.' }, { status: 401 })
  const asUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: who, error: whoErr } = await asUser.auth.getUser(token)
  if (whoErr || !who.user) return NextResponse.json({ status: 'failed', error: 'Sign in again.' }, { status: 401 })
  const { data: may, error: mayErr } = await asUser.rpc('fabric_can_manage')
  if (mayErr || may !== true) {
    return NextResponse.json({ status: 'failed', error: 'Only someone allowed to manage fabrics can sync the stock.' }, { status: 403 })
  }
  return run('manual', who.user.id)
}

import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { readMonth } from '@/lib/incentive/api'
import { MONTH_RE } from '@/lib/incentive/format'
import { buildPodOverview } from '@/lib/incentive/podView'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'

// A senior's pod, read-only: one row per junior (target, counted sales, band, order counts). Runs as the signed-in
// person through the module's own doors, so the database decides whose orders come back; the pod the caller leads is
// the only pod this ever shows. The juniors' rupee incentive is never part of the answer (see podView.ts).
export async function GET(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const month = request.nextUrl.searchParams.get('month') ?? istToday().slice(0, 7)
  if (!MONTH_RE.test(month)) return refused('MONTH', 'Months are written like 2026-12.')
  const read = await readMonth(supabase, month)
  if (!read.ok) return failed(read.failure)
  return json(buildPodOverview({ me: user.id, month, config: read.config, facts: read.facts }))
}

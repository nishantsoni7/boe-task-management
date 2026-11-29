import { NextRequest } from 'next/server'
import { approveClean } from '@/lib/incentive/approvalsApi'
import { failed, json, refused, signedIn, unauthenticated, UUID_RE } from '@/lib/incentive/routeSupport'

// "Approve all clean": the SERVER decides which of the requested orders are clean, now, from the queue it reads itself
// (no flag of either kind). An order that is no longer clean, or no longer waiting, is skipped and said so.
const MAX_AT_ONCE = 50

export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: { orderIds?: unknown }
  try { body = (await request.json()) as { orderIds?: unknown } } catch { body = {} }
  const ids = Array.isArray(body.orderIds) ? body.orderIds : []
  if (!ids.length || ids.length > MAX_AT_ONCE || !ids.every((id): id is string => typeof id === 'string' && UUID_RE.test(id))) {
    return refused('ORDERS', `Choose between 1 and ${MAX_AT_ONCE} orders.`)
  }
  const answer = await approveClean(supabase, ids)
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, results: answer.results })
}

import { NextRequest } from 'next/server'
import { answerHelp } from '@/lib/incentive/approvalsApi'
import { failed, json, refused, signedIn, unauthenticated, UUID_RE } from '@/lib/incentive/routeSupport'

// The named senior says whether they helped. The door lets only the senior named on the note answer, only after the
// salesperson has sent it, and only until it is approved.
export async function POST(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const { orderId } = await context.params
  if (!UUID_RE.test(orderId)) return refused('ORDER', 'That is not an order.')
  let body: { confirm?: unknown }
  try { body = (await request.json()) as { confirm?: unknown } } catch { body = {} }
  if (typeof body.confirm !== 'boolean') return refused('ANSWER', 'Say whether you helped.')
  const answer = await answerHelp(supabase, orderId, body.confirm)
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, response: answer.response })
}

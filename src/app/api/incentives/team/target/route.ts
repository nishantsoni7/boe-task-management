import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { addTarget, endTarget } from '@/lib/incentive/teamApi'

// A custom monthly target for a person: add one from a month (this month or later), or end one from a month. The amount
// arrives in paise (the screen converts rupees). A started window's amount is never changed in place.
export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: Record<string, unknown>
  try { body = (await request.json()) as Record<string, unknown> } catch { return refused('BODY', 'Send the target.') }
  const thisMonth = istToday().slice(0, 7)
  const userId = String(body.userId ?? '')
  const answer = body.action === 'end'
    ? await endTarget(supabase, { userId, targetId: String(body.targetId ?? ''), from: String(body.from ?? '') }, thisMonth)
    : body.action === 'add'
      ? await addTarget(supabase, { userId, amountPaise: Number(body.amountPaise), from: String(body.from ?? ''), reason: String(body.reason ?? '') }, thisMonth)
      : null
  if (!answer) return refused('ACTION', 'Say whether to add or end a target.')
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}

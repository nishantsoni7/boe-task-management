import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { endPod } from '@/lib/incentive/teamApi'

// A pod stops from a month (this month or later). It keeps its past months; a pod that never ran before that month is removed.
export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: Record<string, unknown>
  try { body = (await request.json()) as Record<string, unknown> } catch { return refused('BODY', 'Send the pod and the month.') }
  const answer = await endPod(supabase, String(body.podId ?? ''), String(body.from ?? ''), istToday().slice(0, 7))
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}

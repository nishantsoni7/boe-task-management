import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { savePod } from '@/lib/incentive/teamApi'

// A new pod, or a change to who is in one, FROM a month (this month or later). A pod that has already run is closed the
// month before and a new one starts, in one step: past months keep the pod they had.
export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: Record<string, unknown>
  try { body = (await request.json()) as Record<string, unknown> } catch { return refused('BODY', 'Send the pod.') }
  const answer = await savePod(supabase, {
    podId: typeof body.podId === 'string' ? body.podId : null,
    name: String(body.name ?? ''),
    seniorId: String(body.seniorId ?? ''),
    juniorIds: Array.isArray(body.juniorIds) ? body.juniorIds.map(String) : [],
    from: String(body.from ?? ''),
  }, istToday().slice(0, 7))
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, podId: answer.podId })
}

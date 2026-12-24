import { NextRequest } from 'next/server'
import { istToday } from '@/lib/istDate'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { loadBoard, saveBoard } from '@/lib/incentive/teamApi'

// The Sales pods board, as the signed-in person. GET ?month=2026-12: the pods of that month and the sales team.
// POST: the pods from that month on, all together or not at all. The database requires the manage grant for both.
export async function GET(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await loadBoard(supabase, request.nextUrl.searchParams.get('month') ?? istToday().slice(0, 7))
  if (!answer.ok) return failed(answer.failure)
  return json(answer.board)
}

export async function POST(request: NextRequest) {
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: unknown
  try { body = await request.json() } catch { return refused('BODY', 'Send the pods.') }
  const answer = await saveBoard(supabase, body)
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}

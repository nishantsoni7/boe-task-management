import { NextRequest } from 'next/server'
import { isPreviewRequest } from '@/lib/viewAs'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { shareOwnerDoc } from '@/lib/incentive/senior/offerApi'

// Share one structure page with the one person it is for, or stop sharing it ({ userId: null }). The database door
// asks for the owner_tools grant AND the owner's own account, allows one page per person, and only structure pages.
// Refused while View As is on, and a refused caller looks like a page that is not there. Never cached.
export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { key } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: { userId?: unknown }
  try { body = (await request.json()) as { userId?: unknown } } catch { body = {} }
  const userId = typeof body.userId === 'string' ? body.userId : null
  const answer = await shareOwnerDoc(supabase, key, userId)
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}

import { NextRequest } from 'next/server'
import { isPreviewRequest } from '@/lib/viewAs'
import { failed, json, refused, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE, saveOwnerFigures } from '@/lib/incentive/senior/ownerApi'

// Save the owner's figures on one structure page. As the signed-in person: the database door asks for the explicit
// owner_tools grant AND the owner's own account, accepts only a short list of known figure names as whole numbers,
// and refuses when the saved figures moved on since the page was opened. Refused while View As is on, and a refused
// caller looks like a page that is not there. Never cached.
export async function POST(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { key } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: { figures?: unknown; expectedAt?: unknown }
  try { body = (await request.json()) as { figures?: unknown; expectedAt?: unknown } } catch { body = {} }
  const f = body.figures
  if (typeof f !== 'object' || f === null || Array.isArray(f)) return refused('INVALID', 'Those figures could not be saved. Check them and try again.')
  const expectedAt = typeof body.expectedAt === 'string' ? body.expectedAt : null
  const answer = await saveOwnerFigures(supabase, key, f, expectedAt)
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true, savedAt: answer.savedAt })
}

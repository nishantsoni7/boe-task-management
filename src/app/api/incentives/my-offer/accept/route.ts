import { isPreviewRequest } from '@/lib/viewAs'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { acceptOffer } from '@/lib/incentive/senior/offerApi'

// The signed-in person accepts the final offer they have read. The database door acts for the caller alone: only the
// newest version made for them, only once. Refused while View As is on, so nobody can accept for somebody else.
export async function POST(request: Request) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  let body: { versionId?: unknown; name?: unknown }
  try { body = (await request.json()) as typeof body } catch { body = {} }
  const answer = await acceptOffer(supabase, typeof body.versionId === 'string' ? body.versionId : '', typeof body.name === 'string' ? body.name : '')
  if (!answer.ok) return failed(answer.failure)
  return json({ ok: true })
}

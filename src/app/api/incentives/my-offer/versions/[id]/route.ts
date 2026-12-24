import { isPreviewRequest } from '@/lib/viewAs'
import { failed, json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { readOfferVersion } from '@/lib/incentive/senior/offerApi'

// One version of an offer as it was locked. The database door answers the person it was made for, or the owner;
// anybody else gets the same plain "not available" as for a version that does not exist. Never cached.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { id } = await params
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await readOfferVersion(supabase, id)
  if (!answer.ok) return failed(answer.failure)
  return json(answer.value)
}

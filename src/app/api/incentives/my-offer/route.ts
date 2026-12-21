import { isPreviewRequest } from '@/lib/viewAs'
import { json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { readMyOffer } from '@/lib/incentive/senior/offerApi'

// The signed-in person's own structure page, when the owner has shared one with them. As the signed-in person: the
// database door takes nothing and answers for the caller alone, so nobody can ask for another person's page. Refused
// while View As is on (it would still be the viewer's own page, never the previewed person's). Never cached.
export async function GET(request: Request) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await readMyOffer(supabase)
  if (!answer.ok) return json({ error: answer.failure.code, message: answer.failure.message }, answer.failure.status)
  return json({ offer: answer.offer })
}

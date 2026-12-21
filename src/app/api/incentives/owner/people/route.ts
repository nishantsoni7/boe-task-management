import { isPreviewRequest } from '@/lib/viewAs'
import { json, signedIn, unauthenticated } from '@/lib/incentive/routeSupport'
import { NOT_AVAILABLE } from '@/lib/incentive/senior/ownerApi'
import { listSharePeople } from '@/lib/incentive/senior/offerApi'

// Who the owner can share a structure page with (active accounts, id and name). The database door asks for the
// owner_tools grant AND the owner's own account; everybody else gets the plain "not available". Refused while View
// As is on. Never cached.
export async function GET(request: Request) {
  if (isPreviewRequest(request.headers)) return json({ error: NOT_AVAILABLE.code, message: NOT_AVAILABLE.message }, NOT_AVAILABLE.status)
  const { supabase, user } = await signedIn()
  if (!user) return unauthenticated()
  const answer = await listSharePeople(supabase)
  if (!answer.ok) return json({ error: answer.failure.code, message: answer.failure.message }, answer.failure.status)
  return json({ people: answer.people })
}
